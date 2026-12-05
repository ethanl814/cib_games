// Balance simulation for The Peg. Drives the real engine (server/games/peg/engine.ts) with the
// reference strategies (server/games/peg/strategy.ts); speculators decide from their real player view.
//
//   npx tsx sim/peg.ts [--trials 3000] [--key value ...setting overrides]
//
// Prints break rates, committee scores by policy and by θ, the effect of rates and statements, and
// speculator P&L by signal precision.

import * as E from '../server/games/peg/engine.js';
import { type CommitteeChoice, type SpecInfo, type SpecStrategy, smartCommittee, speculatorAttack } from '../server/games/peg/strategy.js';
import { makeRng, rand } from '../server/rng.js';

const argv = process.argv.slice(2);
const flags: Record<string, string> = {};
for (let i = 0; i < argv.length; i += 2) flags[argv[i].replace(/^--/, '')] = argv[i + 1];
const TRIALS = Number(flags.trials ?? 3000);
delete flags.trials;
const overrides = Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, v === 'true' ? true : v === 'false' ? false : Number(v)]));
const settings = E.normalizeSettings({ ...E.DEFAULT_SETTINGS, maxEpisodes: 1, ...overrides });

type Policy = (s: E.PegState, ep: E.Episode) => CommitteeChoice;
const P = settings;
const params = { ...P };

const POLICIES: Record<string, Policy> = {
  passive: () => ({ rate: P.baseRate, reserves: 0, statement: null, devalue: false }),
  maxRate: () => ({ rate: P.maxRate, reserves: 0, statement: null, devalue: false }),
  maxRateReserves: (s, ep) => ({ rate: P.maxRate, reserves: Math.floor(ep.reservesLeft / (P.roundsPerEpisode - s.round + 1) / 0.05) * 0.05, statement: null, devalue: false }),
  earlyDevalue: () => ({ rate: P.baseRate, reserves: 0, statement: null, devalue: true }),
  smart: (s, ep) => smartCommittee(params, ep.theta, ep.reservesLeft, s.round, ep.committeeCosts, !!ep.statement),
  smartNoStatement: (s, ep) => smartCommittee(params, ep.theta, ep.reservesLeft, s.round, ep.committeeCosts, !!ep.statement, { statements: 'never' }),
  smartAlwaysExact: (s, ep) => smartCommittee(params, ep.theta, ep.reservesLeft, s.round, ep.committeeCosts, !!ep.statement, { statements: 'exact' }),
  smartAlwaysVague: (s, ep) => smartCommittee(params, ep.theta, ep.reservesLeft, s.round, ep.committeeCosts, !!ep.statement, { statements: 'vague' }),
};
for (const r of [2, 8, 14, 20]) POLICIES[`fixedRate${r}`] = () => ({ rate: r, reserves: 0, statement: null, devalue: false });

function specInfoFromView(v: ReturnType<typeof E.playerView>): SpecInfo {
  const g = v!;
  return {
    signal: g.speculator!.signal,
    sigma: g.speculator!.sigma,
    thetaMin: g.rules.thetaMin,
    thetaMax: g.rules.thetaMax,
    statement: g.current!.statement,
    history: g.current!.rounds.filter((r) => r.A !== null),
    rate: g.currentRate!.rate,
    reservesNow: g.current!.rounds.at(-1)?.reservesUsed ?? null,
    reservesTotal: g.rules.reserves,
    devaluation: g.rules.devaluation,
  };
}

interface Trial {
  theta: number;
  outcome: E.Outcome;
  committeeScore: number;
  roundsPlayed: number;
  sharpPnl: number[];
  noisyPnl: number[];
}

