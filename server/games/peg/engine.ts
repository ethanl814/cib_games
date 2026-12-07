// The Peg: speculators with noisy private signals decide whether to attack a currency peg; a rotating
// central bank committee that knows the peg's true strength defends it (rates, reserves, a verifiable
// statement) or devalues early. One hub round = one episode per committee.
// See docs/games/peg.md for the rules as players see them.

import type { Lineup, PlayerId, PlayerResult } from '../../../shared/types.js';
import { type RngState, makeRng, rand, shuffle } from '../../rng.js';

export interface PegSettings {
  committeeSize: number;
  maxEpisodes: number;
  roundsPerEpisode: number;
  policySeconds: number;
  attackSeconds: number;
  resultSeconds: number;
  revealSeconds: number;
  thetaMin: number;
  thetaMax: number;
  sharpShare: number;
  sharpNoise: number;
  noisyNoise: number;
  capacity: number;
  devaluation: number;
  /** percent */
  baseRate: number;
  /** percent */
  maxRate: number;
  reserves: number;
  reservesPublic: boolean;
  statementAllowed: boolean;
  committeeSeesFlow: boolean;
  /** $ per percentage point above the base rate, per round */
  rateCost: number;
  /** $ per 1.0 unit of strength bought with reserves */
  reserveCost: number;
  survivalBonus: number;
  breakPenalty: number;
  earlyDevalPenalty: number;
  /** Scale the outcome terms by the peg's true strength θ, so committees are judged against their hand. */
  strengthScaled: boolean;
}

export const DEFAULT_SETTINGS: PegSettings = {
  committeeSize: 3,
  maxEpisodes: 0,
  roundsPerEpisode: 4,
  policySeconds: 40,
  attackSeconds: 25,
  resultSeconds: 6,
  revealSeconds: 15,
  thetaMin: 0.15,
  thetaMax: 0.85,
  sharpShare: 0.25,
  sharpNoise: 0.04,
  noisyNoise: 0.12,
  capacity: 1000,
  devaluation: 0.3,
  baseRate: 2,
  maxRate: 20,
  reserves: 0.25,
  reservesPublic: true,
  statementAllowed: true,
  committeeSeesFlow: false,
  rateCost: 25,
  reserveCost: 4000,
  survivalBonus: 4000,
  breakPenalty: 4000,
  earlyDevalPenalty: 2000,
  strengthScaled: true,
};

export const ATTACK_SIZES = [0, 0.25, 0.5, 0.75, 1] as const;
/** Statement half-widths: 0 = exact; 0.05 means "θ is inside an interval of width 0.10". */
export const STATEMENT_HALF_WIDTHS = [0, 0.05, 0.1, 0.2] as const;
export const RESERVE_STEP = 0.05;
export const FIRST_POLICY_BONUS_MS = 5000;
const MAX_EDITS = 10;

export type Phase = 'policy' | 'attack' | 'result' | 'reveal';
export type Outcome = 'held' | 'broken' | 'devalued';

export interface Signal {
  x: number;
  sigma: number;
  sharp: boolean;
}

export interface Draft {
  rate: number;
  reserves: number;
  /** half-width of the statement to issue when the policy locks; null = no statement */
  statement: number | null;
}

export interface DraftEdit {
  playerId: PlayerId;
  name: string;
  text: string;
  at: number;
}

export interface Statement {
  halfWidth: number;
  lo: number;
  hi: number;
  round: number;
}

export interface RoundRec {
  round: number;
  rate: number;
  reservesUsed: number;
  statementIssued: boolean;
  /** attack size per speculator, 0..1 */
  attacks: Record<PlayerId, number>;
  A: number;
  thetaEff: number;
  broke: boolean;
  payoffs: Record<PlayerId, number>;
  rateCost: number;
  reserveCost: number;
}

export interface Episode {
  index: number;
  committeeIndex: number;
  label: string;
  committee: PlayerId[];
  speculators: PlayerId[];
  theta: number;
  signals: Record<PlayerId, Signal>;
  reservesLeft: number;
  draft: Draft;
  edits: DraftEdit[];
  /** who locked the current round's policy early (null = deadline) */
  lockedBy: PlayerId | null;
  statement: Statement | null;
  /** resting attack choices (0..1); start at 0 each episode */
  attacks: Record<PlayerId, number>;
  rounds: RoundRec[];
  outcome: Outcome | null;
  outcomeRound: number | null;
  devaluedBy: PlayerId | null;
  specPnl: Record<PlayerId, number>;
  committeeCosts: number;
  committeeScore: number | null;
}

