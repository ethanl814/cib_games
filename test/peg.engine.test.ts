import { describe, expect, it } from 'vitest';
import * as E from '../server/games/peg/engine.js';
import { pegModule } from '../server/games/peg/index.js';
import { probBreak, smartCommittee, speculatorAttack, thetaBounds } from '../server/games/peg/strategy.js';
import { makeRng } from '../server/rng.js';

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

function make(groups: string[][], over: Partial<E.PegSettings> = {}, seed = 7) {
  const settings = E.normalizeSettings({ ...E.DEFAULT_SETTINGS, ...over });
  const names = Object.fromEntries(groups.flat().map((p) => [p, `N-${p}`]));
  const labels = groups.map((_, i) => String.fromCharCode(65 + i));
  return E.createState(settings, { groups, labels }, names, seed, 0);
}

/** 3 committees of 3 (a, b, c), 6 speculators in each episode */
const NINE = [
  ['a0', 'a1', 'a2'],
  ['b0', 'b1', 'b2'],
  ['c0', 'c1', 'c2'],
];

const ok = (r: { ok: boolean; error?: string }) => expect(r.error ?? 'ok').toBe('ok');

/** Collect every value stored under one of `keys`, anywhere in an object. */
function collect(obj: unknown, keys: string[], out: { key: string; value: unknown }[] = []) {
  if (Array.isArray(obj)) obj.forEach((x) => collect(x, keys, out));
  else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      if (keys.includes(k)) out.push({ key: k, value: v });
      collect(v, keys, out);
    }
  }
  return out;
}

describe('the peg: setup and signals', () => {
  it('draws unbiased signals with the right noise and the right share of sharp speculators', () => {
    const specs = ids('s', 400);
    const s = make([['c0', 'c1', 'c2'], specs], { maxEpisodes: 1 });
    const ep = E.currentEpisode(s)!;
    expect(ep.speculators).toHaveLength(400);
    const sharp = specs.filter((p) => ep.signals[p].sharp);
    const noisy = specs.filter((p) => !ep.signals[p].sharp);
    expect(sharp).toHaveLength(100); // round(0.25 x 400)
    const errs = (ps: string[]) => ps.map((p) => ep.signals[p].x - ep.theta);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
    expect(Math.abs(mean(errs(noisy)))).toBeLessThan(0.03);
    expect(Math.abs(mean(errs(sharp)))).toBeLessThan(0.02);
    expect(sd(errs(noisy))).toBeGreaterThan(0.1);
    expect(sd(errs(noisy))).toBeLessThan(0.14);
    expect(sd(errs(sharp))).toBeGreaterThan(0.03);
    expect(sd(errs(sharp))).toBeLessThan(0.05);
    for (const p of specs) expect(ep.signals[p].sigma).toBe(ep.signals[p].sharp ? 0.04 : 0.12);
    expect(ep.theta).toBeGreaterThanOrEqual(0.15);
    expect(ep.theta).toBeLessThanOrEqual(0.85);
  });

  it('builds committees from the lineup, one episode each, and avoids singleton committees', () => {
    const players = ids('p', 10);
    const lineup = pegModule.makeLineup(players, pegModule.normalizeSettings({}), {}, makeRng(1));
    expect(lineup.groups.map((g) => g.length).sort()).toEqual([3, 3, 4]);
    expect(lineup.labels).toEqual(['A', 'B', 'C']);
    expect(pegModule.lineupKeys).toEqual(['committeeSize']);
    const s = make(NINE);
    expect(s.totalEpisodes).toBe(3);
    const short = make(NINE, { maxEpisodes: 1 });
    expect(short.totalEpisodes).toBe(1);
  });
});

