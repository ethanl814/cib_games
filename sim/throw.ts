// Balance checks for Throw. Run: npx tsx sim/throw.ts
//
// A. How hands play out under the house rule (draws, busts, ties, win rate by up card).
// B. Calibration of the house market maker's public-info fair value.
// C. How much an owner's hidden card is worth (informed vs public estimate).
// D. Throwing: how much busting your own seat changes its win chance, and when it pays vs the bonus.

import { handTotal, houseWantsHit, payouts, winProbs, type McSeat } from '../server/games/throw/engine.js';
import { makeRng, rand, shuffle } from '../server/rng.js';

const SEATS = 5;
const DRAWS = 3;
const HIDDEN = 1;
const rng = makeRng(20261205);
const rnd = () => rand(rng);

interface Hand {
  hidden: number[][];
  up: number[];
  piles: number[][];
}

function deal(): Hand {
  const deck = shuffle(rng, Array.from({ length: 52 }, (_, i) => i));
  const per = HIDDEN + 1 + DRAWS;
  return {
    hidden: Array.from({ length: SEATS }, (_, i) => deck.slice(i * per, i * per + HIDDEN)),
    up: Array.from({ length: SEATS }, (_, i) => deck[i * per + HIDDEN]),
    piles: Array.from({ length: SEATS }, (_, i) => deck.slice(i * per + HIDDEN + 1, i * per + HIDDEN + 1 + DRAWS)),
  };
}

/** Play every seat by the house rule, except `override` seats which follow their own policy. */
function play(h: Hand, override: Record<number, (cards: number[]) => boolean> = {}) {
  const cards = h.hidden.map((hid, i) => [...hid, h.up[i]]);
  const draws = new Array(SEATS).fill(0);
  const done = new Array(SEATS).fill(false);
  for (let r = 0; r < DRAWS; r++) {
    for (let i = 0; i < SEATS; i++) {
      if (done[i]) continue;
      const wants = (override[i] ?? houseWantsHit)(cards[i]);
      if (!wants) {
        done[i] = true;
        continue;
      }
      cards[i].push(h.piles[i][draws[i]++]);
      if (handTotal(cards[i]).total > 21) done[i] = true;
    }
  }
  const totals = cards.map((c) => handTotal(c).total);
  return { totals, draws, ...payouts(totals) };
}

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const rankName = (c: number) => ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'][c % 13];

