// Reference strategies for The Peg, shared by the bot players (scripts/bots/peg.ts) and the balance
// simulation (sim/peg.ts). Pure functions; no game state is mutated here.

export interface SpecInfo {
  signal: number;
  sigma: number;
  thetaMin: number;
  thetaMax: number;
  /** published interval containing θ, if any */
  statement: { lo: number; hi: number } | null;
  /** resolved rounds so far this episode */
  history: { A: number | null; reservesUsed: number | null; broke: boolean | null }[];
  /** this round's rate, percent */
  rate: number;
  /** reserves deployed this round, if public */
  reservesNow: number | null;
  /** total reserves per episode (public setting), used when deployments are secret */
  reservesTotal: number;
  devaluation: number;
}

function erf(x: number): number {
  // Abramowitz & Stegun 7.1.26
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

export function normCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

/** Bounds on θ implied by public information: the prior range, the statement and rounds the peg survived. */
export function thetaBounds(info: SpecInfo): [number, number] {
  let lo = info.thetaMin;
  let hi = info.thetaMax;
  if (info.statement) {
    lo = Math.max(lo, info.statement.lo);
    hi = Math.min(hi, info.statement.hi);
  }
  for (const h of info.history) {
    // the peg held against A with v of reserves  =>  θ >= A - v
    if (h.broke === false && h.A !== null) lo = Math.max(lo, h.A - (h.reservesUsed ?? info.reservesTotal));
  }
  if (hi < lo) hi = lo;
  return [lo, hi];
}

/** P(θ < c | signal, public info): a normal around the signal, truncated to the public bounds. */
export function probThetaBelow(info: SpecInfo, c: number): number {
  const [lo, hi] = thetaBounds(info);
  if (c <= lo) return 0;
  if (c >= hi) return 1;
  if (info.sigma <= 1e-9) return info.signal < c ? 1 : 0;
  const z = (v: number) => normCdf((v - info.signal) / info.sigma);
  const den = z(hi) - z(lo);
  if (den < 1e-9) return (c - lo) / (hi - lo); // signal far outside the bounds: fall back to uniform
  return Math.min(1, Math.max(0, (z(c) - z(lo)) / den));
}

/**
 * Global-games reference: the peg falls iff θ + v < 1 − r/D (the critical mass a marginal attacker
 * expects when everyone uses a threshold rule). Returns the speculator's P(break) under that model.
 */
export function probBreak(info: SpecInfo): number {
  const v = info.reservesNow ?? 0;
  const critical = 1 - info.rate / 100 / info.devaluation;
  return probThetaBelow(info, critical - v);
}

export const SPEC_STRATEGIES = ['threshold', 'cautious', 'aggressive', 'random'] as const;
export type SpecStrategy = (typeof SPEC_STRATEGIES)[number];

/** Attack size (0..1) for a speculator strategy. */
export function speculatorAttack(info: SpecInfo, strategy: SpecStrategy, rnd: () => number = Math.random): number {
  const p = probBreak(info);
  const breakEven = info.rate / 100 / info.devaluation;
  switch (strategy) {
    case 'aggressive':
      return p > 0.5 * breakEven ? 1 : 0.25;
    case 'cautious':
      return p > Math.min(0.95, 1.5 * breakEven + 0.1) ? 0.5 : 0;
    case 'random':
      return [0, 0.25, 0.5, 0.75, 1][Math.floor(rnd() * 5)];
    default:
      return p > breakEven ? 1 : 0;
  }
}

export interface CommitteeParams {
  devaluation: number;
  baseRate: number;
  maxRate: number;
  rateCost: number;
  reserveCost: number;
  survivalBonus: number;
  earlyDevalPenalty: number;
  strengthScaled: boolean;
  roundsPerEpisode: number;
}

export interface CommitteeChoice {
  rate: number;
  reserves: number;
  statement: number | null;
  devalue: boolean;
}

/**
 * A sensible committee: find the cheapest (rate, reserves per round) that keeps the global-games
 * critical point below θ + v with a margin, for every remaining round; defend if that beats devaluing
 * now, otherwise devalue. Reveal strength with an exact statement when θ is comfortably high.
 */
export function smartCommittee(
  p: CommitteeParams,
  theta: number,
  reservesLeft: number,
  round: number,
  costsSoFar: number,
  statementUsed: boolean,
  opts: { margin?: number; statements?: 'smart' | 'never' | 'exact' | 'vague' } = {},
): CommitteeChoice {
  const margin = opts.margin ?? 0.05;
  const remaining = p.roundsPerEpisode - round + 1;
  const D = p.devaluation;
  let rate = Math.max(p.baseRate, Math.ceil(100 * D * (1 + margin - theta)));
  let reserves = 0;
  let feasible = true;
  if (rate > p.maxRate) {
    rate = p.maxRate;
    const need = 1 + margin - theta - p.maxRate / 100 / D;
    reserves = Math.ceil(need / 0.05 - 1e-9) * 0.05;
    reserves = Math.round(reserves * 100) / 100;
    feasible = reserves * remaining <= reservesLeft + 1e-9;
  }
  const scale = (x: number) => (p.strengthScaled ? x : 1);
  const planCost = remaining * (p.rateCost * Math.max(0, rate - p.baseRate) + p.reserveCost * reserves);
  const defendValue = p.survivalBonus * scale(1 - theta) - planCost;
  const devalueValue = -p.earlyDevalPenalty * scale(theta);
  if (!feasible || devalueValue > defendValue) return { rate, reserves: 0, statement: null, devalue: true };

  let statement: number | null = null;
  const mode = opts.statements ?? 'smart';
  if (!statementUsed) {
    if (mode === 'exact') statement = 0;
    else if (mode === 'vague') statement = 0.2;
    else if (mode === 'smart' && theta >= 0.5) statement = 0;
  }
  return { rate, reserves, statement, devalue: false };
}