export interface PegState {
  settings: PegSettings;
  seed: number;
  rng: RngState;
  status: 'running' | 'paused' | 'finished';
  names: Record<PlayerId, string>;
  participants: PlayerId[];
  committees: { label: string; members: PlayerId[] }[];
  totalEpisodes: number;
  episodes: Episode[];
  /** index into episodes of the episode being played (or just revealed) */
  current: number;
  phase: Phase;
  /** 1-based round within the current episode */
  round: number;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  endedEarly: boolean;
}

// ---------------------------------------------------------------- helpers

const round2 = (x: number) => Math.round(x * 100) / 100;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function gaussian(r: RngState): number {
  let u = 0;
  while (u === 0) u = rand(r);
  const v = rand(r);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Linear 0..100 points by rank (ties share the average); a lone entry gets a neutral 50. */
export function percentilePoints(values: Record<string, number>): Record<string, number> {
  const ids = Object.keys(values);
  const n = ids.length;
  const out: Record<string, number> = {};
  if (n === 0) return out;
  if (n === 1) {
    out[ids[0]] = 50;
    return out;
  }
  const sorted = ids.slice().sort((a, b) => values[b] - values[a]);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(values[sorted[j + 1]] - values[sorted[i]]) < 1e-9) j++;
    const avgRank = (i + 1 + (j + 1)) / 2;
    for (let k = i; k <= j; k++) out[sorted[k]] = (100 * (n - avgRank)) / (n - 1);
    i = j + 1;
  }
  return out;
}

/** Round to whole dollars without ever producing -0 (which would display as "−$0"). */
const dollars = (x: number) => Math.round(x) || 0;

export function outcomeTerm(s: PegSettings, outcome: Outcome, theta: number): number {
  const scale = (x: number) => (s.strengthScaled ? x : 1);
  if (outcome === 'held') return dollars(s.survivalBonus * scale(1 - theta));
  if (outcome === 'broken') return dollars(-s.breakPenalty * scale(theta));
  return dollars(-s.earlyDevalPenalty * scale(theta));
}

export function roundCost(s: PegSettings, rate: number, reserves: number): { rate: number; reserves: number } {
  return { rate: dollars(s.rateCost * Math.max(0, rate - s.baseRate)), reserves: dollars(s.reserveCost * reserves) };
}

/** Payoff of attacking `size` (0..1) at `rate` percent. */
export function attackPayoff(s: PegSettings, size: number, rate: number, broke: boolean): number {
  return dollars(size * s.capacity * ((broke ? s.devaluation : 0) - rate / 100));
}

// ---------------------------------------------------------------- setup

export function normalizeSettings(raw: Record<string, unknown>): PegSettings {
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS, ...raw };
  const num = (k: keyof PegSettings, lo: number, hi: number, int = false) => {
    let v = Number(s[k]);
    if (!Number.isFinite(v)) v = DEFAULT_SETTINGS[k] as number;
    v = Math.min(hi, Math.max(lo, v));
    return int ? Math.round(v) : v;
  };
  const bool = (k: keyof PegSettings) => s[k] === true || s[k] === 'true';
  const out: PegSettings = {
    committeeSize: num('committeeSize', 1, 8, true),
    maxEpisodes: num('maxEpisodes', 0, 50, true),
    roundsPerEpisode: num('roundsPerEpisode', 1, 12, true),
    policySeconds: num('policySeconds', 5, 300, true),
    attackSeconds: num('attackSeconds', 5, 300, true),
    resultSeconds: num('resultSeconds', 2, 120, true),
    revealSeconds: num('revealSeconds', 3, 300, true),
    thetaMin: num('thetaMin', 0, 1),
    thetaMax: num('thetaMax', 0, 1),
    sharpShare: num('sharpShare', 0, 1),
    sharpNoise: num('sharpNoise', 0, 1),
    noisyNoise: num('noisyNoise', 0, 1),
    capacity: num('capacity', 1, 1e7),
    devaluation: num('devaluation', 0.01, 5),
    baseRate: num('baseRate', 0, 100, true),
    maxRate: num('maxRate', 0, 100, true),
    reserves: round2(num('reserves', 0, 2)),
    reservesPublic: bool('reservesPublic'),
    statementAllowed: bool('statementAllowed'),
    committeeSeesFlow: bool('committeeSeesFlow'),
    rateCost: num('rateCost', 0, 1e6),
    reserveCost: num('reserveCost', 0, 1e7),
    survivalBonus: num('survivalBonus', 0, 1e7),
    breakPenalty: num('breakPenalty', 0, 1e7),
    earlyDevalPenalty: num('earlyDevalPenalty', 0, 1e7),
    strengthScaled: bool('strengthScaled'),
  };
  if (out.thetaMax < out.thetaMin) [out.thetaMin, out.thetaMax] = [out.thetaMax, out.thetaMin];
  if (out.maxRate < out.baseRate) out.maxRate = out.baseRate;
  return out;
}