describe('the peg: one round', () => {
  it('breaks only when total attack exceeds strength plus reserves deployed', () => {
    const s = make(NINE);
    const ep = E.currentEpisode(s)!;
    ep.theta = 0.5;
    ok(E.applyAction(s, 'a0', { type: 'draft', rate: 10 }, 0));
    E.advance(s, 1); // lock policy
    expect(s.phase).toBe('attack');
    const spec = ep.speculators;
    for (const p of spec.slice(0, 3)) ok(E.applyAction(s, p, { type: 'attack', size: 1 }, 2));
    E.advance(s, 3); // resolve: A = 3/6 = 0.5, not > 0.5
    const r1 = ep.rounds[0];
    expect(r1.A).toBeCloseTo(0.5, 9);
    expect(r1.broke).toBe(false);
    expect(r1.payoffs[spec[0]]).toBe(-100); // 1 x 1000 x (0 - 10%)
    expect(r1.payoffs[spec[5]]).toBe(0);
    E.advance(s, 4); // result -> round 2 policy
    expect(s.round).toBe(2);
    expect(ep.draft.rate).toBe(10); // carries over
    ok(E.applyAction(s, 'a1', { type: 'draft', reserves: 0.1 }, 5));
    E.advance(s, 6);
    // resting attacks carry over; add a fourth attacker at 100%: A = 4/6 = 0.667 vs θ_eff = 0.6
    ok(E.applyAction(s, spec[3], { type: 'attack', size: 1 }, 7));
    ok(E.applyAction(s, spec[4], { type: 'attack', size: 0.5 }, 7));
    E.advance(s, 8);
    const r2 = ep.rounds[1];
    expect(r2.thetaEff).toBeCloseTo(0.6, 9);
    expect(r2.A).toBeCloseTo(4.5 / 6, 9);
    expect(r2.broke).toBe(true);
    expect(r2.payoffs[spec[0]]).toBe(200); // 1000 x (0.30 - 0.10)
    expect(r2.payoffs[spec[4]]).toBe(100);
    expect(ep.specPnl[spec[0]]).toBe(100);
    E.advance(s, 9); // result -> episode over
    expect(ep.outcome).toBe('broken');
    expect(s.phase).toBe('reveal');
    // committee: −4000 x θ  − rate cost (8 pts x $25 x 2 rounds) − reserves (0.1 x $4000)
    expect(ep.committeeCosts).toBe(200 + 200 + 400);
    expect(ep.committeeScore).toBe(-2000 - 800);
  });

  it('publishes a verifiable statement interval of the chosen width, once per episode', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = make(NINE, {}, seed);
      const ep = E.currentEpisode(s)!;
      const h = [0, 0.05, 0.1, 0.2][seed % 4];
      ok(E.applyAction(s, 'a2', { type: 'draft', statement: h }, 0));
      E.advance(s, 1);
      const st = ep.statement!;
      expect(st.lo).toBeLessThanOrEqual(ep.theta);
      expect(st.hi).toBeGreaterThanOrEqual(ep.theta);
      expect(st.hi - st.lo).toBeCloseTo(2 * h, 1);
      if (h === 0) expect(st.lo).toBe(ep.theta);
      expect(ep.rounds[0].statementIssued).toBe(true);
    }
    const s = make(NINE);
    ok(E.applyAction(s, 'a0', { type: 'draft', statement: 0.1 }, 0));
    E.advance(s, 1);
    E.advance(s, 2);
    E.advance(s, 3);
    expect(E.applyAction(s, 'a0', { type: 'draft', statement: 0 }, 4).ok).toBe(false);
    expect(E.applyAction(s, 'a0', { type: 'draft', statement: 0.3 }, 4).ok).toBe(false);
  });

  it('lets only the committee set policy and only speculators attack, in the right phases', () => {
    const s = make(NINE);
    const spec = E.currentEpisode(s)!.speculators[0];
    expect(E.applyAction(s, spec, { type: 'draft', rate: 5 }, 0).ok).toBe(false);
    expect(E.applyAction(s, 'a0', { type: 'attack', size: 1 }, 0).ok).toBe(false);
    expect(E.applyAction(s, spec, { type: 'attack', size: 0.3 }, 0).ok).toBe(false);
    expect(E.applyAction(s, 'a0', { type: 'draft', rate: 25 }, 0).ok).toBe(false);
    expect(E.applyAction(s, 'a0', { type: 'draft', reserves: 0.3 }, 0).ok).toBe(false);
    expect(E.applyAction(s, 'zz', { type: 'attack', size: 1 }, 0).ok).toBe(false);
    ok(E.applyAction(s, spec, { type: 'attack', size: 0.75 }, 0)); // allowed early; it rests
    E.advance(s, 1);
    expect(E.applyAction(s, 'a0', { type: 'draft', rate: 5 }, 2).ok).toBe(false); // policy locked
    E.advance(s, 3);
    expect(E.applyAction(s, spec, { type: 'attack', size: 1 }, 4).ok).toBe(false); // result phase
  });

  it('shares one draft between committee members and logs who changed what', () => {
    const s = make(NINE);
    const ep = E.currentEpisode(s)!;
    ok(E.applyAction(s, 'a0', { type: 'draft', rate: 14 }, 1));
    ok(E.applyAction(s, 'a1', { type: 'draft', reserves: 0.05 }, 2));
    ok(E.applyAction(s, 'a2', { type: 'draft', statement: 0.05 }, 3));
    ok(E.applyAction(s, 'a0', { type: 'draft', statement: null }, 4));
    expect(ep.draft).toEqual({ rate: 14, reserves: 0.05, statement: null });
    expect(ep.edits.map((e) => e.name)).toEqual(['N-a0', 'N-a1', 'N-a2', 'N-a0']);
    expect(ep.edits[0].text).toContain('14%');
    ok(E.applyAction(s, 'a1', { type: 'submit' }, 5));
    expect(s.phase).toBe('attack');
    expect(ep.lockedBy).toBe('a1');
    expect(ep.rounds[0].rate).toBe(14);
    expect(ep.reservesLeft).toBeCloseTo(0.2, 9);
  });

  it('early devaluation ends the episode and the next committee takes over after the reveal', () => {
    const s = make(NINE, { revealSeconds: 10 });
    const ep = E.currentEpisode(s)!;
    ep.theta = 0.3;
    ok(E.applyAction(s, 'a0', { type: 'draft', rate: 12 }, 0));
    E.advance(s, 1);
    E.advance(s, 2);
    E.advance(s, 3); // round 2 policy
    ok(E.applyAction(s, 'a1', { type: 'devalue' }, 4));
    expect(ep.outcome).toBe('devalued');
    expect(ep.outcomeRound).toBe(2);
    expect(ep.committeeScore).toBe(-600 - 250); // −2000 x 0.3, minus one round at 12%
    expect(s.phase).toBe('reveal');
    expect(s.phaseEndsAt).toBe(4 + 10_000);
    E.tick(s, 4 + 10_000);
    expect(s.current).toBe(1);
    expect(E.currentEpisode(s)!.committee).toEqual(['b0', 'b1', 'b2']);
    expect(E.currentEpisode(s)!.speculators).toContain('a0');
    expect(s.round).toBe(1);
    expect(s.phase).toBe('policy');
  });
});