// ---------------------------------------------------------------- A
{
  const N = 20000;
  let draws = 0;
  let decisionSeats = 0;
  let busts = 0;
  let allBust = 0;
  let ties = 0;
  const winTotal: Record<number, number> = {};
  const byUp: Record<string, { n: number; w: number }> = {};
  for (let k = 0; k < N; k++) {
    const h = deal();
    const r = play(h);
    for (let i = 0; i < SEATS; i++) {
      draws += r.draws[i];
      if (handTotal([...h.hidden[i], h.up[i]]).total < 17) decisionSeats++;
      if (r.totals[i] > 21) busts++;
      const v = Math.min(10, (h.up[i] % 13) + 1);
      const key = v === 1 ? 'A' : String(v);
      byUp[key] ??= { n: 0, w: 0 };
      byUp[key].n++;
      byUp[key].w += r.pay[i] / 100;
    }
    if (r.totals.every((t) => t > 21)) allBust++;
    if (r.winners.length > 1) ties++;
    const wt = r.totals[r.winners[0]];
    winTotal[wt] = (winTotal[wt] ?? 0) + 1;
  }
  console.log('A. Hands under the house rule (5 seats, 1 hidden + 1 up, up to 3 draws), %d hands', N);
  console.log(`   avg draws per seat ${(draws / N / SEATS).toFixed(2)} · seats that start below 17 (a real hit/stand choice) ${pct(decisionSeats / N / SEATS)}`);
  console.log(`   seats that bust ${pct(busts / N / SEATS)} · every seat busts ${pct(allBust / N)} · split pots ${pct(ties / N)}`);
  console.log('   winning total:', Object.entries(winTotal).sort((a, b) => +a[0] - +b[0]).map(([t, n]) => `${t}:${pct(n / N)}`).join(' '));
  console.log('   win rate by up card:', ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10'].map((k) => `${k}:${pct(byUp[k].w / byUp[k].n)}`).join(' '));
  void rankName;
}

// ---------------------------------------------------------------- B + C
{
  const N = 3000;
  const buckets = Array.from({ length: 10 }, () => ({ n: 0, pred: 0, won: 0 }));
  let edge = 0;
  let bigEdge = 0;
  let mcMs = 0;
  for (let k = 0; k < N; k++) {
    const h = deal();
    const pub: McSeat[] = h.up.map((u) => ({ known: [u], unknown: HIDDEN, active: true }));
    const t0 = performance.now();
    const fair = winProbs(pub, DRAWS, 1500, rnd);
    mcMs += performance.now() - t0;
    const r = play(h);
    for (let i = 0; i < SEATS; i++) {
      const b = buckets[Math.min(9, Math.floor(fair[i] / 10))];
      b.n++;
      b.pred += fair[i] / 100;
      b.won += r.pay[i] / 100;
    }
    // owner of seat 0 also knows its hidden card
    const informed = winProbs(
      pub.map((s, i) => (i === 0 ? { known: [...h.hidden[0], h.up[0]], unknown: 0, active: true } : s)),
      DRAWS,
      800,
      rnd,
    );
    const d = Math.abs(informed[0] - fair[0]);
    edge += d;
    if (d >= 10) bigEdge++;
  }
  console.log('\nB. House fair value calibration (public info, 1500 sims), %d hands, %s ms per table', N, (mcMs / N).toFixed(1));
  for (const [i, b] of buckets.entries()) if (b.n > 30) console.log(`   predicted ${i * 10}-${i * 10 + 10}%: mean ${pct(b.pred / b.n)} vs realized ${pct(b.won / b.n)}  (n=${b.n})`);
  console.log('\nC. What the hidden card is worth to its owner');
  console.log(`   mean |informed - public| = ${(edge / N).toFixed(1)} price points · owner edge >= 10 points on ${pct(bigEdge / N)} of seats`);
  console.log(`   => trading 10 contracts on that edge is worth ~$${((edge / N) * 10).toFixed(0)} per hand on average to an owner`);
}

// ---------------------------------------------------------------- D
{
  const N = 6000;
  let dSum = 0;
  let dBig = 0;
  let n = 0;
  for (let k = 0; k < N; k++) {
    const h = deal();
    // honest: seat 0 plays the house rule; throw: seat 0 hits until it busts
    const honest = play(h).pay[0] / 100;
    const thrown = play(h, { 0: (c) => handTotal(c).total <= 21 }).pay[0] / 100;
    const d = honest - thrown;
    dSum += d;
    if (d > 0) dBig++;
    n++;
  }
  const dp = dSum / n;
  console.log('\nD. Throwing (owner of a seat busts it on purpose vs plays the house rule), %d hands', N);
  console.log(`   throwing cuts the seat's win chance by ${pct(dp)} on average (from the deal); it changes the outcome in ${pct(dBig / n)} of hands`);
  console.log('   A throw gains (100 x short - bonus) x (drop in win chance). Expected gain per hand at the deal:');
  const shorts = [1, 2, 3, 4, 6, 10];
  console.log('   bonus  ' + shorts.map((q) => `short ${q}`.padStart(9)).join(''));
  for (const bonus of [0, 100, 200, 300, 500]) {
    console.log(`   $${String(bonus).padEnd(5)}` + shorts.map((q) => `$${((100 * q - bonus) * dp).toFixed(0)}`.padStart(9)).join(''));
  }
  console.log('   Throwing pays exactly when short > bonus/100: with $300 (Block 2) it loses at a short of 1-2, breaks even at 3, pays from 4 up.');
}