export function createState(settings: PegSettings, lineup: Lineup, names: Record<PlayerId, string>, seed: number, now: number): PegState {
  const committees = lineup.groups.map((members, i) => ({ label: lineup.labels[i] ?? String.fromCharCode(65 + i), members: members.slice() }));
  const participants = lineup.groups.flat();
  const totalEpisodes = settings.maxEpisodes > 0 ? Math.min(settings.maxEpisodes, committees.length) : committees.length;
  const state: PegState = {
    settings,
    seed,
    rng: makeRng(seed),
    status: 'running',
    names: { ...names },
    participants,
    committees,
    totalEpisodes,
    episodes: [],
    current: 0,
    phase: 'policy',
    round: 1,
    phaseEndsAt: null,
    pausedRemainingMs: null,
    endedEarly: false,
  };
  if (totalEpisodes === 0) {
    state.status = 'finished';
    return state;
  }
  startEpisode(state, 0, now);
  return state;
}

function startEpisode(state: PegState, index: number, now: number): void {
  const s = state.settings;
  const c = state.committees[index];
  const committee = c.members.slice();
  const inCommittee = new Set(committee);
  const speculators = state.participants.filter((p) => !inCommittee.has(p));
  const theta = round2(s.thetaMin + rand(state.rng) * (s.thetaMax - s.thetaMin));
  const nSharp = Math.round(s.sharpShare * speculators.length);
  const sharpSet = new Set(shuffle(state.rng, speculators).slice(0, nSharp));
  const signals: Record<PlayerId, Signal> = {};
  for (const p of speculators) {
    const sharp = sharpSet.has(p);
    const sigma = sharp ? s.sharpNoise : s.noisyNoise;
    signals[p] = { x: round2(theta + sigma * gaussian(state.rng)), sigma, sharp };
  }
  const ep: Episode = {
    index,
    committeeIndex: index,
    label: c.label,
    committee,
    speculators,
    theta,
    signals,
    reservesLeft: s.reserves,
    draft: { rate: s.baseRate, reserves: 0, statement: null },
    edits: [],
    lockedBy: null,
    statement: null,
    attacks: Object.fromEntries(speculators.map((p) => [p, 0])),
    rounds: [],
    outcome: null,
    outcomeRound: null,
    devaluedBy: null,
    specPnl: Object.fromEntries(speculators.map((p) => [p, 0])),
    committeeCosts: 0,
    committeeScore: null,
  };
  state.episodes[index] = ep;
  state.current = index;
  state.round = 1;
  state.phase = 'policy';
  state.phaseEndsAt = now + s.policySeconds * 1000 + FIRST_POLICY_BONUS_MS;
}

function phaseMs(s: PegSettings, phase: Phase): number {
  const sec = phase === 'policy' ? s.policySeconds : phase === 'attack' ? s.attackSeconds : phase === 'result' ? s.resultSeconds : s.revealSeconds;
  return sec * 1000;
}

function setPhase(state: PegState, phase: Phase, now: number): void {
  state.phase = phase;
  if (state.status === 'paused') {
    state.phaseEndsAt = null;
    state.pausedRemainingMs = phaseMs(state.settings, phase);
  } else {
    state.phaseEndsAt = now + phaseMs(state.settings, phase);
  }
}

export function currentEpisode(state: PegState): Episode | undefined {
  return state.episodes[state.current];
}

// ---------------------------------------------------------------- phase transitions