describe('the peg: whole game, scoring, control', () => {
  function playOut(s: E.PegState, rnd = Math.random) {
    let t = 1;
    while (s.status !== 'finished') {
      const ep = E.currentEpisode(s)!;
      if (s.phase === 'policy') E.applyAction(s, ep.committee[0], { type: 'draft', rate: 2 + Math.floor(rnd() * 18) }, t);
      if (s.phase === 'attack') for (const p of ep.speculators) E.applyAction(s, p, { type: 'attack', size: [0, 0.25, 0.5, 0.75, 1][Math.floor(rnd() * 5)] }, t);
      E.advance(s, (t += 1000));
    }
  }

  it('rotates every participant through the committee exactly once', () => {
    const s = make(NINE);
    playOut(s);
    expect(s.episodes).toHaveLength(3);
    const served: Record<string, number> = {};
    for (const ep of s.episodes) for (const p of ep.committee) served[p] = (served[p] ?? 0) + 1;
    expect(Object.keys(served).sort()).toEqual(NINE.flat().sort());
    expect(Object.values(served).every((n) => n === 1)).toBe(true);
    for (const ep of s.episodes) {
      expect(ep.outcome).not.toBeNull();
      expect(ep.speculators).toHaveLength(6);
    }
  });

  it('scores percentile points per episode (ties averaged) and committees against each other', () => {
    expect(E.percentilePoints({ a: 5, b: 5, c: 1 })).toEqual({ a: 75, b: 75, c: 0 });
    expect(E.percentilePoints({ a: 3 })).toEqual({ a: 50 });
    expect(E.percentilePoints({ a: 1, b: 2, c: 3 })).toEqual({ a: 0, b: 50, c: 100 });
    const s = make(NINE);
    playOut(s, (() => {
      const r = makeRng(99);
      return () => (r.s = (r.s * 1664525 + 1013904223) >>> 0) / 4294967296;
    })());
    const pts = E.computePoints(s);
    const res = E.results(s);
    for (const p of NINE.flat()) {
      const b = pts[p];
      expect(Object.keys(b.spec)).toHaveLength(2); // speculated in the two other episodes
      expect(b.committee).not.toBeNull();
      expect(res[p].score).toBeCloseTo(b.total, 9);
      const m = E.moneyTotals(s, p);
      expect(res[p].pnl).toBe(m.spec + m.committee);
    }
    // committee points are a ranking of the three committee scores
    const cScores = s.episodes.map((e) => e.committeeScore!);
    const best = cScores.indexOf(Math.max(...cScores));
    if (new Set(cScores).size === 3) expect(pts[s.episodes[best].committee[0]].committee).toBe(100);
    // average points per episode is 50 for speculators and for committees
    const allSpec = NINE.flat().flatMap((p) => Object.values(pts[p].spec));
    expect(allSpec.reduce((a, b) => a + b, 0) / allSpec.length).toBeCloseTo(50, 6);
  });

  it('runs on a clock, pauses and resumes, and finishNow keeps only completed episodes', () => {
    const s = make(NINE, { policySeconds: 10, attackSeconds: 8, resultSeconds: 3 });
    expect(s.phaseEndsAt).toBe(10_000 + E.FIRST_POLICY_BONUS_MS);
    expect(E.tick(s, 14_999)).toBe(false);
    expect(E.tick(s, 15_000)).toBe(true);
    expect(s.phase).toBe('attack');
    expect(s.phaseEndsAt).toBe(23_000);
    E.pause(s, 20_000);
    expect(s.pausedRemainingMs).toBe(3000);
    expect(E.tick(s, 99_000)).toBe(false);
    E.resume(s, 100_000);
    expect(s.phaseEndsAt).toBe(103_000);
    E.tick(s, 103_000);
    expect(s.phase).toBe('result');
    // host advance while paused keeps it paused on the next phase
    E.pause(s, 103_500);
    ok(E.hostCommand(s, 'advance', {}, 104_000));
    expect(s.phase).toBe('policy');
    expect(s.status).toBe('paused');
    expect(s.pausedRemainingMs).toBe(10_000);
    E.resume(s, 200_000);
    ok(E.hostCommand(s, 'setSeconds', { phase: 'attack', seconds: 30 }, 0));
    expect(s.settings.attackSeconds).toBe(30);
    expect(E.hostCommand(s, 'setSeconds', { phase: 'nope', seconds: 30 }, 0).ok).toBe(false);
    // finish mid-episode: the unfinished first episode is discarded
    E.finishNow(s);
    expect(s.status).toBe('finished');
    expect(s.episodes).toHaveLength(0);
    expect(Object.values(E.results(s)).every((r) => r.score === 0 && r.pnl === 0)).toBe(true);
    expect(E.applyAction(s, 'a0', { type: 'draft', rate: 5 }, 0).ok).toBe(false);
  });

  it('finishNow after an episode is revealed keeps that episode', () => {
    const s = make(NINE);
    ok(E.applyAction(s, 'a0', { type: 'devalue' }, 0));
    E.finishNow(s);
    expect(s.episodes).toHaveLength(1);
    const res = E.results(s);
    expect(res.a0.pnl).toBe(s.episodes[0].committeeScore);
    expect(res.b0.score).toBeGreaterThanOrEqual(0);
  });

  it('continues identically after a JSON save/restore mid-episode', () => {
    const s = make(NINE, {}, 4242);
    const ep = E.currentEpisode(s)!;
    ok(E.applyAction(s, 'a0', { type: 'draft', rate: 9, statement: 0.1 }, 0));
    E.advance(s, 1);
    for (const p of ep.speculators.slice(0, 2)) E.applyAction(s, p, { type: 'attack', size: 0.5 }, 2);
    const copy = JSON.parse(JSON.stringify(s)) as E.PegState;
    const drive = (st: E.PegState) => {
      let t = 10;
      while (st.status !== 'finished') {
        const e = E.currentEpisode(st)!;
        if (st.phase === 'policy') E.applyAction(st, e.committee[1], { type: 'draft', rate: 15, reserves: e.reservesLeft >= 0.05 ? 0.05 : 0 }, t);
        if (st.phase === 'attack') e.speculators.forEach((p, i) => E.applyAction(st, p, { type: 'attack', size: i % 2 ? 1 : 0.25 }, t));
        E.advance(st, (t += 1000));
      }
      return st;
    };
    drive(s);
    drive(copy);
    expect(copy.episodes).toEqual(s.episodes);
    expect(E.results(copy)).toEqual(E.results(s));
  });
});

