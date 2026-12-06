// Balance checks for Throw (dice). Run: npx tsx sim/throw.ts
//
// A. How hands play out under the house rule (rolls, busts, winning totals) for several house lines.
// B. Calibration of the house market maker's public-info fair value.
// C. How much an owner's secret dice are worth (informed vs public estimate).
// D. Smarter owners: does "roll when behind, stop when ahead" beat the house rule?
// E. Rolling every round vs. the house rule.  F. Sinking your own seat by stopping at once, and when
// that pays vs the owner bonus.  G. What the secret dice are worth.  H. Best replies to different tables.

import { SECRET_DICE, bustsOn, houseWantsRoll, payouts, rollDie, sum, winProbs, type McSeat } from '../server/games/throw/engine.js';
import { makeRng, rand } from '../server/rng.js';

const SEATS = 5;
const ROLLS = 3;
const rng = makeRng(20261206);
const rnd = () => rand(rng);

interface Hand {
  secret: number[][];
  up: number[];
  piles: number[][];
}

function deal(): Hand {
  return {
    secret: Array.from({ length: SEATS }, () => Array.from({ length: SECRET_DICE }, () => rollDie(rnd))),
    up: Array.from({ length: SEATS }, () => rollDie(rnd)),
    piles: Array.from({ length: SEATS }, () => Array.from({ length: ROLLS }, () => rollDie(rnd))),
  };
}

type Policy = (seat: number, total: number, busted: boolean, others: { showing: number }[], h: Hand) => boolean;
const houseRule =
  (below: number): Policy =>
  (_s, total) =>
    houseWantsRoll(total, below);

/** Play a hand: every seat follows `policy` unless overridden. */
function play(h: Hand, policy: Policy, override: Record<number, Policy> = {}) {
  const drawn: number[][] = h.up.map(() => []);
  const busted = new Array(SEATS).fill(false);
  const done = new Array(SEATS).fill(false);
  for (let r = 0; r < ROLLS; r++) {
    const showing = h.up.map((u, i) => ({ showing: u + sum(drawn[i]) }));
    const choices = h.up.map((_, i) => {
      if (done[i]) return false;
      const total = sum(h.secret[i]) + h.up[i] + sum(drawn[i]);
      return (override[i] ?? policy)(i, total, busted[i], showing.filter((_, j) => j !== i), h);
    });
    for (let i = 0; i < SEATS; i++) {
      if (done[i]) continue;
      if (!choices[i]) {
        done[i] = true;
        continue;
      }
      const d = h.piles[i][drawn[i].length];
      drawn[i].push(d);
      if (bustsOn(h.secret[i], d)) busted[i] = true;
    }
  }
  const totals = h.up.map((u, i) => sum(h.secret[i]) + u + sum(drawn[i]));
  return { totals, busted, drawn, ...payouts(totals, busted) };
}

const N = 20_000;
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

console.log('A. House rule only, 5 seats, 3 roll rounds');
for (const below of [12, 13, 14, 15, 16]) {
  let rolls = 0;
  let busts = 0;
  let allBust = 0;
  let ties = 0;
  const win: number[] = [];
  for (let k = 0; k < N; k++) {
    const r = play(deal(), houseRule(below));
    rolls += sum(r.drawn.map((d) => d.length));
    busts += r.busted.filter(Boolean).length;
    if (r.busted.every(Boolean)) allBust++;
    if (r.winners.length > 1) ties++;
    win.push(r.totals[r.winners[0]]);
  }
  win.sort((a, b) => a - b);
  console.log(`  roll below ${below}: ${(rolls / N / SEATS).toFixed(2)} rolls/seat, ${pct(busts / N / SEATS)} of seats bust, all bust ${pct(allBust / N)}, ties ${pct(ties / N)}, winning total median ${win[N >> 1]} (10-90%: ${win[Math.floor(N * 0.1)]}-${win[Math.floor(N * 0.9)]})`);
}

console.log('\nB+C. Fair value from public info vs. what the owner knows (before any roll)');
{
  let brierPub = 0;
  let brierOwn = 0;
  const M = 1500;
  for (let k = 0; k < M; k++) {
    const h = deal();
    const pub: McSeat[] = h.up.map((u) => ({ up: u, drawn: [], secret: null, active: true }));
    const fair = winProbs(pub, ROLLS, 400, rnd);
    const own = winProbs(pub.map((s, i) => (i === 0 ? { ...s, secret: h.secret[0] } : s)), ROLLS, 400, rnd);
    const res = play(h, houseRule(14));
    const won = res.pay[0] / 100;
    brierPub += (fair[0] / 100 - won) ** 2;
    brierOwn += (own[0] / 100 - won) ** 2;
  }
  console.log(`  Brier score seat 1: public ${(brierPub / M).toFixed(4)} vs owner ${(brierOwn / M).toFixed(4)} (lower = better; the gap is the owner's edge)`);
}