/** Lock the committee's draft as this round's policy and open the attack window. */
function lockPolicy(state: PegState, now: number): void {
  const s = state.settings;
  const ep = currentEpisode(state)!;
  const d = ep.draft;
  const used = round2(clamp(d.reserves, 0, ep.reservesLeft));
  ep.reservesLeft = round2(ep.reservesLeft - used);
  let statementIssued = false;
  if (d.statement !== null && !ep.statement && s.statementAllowed) {
    const h = d.statement;
    const w = 2 * h;
    let lo = ep.theta - rand(state.rng) * w;
    let hi = lo + w;
    if (lo < 0) {
      lo = 0;
      hi = w;
    }
    if (hi > 1) {
      hi = 1;
      lo = Math.max(0, 1 - w);
    }
    ep.statement = { halfWidth: h, lo: round2(lo), hi: round2(hi), round: state.round };
    // rounding to 2 decimals must not push θ outside the published interval
    if (ep.statement.lo > ep.theta) ep.statement.lo = ep.theta;
    if (ep.statement.hi < ep.theta) ep.statement.hi = ep.theta;
    statementIssued = true;
  }
  const costs = roundCost(s, d.rate, used);
  ep.rounds.push({
    round: state.round,
    rate: d.rate,
    reservesUsed: used,
    statementIssued,
    attacks: {},
    A: 0,
    thetaEff: round2(ep.theta + used),
    broke: false,
    payoffs: {},
    rateCost: costs.rate,
    reserveCost: costs.reserves,
  });
  ep.committeeCosts += costs.rate + costs.reserves;
  d.reserves = 0;
  d.statement = null;
  setPhase(state, 'attack', now);
}

/** Close the attack window: total attack vs strength + reserves deployed. */
function resolveAttack(state: PegState, now: number): void {
  const s = state.settings;
  const ep = currentEpisode(state)!;
  const rec = ep.rounds[ep.rounds.length - 1];
  const n = ep.speculators.length;
  let total = 0;
  for (const p of ep.speculators) {
    const a = ep.attacks[p] ?? 0;
    rec.attacks[p] = a;
    total += a;
  }
  rec.A = n > 0 ? total / n : 0;
  rec.broke = rec.A > ep.theta + rec.reservesUsed + 1e-12;
  for (const p of ep.speculators) {
    const pay = attackPayoff(s, rec.attacks[p], rec.rate, rec.broke);
    rec.payoffs[p] = pay;
    ep.specPnl[p] += pay;
  }
  setPhase(state, 'result', now);
}

function endEpisode(state: PegState, outcome: Outcome, now: number): void {
  const ep = currentEpisode(state)!;
  ep.outcome = outcome;
  ep.outcomeRound = state.round;
  ep.committeeScore = outcomeTerm(state.settings, outcome, ep.theta) - ep.committeeCosts;
  setPhase(state, 'reveal', now);
}

function afterResult(state: PegState, now: number): void {
  const ep = currentEpisode(state)!;
  const rec = ep.rounds[ep.rounds.length - 1];
  if (rec.broke) return endEpisode(state, 'broken', now);
  if (state.round >= state.settings.roundsPerEpisode) return endEpisode(state, 'held', now);
  state.round++;
  ep.draft.rate = rec.rate;
  ep.lockedBy = null;
  setPhase(state, 'policy', now);
}

function afterReveal(state: PegState, now: number): void {
  const next = state.current + 1;
  if (next >= state.totalEpisodes) {
    state.status = 'finished';
    state.phaseEndsAt = null;
    state.pausedRemainingMs = null;
    return;
  }
  const wasPaused = state.status === 'paused';
  startEpisode(state, next, now);
  if (wasPaused) {
    state.pausedRemainingMs = (state.phaseEndsAt ?? now) - now;
    state.phaseEndsAt = null;
  }
}

/** End the current phase now (deadline reached, early submit, or host advance). */
export function advance(state: PegState, now: number): void {
  if (state.status === 'finished') return;
  switch (state.phase) {
    case 'policy':
      return lockPolicy(state, now);
    case 'attack':
      return resolveAttack(state, now);
    case 'result':
      return afterResult(state, now);
    case 'reveal':
      return afterReveal(state, now);
  }
}

export function tick(state: PegState, now: number): boolean {
  if (state.status !== 'running' || state.phaseEndsAt === null) return false;
  if (now < state.phaseEndsAt) return false;
  advance(state, now);
  return true;
}

// ---------------------------------------------------------------- player actions

export type PegAction =
  | { type: 'attack'; size: number }
  | { type: 'draft'; rate?: number; reserves?: number; statement?: number | null }
  | { type: 'submit' }
  | { type: 'devalue' };

export function roleOf(state: PegState, pid: PlayerId): 'committee' | 'speculator' | 'none' {
  const ep = currentEpisode(state);
  if (!ep) return 'none';
  if (ep.committee.includes(pid)) return 'committee';
  if (ep.speculators.includes(pid)) return 'speculator';
  return 'none';
}