describe('the peg: hidden information', () => {
  it('never shows θ, signals, individual attacks or the draft to speculators or the screen during an episode', () => {
    const s = make(NINE, {}, 31);
    const ep = E.currentEpisode(s)!;
    ok(E.applyAction(s, 'a0', { type: 'draft', rate: 11, reserves: 0.05 }, 0));
    const spec = ep.speculators[0];
    const others = ep.speculators.slice(1);
    for (const p of others) ok(E.applyAction(s, p, { type: 'attack', size: 0.75 }, 0));
    const check = () => {
      const live = E.currentEpisode(s)!;
      if (live.outcome !== null) return;
      for (const [who, view] of [
        ['speculator', E.playerView(s, spec)],
        ['screen', E.screenView(s)],
      ] as const) {
        const json = JSON.stringify(view);
        for (const { key, value } of collect(view, ['theta'])) {
          if (value !== null) expect(value, `${who} sees ${key}`).not.toBe(live.theta);
        }
        expect(collect(view, ['signals', 'draft', 'edits', 'attacks', 'tally']).length, who).toBe(0);
        for (const p of others) expect(json, `${who} sees ${p}`).not.toContain(`"${p}"`);
        expect(json).not.toContain('"x"'); // no signals outside the end-of-episode reveal
      }
      // the speculator sees only its own signal
      const v = E.playerView(s, spec)!;
      expect(v.speculator!.signal).toBe(live.signals[spec].x);
      expect(v.committee).toBeNull();
    };
    check(); // policy phase: draft is private
    E.advance(s, 1);
    check(); // attack phase: A is not public yet
    expect(E.playerView(s, spec)!.current!.rounds[0].A).toBeNull();
    E.advance(s, 2);
    expect(E.playerView(s, spec)!.current!.rounds[0].A).toBeCloseTo(5 * 0.75 / 6, 9); // aggregate only
    check();
  });

  it('shows θ to the committee only during its own episode, and to everyone once the episode ends', () => {
    const s = make(NINE, {}, 5);
    const ep1 = E.currentEpisode(s)!;
    expect(E.playerView(s, 'a0')!.committee!.theta).toBe(ep1.theta);
    expect(E.playerView(s, 'b0')!.committee).toBeNull(); // b is speculating in episode 1
    ok(E.applyAction(s, 'a0', { type: 'devalue' }, 0));
    // reveal: θ is public now
    expect(E.screenView(s).reveal!.theta).toBe(ep1.theta);
    expect(E.playerView(s, 'b0')!.reveal!.theta).toBe(ep1.theta);
    expect(E.playerView(s, 'b0')!.reveal!.strip).toHaveLength(6);
    E.advance(s, 1); // episode 2 starts: committee b
    const ep2 = E.currentEpisode(s)!;
    expect(E.playerView(s, 'b1')!.committee!.theta).toBe(ep2.theta);
    expect(E.playerView(s, 'a0')!.committee).toBeNull();
    for (const { value } of collect(E.playerView(s, 'a0'), ['theta'])) if (value !== null) expect(value).not.toBe(ep2.theta === ep1.theta ? -1 : ep2.theta);
    for (const { value } of collect(E.screenView(s), ['theta'])) if (value !== null && ep2.theta !== ep1.theta) expect(value).not.toBe(ep2.theta);
  });

  it('hides reserve deployments when reserves are secret, until the episode ends', () => {
    const s = make(NINE, { reservesPublic: false });
    const ep = E.currentEpisode(s)!;
    ok(E.applyAction(s, 'a0', { type: 'draft', reserves: 0.1 }, 0));
    E.advance(s, 1);
    const v = E.playerView(s, ep.speculators[0])!;
    expect(v.current!.rounds[0].reservesUsed).toBeNull();
    expect(v.current!.reservesLeft).toBeNull();
    expect(E.screenView(s).current!.rounds[0].reservesUsed).toBeNull();
    expect(E.playerView(s, 'a0')!.committee!.reservesLeft).toBeCloseTo(0.15, 9);
  });

  it('shows the committee live flow only when the setting is on', () => {
    const s = make(NINE, { committeeSeesFlow: true });
    const ep = E.currentEpisode(s)!;
    E.advance(s, 1);
    ok(E.applyAction(s, ep.speculators[0], { type: 'attack', size: 1 }, 2));
    expect(E.playerView(s, 'a0')!.committee!.flow).toBeCloseTo(1 / 6, 9);
    const t = make(NINE);
    E.advance(t, 1);
    expect(E.playerView(t, 'a0')!.committee!.flow).toBeNull();
  });
});