console.log('\nD. A smarter owner (roll while behind the best face-up total + 7, stop when bust is likely) vs the house rule');
{
  let base = 0;
  let smart = 0;
  const smartPolicy: Policy = (s, total, busted, others, h) => {
    if (busted) return false;
    const pair = h.secret[s][0] === h.secret[s][1];
    const target = Math.max(...others.map((o) => o.showing + 7));
    return total < (pair ? Math.max(target, 15) : Math.min(target, 16));
  };
  for (let k = 0; k < N; k++) {
    const h = deal();
    base += play(h, houseRule(14)).pay[0];
    smart += play(h, houseRule(14), { 0: smartPolicy }).pay[0];
  }
  console.log(`  seat 1 wins ${pct(base / N / 100)} by the house rule, ${pct(smart / N / 100)} playing smart (fair share ${pct(1 / SEATS)})`);
}

console.log('\nE. Rolling every round is the bold play, not a throw');
{
  let base = 0;
  let bold = 0;
  for (let k = 0; k < N; k++) {
    const h = deal();
    base += play(h, houseRule(14)).pay[0];
    bold += play(h, houseRule(14), { 0: () => true }).pay[0];
  }
  console.log(`  seat 1 wins ${pct(base / N / 100)} normally, ${pct(bold / N / 100)} when it rolls every round (bust risk ${pct(1 - (2 / 3) ** 3)} with two different secret dice)`);
}

console.log('\nF. Sinking: seat 1 stops at once (the quiet throw)');
{
  let base = 0;
  let sunk = 0;
  for (let k = 0; k < N; k++) {
    const h = deal();
    base += play(h, houseRule(14)).pay[0];
    sunk += play(h, houseRule(14), { 0: () => false }).pay[0];
  }
  const drop = (base - sunk) / N / 100;
  console.log(`  seat 1 wins ${pct(base / N / 100)} normally, ${pct(sunk / N / 100)} if it stops at once: a drop of ${(100 * drop).toFixed(1)} points`);
  for (const bonus of [0, 200, 300, 500]) {
    const row = [1, 2, 3, 4, 6, 10].map((short) => {
      const gain = Math.round((100 * short - bonus) * drop);
      return gain >= 0 ? `+${gain}` : `${gain}`;
    });
    console.log(`  bonus ${bonus}: gain from sinking when short 1/2/3/4/6/10 -> ${row.join(' / ')}`);
  }
}

console.log('\nH. No single best way to play your seat: the best reply depends on the table');
{
  const below =
    (line: number): Policy =>
    (_s, total, busted) =>
      !busted && total < line;
  const policies: Record<string, Policy> = {
    'stop at once': () => false,
    'roll every round': (_s, _t, busted) => !busted,
    'roll under 14': below(14),
    'roll under 17': below(17),
    'roll under 20': below(20),
  };
  for (const field of ['roll under 14', 'roll every round', 'roll under 17']) {
    const line: string[] = [];
    for (const [name, p] of Object.entries(policies)) {
      let w = 0;
      for (let k = 0; k < N; k++) w += play(deal(), policies[field], { 0: p }).pay[0];
      line.push(`${name} ${pct(w / N / 100)}`);
    }
    console.log(`  table plays "${field}": ${line.join(', ')}`);
  }
}

console.log('\nG. What the secret dice are worth to their owner (before any roll)');
{
  const diffs: number[] = [];
  for (let k = 0; k < 600; k++) {
    const h = deal();
    const pub: McSeat[] = h.up.map((u) => ({ up: u, drawn: [], secret: null, active: true }));
    const fair = winProbs(pub, ROLLS, 600, rnd);
    const own = winProbs(pub.map((s, i) => (i === 0 ? { ...s, secret: h.secret[0] } : s)), ROLLS, 600, rnd);
    diffs.push(Math.abs(own[0] - fair[0]));
  }
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  console.log(`  owner's estimate differs from the public one by ${mean.toFixed(1)} points on average; 10+ points on ${pct(diffs.filter((d) => d >= 10).length / diffs.length)} of seats`);
}