function runEpisode(policy: Policy, mix: SpecStrategy[], seed: number): Trial {
  const committee = ['c0', 'c1', 'c2'];
  const specs = Array.from({ length: 12 }, (_, i) => `s${i}`);
  const names = Object.fromEntries([...committee, ...specs].map((p) => [p, p]));
  const st = E.createState({ ...settings }, { groups: [committee, specs], labels: ['A', 'B'] }, names, seed, 0);
  const rng = makeRng(seed ^ 0x5bd1e995);
  let now = 0;
  let guard = 0;
  while (st.status !== 'finished' && guard++ < 200) {
    const ep = E.currentEpisode(st)!;
    if (st.phase === 'policy') {
      const c = policy(st, ep);
      if (c.devalue) {
        E.applyAction(st, 'c0', { type: 'devalue' }, now);
        continue;
      }
      const reserves = Math.min(c.reserves, ep.reservesLeft);
      const res = E.applyAction(st, 'c0', { type: 'draft', rate: c.rate, reserves, statement: c.statement }, now);
      if (!res.ok) throw new Error(res.error);
      E.applyAction(st, 'c1', { type: 'submit' }, now);
      continue;
    }
    if (st.phase === 'attack') {
      ep.speculators.forEach((p, i) => {
        const info = specInfoFromView(E.playerView(st, p));
        const a = speculatorAttack(info, mix[i % mix.length], () => rand(rng));
        E.applyAction(st, p, { type: 'attack', size: a }, now);
      });
    }
    now += 1000;
    E.advance(st, now);
    if (st.phase === 'reveal') {
      const done = E.currentEpisode(st)!;
      return {
        theta: done.theta,
        outcome: done.outcome!,
        committeeScore: done.committeeScore!,
        roundsPlayed: done.rounds.length,
        sharpPnl: done.speculators.filter((p) => done.signals[p].sharp).map((p) => done.specPnl[p]),
        noisyPnl: done.speculators.filter((p) => !done.signals[p].sharp).map((p) => done.specPnl[p]),
      };
    }
  }
  throw new Error('episode did not finish');
}

const BUCKETS = [0.15, 0.3, 0.45, 0.6, 0.75, 0.85];
const bucketOf = (t: number) => Math.max(0, BUCKETS.findIndex((b, i) => t >= b && t < (BUCKETS[i + 1] ?? 9)));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const pct = (x: number) => `${(100 * x).toFixed(0)}%`.padStart(5);
const money = (x: number) => `${x < 0 ? '-' : ' '}$${Math.abs(Math.round(x))}`.padStart(7);

function report(title: string, mix: SpecStrategy[], policies: string[]) {
  console.log(`\n=== ${title} (${TRIALS} episodes each, 12 speculators) ===`);
  console.log('policy            break  held  deval | committee mean    sd | by θ bucket: break rate / mean committee score');
  const header = BUCKETS.slice(0, -1).map((b, i) => `${b.toFixed(2)}-${BUCKETS[i + 1].toFixed(2)}`.padStart(16)).join('');
  console.log(' '.repeat(62) + header);
  const out: Record<string, Trial[]> = {};
  for (const name of policies) {
    const trials = Array.from({ length: TRIALS }, (_, i) => runEpisode(POLICIES[name], mix, 1000 + i));
    out[name] = trials;
    const frac = (o: E.Outcome) => trials.filter((t) => t.outcome === o).length / trials.length;
    const scores = trials.map((t) => t.committeeScore);
    const byB = BUCKETS.slice(0, -1).map((_, b) => {
      const ts = trials.filter((t) => bucketOf(t.theta) === b);
      return `${pct(ts.filter((t) => t.outcome === 'broken').length / Math.max(1, ts.length))} ${money(mean(ts.map((t) => t.committeeScore)))}`.padStart(16);
    });
    console.log(`${name.padEnd(17)} ${pct(frac('broken'))} ${pct(frac('held'))} ${pct(frac('devalued'))} | ${money(mean(scores))} ${money(sd(scores))} | ${byB.join('')}`);
  }
  return out;
}

console.log('Settings:', JSON.stringify({ ...settings }));
const allThreshold: SpecStrategy[] = ['threshold'];
const mixed: SpecStrategy[] = ['threshold', 'threshold', 'aggressive', 'cautious', 'threshold', 'random', 'threshold', 'aggressive', 'cautious', 'threshold'];

const main = report('Threshold speculators', allThreshold, ['passive', 'fixedRate8', 'fixedRate14', 'fixedRate20', 'maxRateReserves', 'earlyDevalue', 'smart', 'smartNoStatement', 'smartAlwaysExact', 'smartAlwaysVague']);
report('Mixed speculators (threshold / aggressive / cautious / random)', mixed, ['passive', 'maxRate', 'earlyDevalue', 'smart', 'smartNoStatement']);

console.log('\n=== Speculator P&L per episode by signal precision (threshold speculators) ===');
for (const name of ['passive', 'fixedRate14', 'smart', 'smartNoStatement']) {
  const ts = main[name];
  const sharp = ts.flatMap((t) => t.sharpPnl);
  const noisy = ts.flatMap((t) => t.noisyPnl);
  console.log(`${name.padEnd(17)} sharp ${money(mean(sharp))} (sd ${money(sd(sharp))})   noisy ${money(mean(noisy))} (sd ${money(sd(noisy))})`);
}

const smartTrials = main.smart;
console.log(`\nSmart committee: mean rounds played ${mean(smartTrials.map((t) => t.roundsPlayed)).toFixed(2)}; committee score range by θ bucket shown above (difficulty-adjusted scoring keeps it flat-ish).`);