describe('the peg: reference strategies', () => {
  const base = { thetaMin: 0.15, thetaMax: 0.85, statement: null, history: [], reservesNow: 0, reservesTotal: 0.25, devaluation: 0.3 };

  it('uses the statement and survived attacks to bound θ', () => {
    const info = { ...base, signal: 0.5, sigma: 0.12, rate: 10, statement: { lo: 0.4, hi: 0.6 }, history: [{ A: 0.55, reservesUsed: 0.05, broke: false }] };
    expect(thetaBounds(info)).toEqual([0.5, 0.6]);
  });

  it('attacks a weak peg at a low rate and leaves a strong peg alone at a high rate', () => {
    expect(speculatorAttack({ ...base, signal: 0.2, sigma: 0.04, rate: 2 }, 'threshold')).toBe(1);
    expect(speculatorAttack({ ...base, signal: 0.8, sigma: 0.04, rate: 20 }, 'threshold')).toBe(0);
    const p = probBreak({ ...base, signal: 0.4, sigma: 0.12, rate: 20 });
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThan(1);
  });

  it('a sensible committee defends a mid-strength peg and devalues a hopeless one', () => {
    const params = { ...E.DEFAULT_SETTINGS };
    const mid = smartCommittee(params, 0.5, 0.25, 1, 0, false);
    expect(mid.devalue).toBe(false);
    expect(mid.rate).toBeGreaterThan(params.baseRate);
    expect(mid.statement).toBe(0);
    expect(smartCommittee(params, 0.18, 0.25, 1, 0, false).devalue).toBe(true);
  });
});