export function applyAction(state: PegState, pid: PlayerId, action: PegAction, now: number): { ok: boolean; error?: string } {
  if (!state.participants.includes(pid)) return { ok: false, error: 'You are not in this round.' };
  if (state.status === 'finished') return { ok: false, error: 'The round is over.' };
  const s = state.settings;
  const ep = currentEpisode(state)!;
  const role = roleOf(state, pid);
  const name = state.names[pid] ?? '?';

  switch (action?.type) {
    case 'attack': {
      if (role !== 'speculator') return { ok: false, error: 'Only speculators attack. You are on the committee this episode.' };
      if (state.phase !== 'policy' && state.phase !== 'attack') return { ok: false, error: 'The attack window is closed.' };
      const size = Number(action.size);
      if (!ATTACK_SIZES.some((a) => Math.abs(a - size) < 1e-9)) return { ok: false, error: 'Attack size must be 0, 25, 50, 75 or 100%.' };
      ep.attacks[pid] = size;
      return { ok: true };
    }
    case 'draft': {
      if (role !== 'committee') return { ok: false, error: 'Only the committee sets policy.' };
      if (state.phase !== 'policy') return { ok: false, error: 'Policy is locked until the next round.' };
      const parts: string[] = [];
      if (action.rate !== undefined) {
        const r = Math.round(Number(action.rate));
        if (!Number.isFinite(r) || r < s.baseRate || r > s.maxRate) return { ok: false, error: `Rate must be ${s.baseRate}-${s.maxRate}%.` };
        if (r !== ep.draft.rate) parts.push(`rate → ${r}%`);
        ep.draft.rate = r;
      }
      if (action.reserves !== undefined) {
        const v = round2(Math.round(Number(action.reserves) / RESERVE_STEP) * RESERVE_STEP);
        if (!Number.isFinite(v) || v < 0 || v > ep.reservesLeft + 1e-9) return { ok: false, error: `Reserves must be between 0 and ${ep.reservesLeft.toFixed(2)}.` };
        if (v !== ep.draft.reserves) parts.push(`reserves → ${v.toFixed(2)}`);
        ep.draft.reserves = v;
      }
      if (action.statement !== undefined) {
        if (action.statement === null) {
          if (ep.draft.statement !== null) parts.push('no statement');
          ep.draft.statement = null;
        } else {
          if (!s.statementAllowed) return { ok: false, error: 'Statements are off this round.' };
          if (ep.statement) return { ok: false, error: 'You have already made this episode’s statement.' };
          const h = Number(action.statement);
          if (!STATEMENT_HALF_WIDTHS.some((x) => Math.abs(x - h) < 1e-9)) return { ok: false, error: 'Unknown statement precision.' };
          if (h !== ep.draft.statement) parts.push(h === 0 ? 'statement: exact θ' : `statement: ±${h.toFixed(2)}`);
          ep.draft.statement = h;
        }
      }
      if (parts.length) {
        ep.edits.push({ playerId: pid, name, text: parts.join(', '), at: now });
        if (ep.edits.length > MAX_EDITS) ep.edits.splice(0, ep.edits.length - MAX_EDITS);
      }
      return { ok: true };
    }
    case 'submit': {
      if (role !== 'committee') return { ok: false, error: 'Only the committee sets policy.' };
      if (state.phase !== 'policy') return { ok: false, error: 'Policy is already locked.' };
      if (state.status !== 'running') return { ok: false, error: 'The round is paused.' };
      ep.lockedBy = pid;
      ep.edits.push({ playerId: pid, name, text: 'locked in the policy', at: now });
      if (ep.edits.length > MAX_EDITS) ep.edits.splice(0, ep.edits.length - MAX_EDITS);
      lockPolicy(state, now);
      return { ok: true };
    }
    case 'devalue': {
      if (role !== 'committee') return { ok: false, error: 'Only the committee can devalue.' };
      if (state.phase !== 'policy') return { ok: false, error: 'You can only devalue while setting policy.' };
      if (state.status !== 'running') return { ok: false, error: 'The round is paused.' };
      ep.devaluedBy = pid;
      endEpisode(state, 'devalued', now);
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action.' };
  }
}

// ---------------------------------------------------------------- control

export function pause(state: PegState, now: number): void {
  if (state.status !== 'running') return;
  state.pausedRemainingMs = Math.max(0, (state.phaseEndsAt ?? now) - now);
  state.phaseEndsAt = null;
  state.status = 'paused';
}

export function resume(state: PegState, now: number): void {
  if (state.status !== 'paused') return;
  state.phaseEndsAt = now + Math.max(state.pausedRemainingMs ?? 0, 3000);
  state.pausedRemainingMs = null;
  state.status = 'running';
}

/** Stop now. A finished (revealed) episode counts; an episode still in play is discarded. */
export function finishNow(state: PegState): void {
  if (state.status === 'finished') return;
  const ep = currentEpisode(state);
  if (ep && ep.outcome === null) state.episodes.splice(state.current, 1);
  state.status = 'finished';
  state.phaseEndsAt = null;
  state.pausedRemainingMs = null;
  state.endedEarly = true;
}

export function hostCommand(state: PegState, cmd: string, args: unknown, now: number): { ok: boolean; error?: string } {
  switch (cmd) {
    case 'advance':
      if (state.status === 'finished') return { ok: false, error: 'Round is over.' };
      advance(state, now);
      return { ok: true };
    case 'setSeconds': {
      const a = (args ?? {}) as { phase?: string; seconds?: number };
      const sec = Math.round(Number(a.seconds));
      if (!Number.isFinite(sec) || sec < 2 || sec > 300) return { ok: false, error: 'Seconds must be 2-300.' };
      const key = { policy: 'policySeconds', attack: 'attackSeconds', result: 'resultSeconds', reveal: 'revealSeconds' }[String(a.phase)] as keyof PegSettings | undefined;
      if (!key) return { ok: false, error: 'Phase must be policy, attack, result or reveal.' };
      (state.settings[key] as number) = sec;
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown command ${cmd}` };
  }
}

// ---------------------------------------------------------------- scoring

export interface PointsBreakdown {
  /** speculator points per completed episode index */
  spec: Record<number, number>;
  /** committee points (null until your committee has served) */
  committee: number | null;
  total: number;
}

/** Points so far from completed episodes. Committee points are relative to committees that have served so far. */
export function computePoints(state: PegState): Record<PlayerId, PointsBreakdown> {
  const out: Record<PlayerId, PointsBreakdown> = Object.fromEntries(state.participants.map((p) => [p, { spec: {}, committee: null, total: 0 }]));
  const done = state.episodes.filter((e) => e && e.outcome !== null);
  for (const ep of done) {
    const pts = percentilePoints(Object.fromEntries(ep.speculators.map((p) => [p, ep.specPnl[p]])));
    for (const [p, v] of Object.entries(pts)) out[p].spec[ep.index] = v;
  }
  const cpts = percentilePoints(Object.fromEntries(done.map((ep) => [String(ep.index), ep.committeeScore ?? 0])));
  for (const ep of done) for (const p of ep.committee) out[p].committee = cpts[String(ep.index)];
  for (const b of Object.values(out)) b.total = Object.values(b.spec).reduce((a, x) => a + x, 0) + (b.committee ?? 0);
  return out;
}

export function moneyTotals(state: PegState, pid: PlayerId): { spec: number; committee: number } {
  let spec = 0;
  let committee = 0;
  for (const ep of state.episodes) {
    if (!ep || ep.outcome === null) continue;
    if (ep.speculators.includes(pid)) spec += ep.specPnl[pid];
    if (ep.committee.includes(pid)) committee += ep.committeeScore ?? 0;
  }
  return { spec, committee };
}

export function results(state: PegState): Record<PlayerId, PlayerResult> {
  const pts = computePoints(state);
  const out: Record<PlayerId, PlayerResult> = {};
  for (const p of state.participants) {
    const m = moneyTotals(state, p);
    out[p] = { pnl: m.spec + m.committee, score: pts[p].total };
  }
  return out;
}

// ---------------------------------------------------------------- views

function timing(state: PegState) {
  return {
    status: state.status,
    phase: state.phase,
    round: state.round,
    roundsPerEpisode: state.settings.roundsPerEpisode,
    episode: Math.min(state.current + 1, state.totalEpisodes),
    totalEpisodes: state.totalEpisodes,
    phaseEndsAt: state.phaseEndsAt,
    pausedRemainingMs: state.pausedRemainingMs,
    endedEarly: state.endedEarly,
  };
}

function publicRules(s: PegSettings) {
  return {
    capacity: s.capacity,
    devaluation: s.devaluation,
    baseRate: s.baseRate,
    maxRate: s.maxRate,
    reserves: s.reserves,
    reservesPublic: s.reservesPublic,
    statementAllowed: s.statementAllowed,
    committeeSeesFlow: s.committeeSeesFlow,
    thetaMin: s.thetaMin,
    thetaMax: s.thetaMax,
    sharpNoise: s.sharpNoise,
    noisyNoise: s.noisyNoise,
    sharpShare: s.sharpShare,
    roundsPerEpisode: s.roundsPerEpisode,
    rateCost: s.rateCost,
    reserveCost: s.reserveCost,
    survivalBonus: s.survivalBonus,
    breakPenalty: s.breakPenalty,
    earlyDevalPenalty: s.earlyDevalPenalty,
    strengthScaled: s.strengthScaled,
    attackSizes: ATTACK_SIZES.slice(),
    statementHalfWidths: STATEMENT_HALF_WIDTHS.slice(),
  };
}

/** What everyone may know about an episode (θ only once it is over). */
function publicEpisode(state: PegState, ep: Episode) {
  const s = state.settings;
  const over = ep.outcome !== null;
  const locked = ep.rounds.map((r) => ({
    round: r.round,
    rate: r.rate,
    reservesUsed: s.reservesPublic || over ? r.reservesUsed : null,
    statementIssued: r.statementIssued,
    // A is public once the round has resolved (i.e. any round except an attack still open)
    A: isResolved(state, ep, r) ? r.A : null,
    broke: isResolved(state, ep, r) ? r.broke : null,
  }));
  return {
    index: ep.index,
    label: ep.label,
    committee: ep.committee.map((p) => ({ id: p, name: state.names[p] })),
    speculatorCount: ep.speculators.length,
    statement: ep.statement,
    reservesLeft: s.reservesPublic || over ? ep.reservesLeft : null,
    rounds: locked,
    outcome: ep.outcome,
    outcomeRound: ep.outcomeRound,
    devaluedBy: ep.devaluedBy ? state.names[ep.devaluedBy] : null,
    theta: over ? ep.theta : null,
    committeeScore: over ? ep.committeeScore : null,
  };
}

function isResolved(state: PegState, ep: Episode, r: RoundRec): boolean {
  const live = state.episodes[state.current] === ep && ep.outcome === null;
  const last = ep.rounds[ep.rounds.length - 1] === r;
  return !(live && last && state.phase === 'attack');
}

/** Anonymous end-of-episode picture: each speculator's signal and average attack (shuffled by signal). */
function reveal(state: PegState, ep: Episode) {
  if (ep.outcome === null) return null;
  const played = Math.max(1, ep.rounds.length);
  const strip = ep.speculators
    .map((p) => ({
      x: ep.signals[p].x,
      sharp: ep.signals[p].sharp,
      attack: ep.rounds.reduce((a, r) => a + (r.attacks[p] ?? 0), 0) / played,
    }))
    .sort((a, b) => a.x - b.x);
  return { ...publicEpisode(state, ep), strip };
}

function lastRevealed(state: PegState) {
  const ep = currentEpisode(state);
  if (ep && ep.outcome !== null) return reveal(state, ep);
  return null;
}

export function playerView(state: PegState, pid: PlayerId) {
  if (!state.participants.includes(pid)) return null;
  const s = state.settings;
  const ep = currentEpisode(state);
  const role = state.status === 'finished' ? 'none' : roleOf(state, pid);
  const pts = computePoints(state);
  const money = moneyTotals(state, pid);
  const finished = state.status === 'finished';

  const myEpisodes = state.episodes
    .filter((e) => e && (e.outcome !== null || e === ep))
    .map((e) => ({
      episode: e.index + 1,
      label: e.label,
      role: e.committee.includes(pid) ? ('committee' as const) : ('speculator' as const),
      done: e.outcome !== null,
      outcome: e.outcome,
      pnl: e.committee.includes(pid) ? (e.outcome !== null ? e.committeeScore : null) : e.specPnl[pid],
      points: e.outcome === null ? null : e.committee.includes(pid) ? pts[pid].committee : pts[pid].spec[e.index] ?? null,
    }));

  let speculator = null;
  if (ep && ep.speculators.includes(pid) && !finished) {
    const sig = ep.signals[pid];
    speculator = {
      signal: sig.x,
      sigma: sig.sigma,
      sharp: sig.sharp,
      attack: ep.attacks[pid],
      pnlThisEpisode: ep.specPnl[pid],
      payoffs: ep.rounds.filter((r) => r.payoffs[pid] !== undefined).map((r) => ({ round: r.round, attack: r.attacks[pid], payoff: r.payoffs[pid] })),
    };
  }

  let committee = null;
  if (ep && ep.committee.includes(pid) && ep.outcome === null && !finished) {
    const rec = ep.rounds[ep.rounds.length - 1];
    let flow: number | null = null;
    if (s.committeeSeesFlow && state.phase === 'attack' && ep.speculators.length) {
      flow = ep.speculators.reduce((a, p) => a + (ep.attacks[p] ?? 0), 0) / ep.speculators.length;
    }
    committee = {
      theta: ep.theta,
      reservesLeft: ep.reservesLeft,
      draft: ep.draft,
      edits: ep.edits.slice(-6),
      lockedPolicy: state.phase !== 'policy' && rec ? { rate: rec.rate, reservesUsed: rec.reservesUsed } : null,
      flow,
      costsSoFar: ep.committeeCosts,
      draftCost: roundCost(s, ep.draft.rate, ep.draft.reserves),
      outcomeIf: {
        held: outcomeTerm(s, 'held', ep.theta),
        broken: outcomeTerm(s, 'broken', ep.theta),
        devalued: outcomeTerm(s, 'devalued', ep.theta),
      },
    };
  }

  return {
    type: 'peg' as const,
    ...timing(state),
    rules: publicRules(s),
    me: pid,
    role,
    current: ep && !finished ? publicEpisode(state, ep) : null,
    currentRate: ep && !finished ? currentRate(state, ep) : null,
    speculator,
    committee,
    reveal: lastRevealed(state),
    myEpisodes,
    totals: { spec: money.spec, committee: money.committee, points: pts[pid].total, committeePoints: pts[pid].committee },
    episodesSummary: episodesSummary(state),
    // only your own line: the full ranking is the host's (see hostView)
    final: finished ? myFinal(state, pid) : null,
  };
}

function myFinal(state: PegState, pid: PlayerId) {
  const board = leaderboard(state);
  const me = board.find((r) => r.id === pid);
  if (!me) return null;
  return { ...me, rank: 1 + board.filter((r) => r.points > me.points + 1e-9).length, of: board.length };
}

/** The rate in force for speculators: this round's locked rate, or last round's while the committee decides. */
function currentRate(state: PegState, ep: Episode): { rate: number; locked: boolean } {
  const rec = ep.rounds[ep.rounds.length - 1];
  if (state.phase === 'policy') return { rate: rec ? rec.rate : state.settings.baseRate, locked: false };
  return { rate: rec ? rec.rate : state.settings.baseRate, locked: true };
}

function episodesSummary(state: PegState) {
  return state.committees.slice(0, state.totalEpisodes).map((c, i) => {
    const ep = state.episodes[i];
    return {
      episode: i + 1,
      label: c.label,
      members: c.members.map((p) => state.names[p]),
      outcome: ep?.outcome ?? null,
      outcomeRound: ep?.outcomeRound ?? null,
      theta: ep && ep.outcome !== null ? ep.theta : null,
      status: !ep ? ('upcoming' as const) : ep.outcome !== null ? ('done' as const) : ('live' as const),
    };
  });
}

function leaderboard(state: PegState) {
  const pts = computePoints(state);
  return state.participants
    .map((p) => {
      const m = moneyTotals(state, p);
      return { id: p, name: state.names[p], points: pts[p].total, spec: m.spec, committee: m.committee, committeePoints: pts[p].committee };
    })
    .sort((a, b) => b.points - a.points || b.spec + b.committee - (a.spec + a.committee));
}

export function screenView(state: PegState) {
  const ep = currentEpisode(state);
  const finished = state.status === 'finished';
  return {
    type: 'peg' as const,
    ...timing(state),
    rules: publicRules(state.settings),
    current: ep && !finished ? publicEpisode(state, ep) : null,
    currentRate: ep && !finished ? currentRate(state, ep) : null,
    reveal: lastRevealed(state),
    episodesSummary: episodesSummary(state),
  };
}

export function hostView(state: PegState) {
  const pts = computePoints(state);
  const ep = currentEpisode(state);
  return {
    type: 'peg' as const,
    ...timing(state),
    settings: state.settings,
    currentRate: ep && state.status !== 'finished' ? currentRate(state, ep) : null,
    episodes: state.episodes.filter(Boolean).map((e) => ({
      ...publicEpisode(state, e),
      theta: e.theta,
      committeeScore: e.committeeScore,
      committeeCosts: e.committeeCosts,
      reservesLeft: e.reservesLeft,
      draft: e.draft,
      edits: e.edits,
      lockedBy: e.lockedBy ? state.names[e.lockedBy] : null,
      speculators: e.speculators.map((p) => ({
        id: p,
        name: state.names[p],
        signal: e.signals[p].x,
        sharp: e.signals[p].sharp,
        attack: e.attacks[p],
        pnl: e.specPnl[p],
        points: pts[p].spec[e.index] ?? null,
      })),
      roundsFull: e.rounds,
      live: e === ep && e.outcome === null && state.status !== 'finished',
    })),
    episodesSummary: episodesSummary(state),
    leaderboard: leaderboard(state),
  };
}
