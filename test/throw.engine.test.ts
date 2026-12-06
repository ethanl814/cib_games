import { describe, expect, it } from 'vitest';
import * as E from '../server/games/throw/engine.js';

const NAMES: Record<string, string> = Object.fromEntries('abcdefghijklmno'.split('').map((c) => [c, `P-${c}`]));

function make(over: Partial<E.ThrowSettings> = {}, groups: string[][] = [['a', 'b', 'c', 'd']], seed = 7) {
  const settings = E.normalizeSettings({ seats: 4, houseMM: false, ...over });
  return E.createState(settings, { groups, labels: groups.map((_, i) => String.fromCharCode(65 + i)) }, NAMES, seed, 0);
}

/** Put specific dice on every table: per seat its secret dice, face-up die and the dice it would roll. */
function rig(state: E.ThrowState, seats: { hidden: number[]; up: number; pile: number[] }[]) {
  for (const t of state.tables) {
    t.deal = {
      hidden: seats.map((s) => s.hidden.slice()),
      up: seats.map((s) => s.up),
      piles: seats.map((s) => s.pile.slice()),
    };
  }
}

function order(state: E.ThrowState, pid: string, seat: number, side: 'buy' | 'sell', price: number, qty: number, ioc = false) {
  return E.applyAction(state, pid, { type: 'order', seat, side, price, qty, ioc }, 1);
}

function cashSum(t: E.TableState) {
  return Object.values(t.cash).reduce((a, b) => a + b, 0);
}

describe('dice', () => {
  it('busts only on a rolled die matching a secret die; the house rolls under the line', () => {
    expect(E.bustsOn([2, 5], 5)).toBe(true);
    expect(E.bustsOn([2, 5], 3)).toBe(false);
    expect(E.bustsOn([4, 4], 4)).toBe(true);
    expect(E.sum([6, 6, 1])).toBe(13);
    expect(E.houseWantsRoll(13, 14)).toBe(true);
    expect(E.houseWantsRoll(14, 14)).toBe(false);
    for (let k = 0; k < 200; k++) {
      const d = E.rollDie(Math.random);
      expect(d >= 1 && d <= 6 && Number.isInteger(d)).toBe(true);
    }
  });

  it('pays the highest total among seats that didn’t bust; all bust -> highest; ties split', () => {
    expect(E.payouts([20, 18, 22, 20], [false, false, true, false])).toEqual({ winners: [0, 3], pay: [50, 0, 0, 50] });
    expect(E.payouts([25, 12, 23], [true, false, true])).toEqual({ winners: [1], pay: [0, 100, 0] });
    expect(E.payouts([22, 22, 30], [true, true, true]).pay).toEqual([0, 0, 100]);
    const p = E.payouts([19, 19, 19], [false, false, false]).pay;
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });
});

describe('dealing and draws', () => {
  it('separate mode (default): each table rolls its own dice, and a seed always rolls the same', () => {
    const groups = [
      ['a', 'b'],
      ['c', 'd'],
      ['e', 'f'],
    ];
    const s = make({}, groups, 31);
    expect(s.settings.dealMode).toBe('separate');
    const deals = s.tables.map((t) => JSON.stringify(t.deal));
    expect(new Set(deals).size).toBe(3);
    for (const t of s.tables) {
      expect(t.deal.hidden.every((h) => h.length === 2)).toBe(true);
      const all = [...t.deal.hidden.flat(), ...t.deal.up, ...t.deal.piles.flat()];
      expect(all.every((d) => d >= 1 && d <= 6)).toBe(true);
    }
    // same seed, same deals; and the next hand is deterministic too
    const again = make({}, groups, 31);
    expect(again.tables.map((t) => JSON.stringify(t.deal))).toEqual(deals);
    for (const st of [s, again]) while (st.hand === 1) E.endPhase(st, 10);
    expect(again.tables.map((t) => JSON.stringify(t.deal))).toEqual(s.tables.map((t) => JSON.stringify(t.deal)));
    // rolls come from each table's own dice
    E.endPhase(s, 20);
    E.endPhase(s, 21);
    for (const t of s.tables) t.seats.forEach((seat, i) => expect(seat.drawn).toEqual(t.deal.piles[i].slice(0, seat.drawn.length)));
    // separate decks: score is plain P&L even with several tables
    while (s.status !== 'finished') E.endPhase(s, 30);
    const r = E.results(s);
    for (const id of Object.keys(r)) expect(r[id].score).toBe(r[id].pnl);
  });

  it('duplicate mode: every table gets the same dice, whatever other seats decide', () => {
    const s = make({ maxDraws: 3, dealMode: 'duplicate' }, [
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(JSON.stringify(s.tables[0].deal)).toBe(JSON.stringify(s.tables[1].deal));
    // play three roll rounds: table A humans always roll, table B humans always stop
    for (let r = 0; r < 3; r++) {
      E.endPhase(s, 10); // trade -> decide
      if (s.phase !== 'decide') break;
      for (const p of ['a', 'b']) E.applyAction(s, p, { type: 'decide', choice: 'roll' }, 11);
      for (const p of ['c', 'd']) E.applyAction(s, p, { type: 'decide', choice: 'stop' }, 11);
      E.endPhase(s, 12); // resolve
    }
    for (const t of s.tables) {
      t.seats.forEach((seat, i) => expect(seat.drawn).toEqual(s.tables[0].deal.piles[i].slice(0, seat.drawn.length)));
    }
    // house seats follow the same rule on the same dice, so they are identical across tables
    for (let i = 0; i < 4; i++) {
      if (s.tables[0].seats[i].owner === null && s.tables[1].seats[i].owner === null) {
        expect(s.tables[0].seats[i].drawn).toEqual(s.tables[1].seats[i].drawn);
      }
    }
    // every table shows the same face-up dice
    const views = ['a', 'c'].map((p) => E.playerView(s, p)!);
    expect(views[0].seats.map((x) => x.up)).toEqual(views[1].seats.map((x) => x.up));
  });

  it('splits a table the host overfilled so everyone gets a seat', () => {
    const s = make({ seats: 4 }, [['a', 'b', 'c', 'd', 'e', 'f']]);
    expect(s.tables.map((t) => t.humans.length)).toEqual([4, 2]);
    expect(s.tables.map((t) => t.label)).toEqual(['A', 'A2']);
    for (const p of 'abcdef') expect(E.playerView(s, p)).not.toBeNull();
    expect(Object.keys(E.results(s)).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('the house rule decides for house seats and silent owners; a bust stays secret and can keep rolling', () => {
    const s = make({ houseRollBelow: 14 }, [['a', 'b']]);
    rig(s, [
      { hidden: [3, 5], up: 2, pile: [5, 6, 1] }, // 10: rolls a 5 -> bust (matches a secret 5)
      { hidden: [6, 6], up: 3, pile: [2, 2, 2] }, // 15: stops
      { hidden: [1, 2], up: 4, pile: [6, 4, 5] }, // 7: rolls 6 -> 13, rolls again
      { hidden: [4, 4], up: 1, pile: [3, 3, 3] }, // 9: rolls 3 -> 12
    ]);
    E.endPhase(s, 10); // -> decide; nobody decides
    E.endPhase(s, 20); // resolve by the house rule
    const t = s.tables[0];
    expect(t.seats[0].drawn).toEqual([5]);
    expect(t.seats[0].busted).toBe(true);
    expect(t.seats[0].done).toBe(false); // silent: still looks live
    expect(t.seats[1].drawn).toEqual([]);
    expect(t.seats[1].done).toBe(true);
    expect(t.seats[2].drawn).toEqual([6]);
    expect(t.seats[3].drawn).toEqual([3]);
    // whoever doesn't own seat 0 can't tell it's bust
    const viewer = ['a', 'b'].find((p) => s.playerSeat[p] !== 0)!;
    const v = E.playerView(s, viewer)!;
    expect(v.seats[0].busted).toBeNull();
    expect(v.seats[0].active).toBe(true);
    expect(v.seats[0].showing).toBe(7);
    // the owner can (if seat 0 is theirs)
    const owner = ['a', 'b'].find((p) => s.playerSeat[p] === 0);
    if (owner) expect(E.playerView(s, owner)!.seats[0].busted).toBe(true);
    // with busts announced, a bust seat is out at once and everyone sees it
    const ann = make({ houseRollBelow: 14, announceBusts: true }, [['a', 'b']]);
    rig(ann, [
      { hidden: [3, 5], up: 2, pile: [5, 6, 1] },
      { hidden: [6, 6], up: 3, pile: [2, 2, 2] },
      { hidden: [1, 2], up: 4, pile: [6, 4, 5] },
      { hidden: [4, 4], up: 1, pile: [3, 3, 3] },
    ]);
    E.endPhase(ann, 10);
    E.endPhase(ann, 20);
    expect(ann.tables[0].seats[0].done).toBe(true);
    expect(E.playerView(ann, viewer)!.seats[0].busted).toBe(true);
  });

  it('the highest total that didn’t bust wins at the reveal', () => {
    const s = make({}, [['a', 'b']]);
    rig(s, [
      { hidden: [6, 5], up: 6, pile: [5, 1, 1] }, // 17, would bust rolling a 5
      { hidden: [2, 2], up: 3, pile: [6, 6, 6] }, // 7 -> 13 -> 19 -> 25 (never rolls a 2)
      { hidden: [1, 1], up: 1, pile: [1, 4, 4] }, // 3 -> rolls 1: bust
      { hidden: [3, 4], up: 6, pile: [2, 2, 2] }, // 13 -> 15
    ]);
    while (s.phase !== 'settle') E.endPhase(s, 10);
    const r = s.tables[0].lastResult!;
    expect(r.totals[1]).toBeGreaterThan(17);
    expect(r.busted).toEqual([false, false, true, false]);
    expect(r.winners).toEqual([1]);
    expect(r.hidden[1]).toEqual([2, 2]);
  });
});

describe('order book', () => {
  it('matches by price, then time, at the resting price, with partial fills', () => {
    const s = make();
    const t = s.tables[0];
    expect(order(s, 'a', 0, 'sell', 40, 2).ok).toBe(true);
    expect(order(s, 'b', 0, 'sell', 40, 3).ok).toBe(true);
    expect(order(s, 'c', 0, 'sell', 39, 1).ok).toBe(true);
    const r = order(s, 'd', 0, 'buy', 40, 5);
    expect(r.filled).toBe(5);
    expect(t.tape.slice(-3).map((x) => [x.seller, x.price, x.qty])).toEqual([
      ['c', 39, 1],
      ['a', 40, 2],
      ['b', 40, 2],
    ]);
    expect(t.pos.d[0]).toBe(5);
    expect(t.cash.d).toBe(-(39 + 80 + 80));
    expect(t.books[0].asks).toHaveLength(1);
    expect(t.books[0].asks[0]).toMatchObject({ pid: 'b', qty: 1, price: 40 });
    // the rest of an order that can't fill rests on the book
    expect(order(s, 'c', 0, 'buy', 41, 3).filled).toBe(1);
    expect(t.books[0].bids[0]).toMatchObject({ pid: 'c', qty: 2, price: 41 });
    expect(cashSum(t)).toBe(0);
  });

  it('IOC orders never rest; cancel and cancel-all work', () => {
    const s = make();
    const t = s.tables[0];
    order(s, 'a', 1, 'sell', 50, 1);
    expect(order(s, 'b', 1, 'buy', 55, 3, true).filled).toBe(1);
    expect(t.books[1].bids).toHaveLength(0);
    const r = order(s, 'c', 2, 'buy', 20, 2);
    order(s, 'c', 3, 'buy', 20, 2);
    expect(E.applyAction(s, 'c', { type: 'cancel', orderId: r.orderId! }, 2).ok).toBe(true);
    expect(t.books[2].bids).toHaveLength(0);
    expect(E.applyAction(s, 'c', { type: 'cancel', orderId: r.orderId! }, 2).ok).toBe(false);
    E.applyAction(s, 'c', { type: 'cancelAll' }, 3);
    expect(t.books[3].bids).toHaveLength(0);
  });

  it('a rejected order leaves your resting orders alone (no self-trade side effect)', () => {
    const s = make({ maxPosition: 3, maxOrderQty: 3 });
    const t = s.tables[0];
    const seat = (s.playerSeat.a + 1) % 4;
    expect(order(s, 'a', seat, 'sell', 40, 2).ok).toBe(true); // resting ask
    expect(order(s, 'a', seat, 'buy', 30, 2).ok).toBe(true); // resting bid
    // buying 2 more at 45 would cross a's own ask but breaks the long limit (2 resting + 2 > 3)
    const r = order(s, 'a', seat, 'buy', 45, 2);
    expect(r.ok).toBe(false);
    expect(t.books[seat].asks).toHaveLength(1);
    expect(t.books[seat].asks[0]).toMatchObject({ pid: 'a', price: 40, qty: 2 });
    expect(t.books[seat].bids).toHaveLength(1);
    // an accepted crossing order does pull the crossing ask
    expect(order(s, 'a', seat, 'buy', 45, 1).ok).toBe(true);
    expect(t.books[seat].asks).toHaveLength(0);
  });

  it('prevents self-trades by pulling your own crossing orders', () => {
    const s = make();
    const t = s.tables[0];
    order(s, 'a', 2, 'sell', 40, 2);
    const r = order(s, 'a', 2, 'buy', 45, 1);
    expect(r.filled).toBe(0);
    expect(t.books[2].asks).toHaveLength(0);
    expect(t.books[2].bids[0]).toMatchObject({ pid: 'a', price: 45 });
    expect(t.tape).toHaveLength(0);
  });

  it('enforces position limits counting resting orders, and the own-seat short limit', () => {
    const s = make({ maxPosition: 3, maxOrderQty: 3, ownShortLimit: 0 });
    const t = s.tables[0];
    const own = s.playerSeat.a;
    const other = (own + 1) % 4;
    expect(order(s, 'a', other, 'buy', 30, 2).ok).toBe(true);
    expect(order(s, 'a', other, 'buy', 30, 2).ok).toBe(false); // 2 resting + 2 > 3
    expect(order(s, 'a', other, 'sell', 70, 3).ok).toBe(true); // short side on other seats is maxPosition
    expect(order(s, 'a', other, 'sell', 70, 1).ok).toBe(false);
    // own seat: can't go short at all
    expect(order(s, 'a', own, 'sell', 50, 1).error).toMatch(/own seat/);
    // ...but can sell what you own
    order(s, 'b', own, 'sell', 20, 2);
    order(s, 'a', own, 'buy', 20, 2);
    expect(t.pos.a[own]).toBe(2);
    expect(order(s, 'a', own, 'sell', 90, 2).ok).toBe(true);
    expect(order(s, 'a', own, 'sell', 90, 1).ok).toBe(false); // resting sells count
    const s2 = make({ maxPosition: 5, ownShortLimit: 2 });
    const own2 = s2.playerSeat.a;
    expect(order(s2, 'a', own2, 'sell', 60, 2).ok).toBe(true);
    expect(order(s2, 'a', own2, 'sell', 60, 1).ok).toBe(false);
    expect(order(s, 'a', other, 'buy', 0, 1).ok).toBe(false);
    expect(order(s, 'a', other, 'buy', 100, 1).ok).toBe(false);
    expect(order(s, 'a', other, 'buy', 50, 4).ok).toBe(false); // over max order qty after clamp
  });

  it('closes trading during the reveal and while paused', () => {
    const s = make({ maxDraws: 1 });
    E.pause(s, 5);
    expect(order(s, 'a', 0, 'buy', 30, 1).error).toMatch(/Paused/);
    E.resume(s, 6);
    while (s.phase !== 'settle') E.endPhase(s, 10);
    expect(order(s, 'a', 0, 'buy', 30, 1).ok).toBe(false);
  });
});

describe('settlement', () => {
  it('is zero-sum among traders and the house, plus owner bonuses', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = make({ houseMM: true, ownerBonus: 300, ownShortLimit: 10, maxDraws: 2, mcSims: 300 }, [['a', 'b', 'c', 'd']], seed);
      const t = s.tables[0];
      let x = seed;
      const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let k = 0; k < 60; k++) {
        const p = 'abcd'[Math.floor(rnd() * 4)];
        order(s, p, Math.floor(rnd() * 4), rnd() < 0.5 ? 'buy' : 'sell', 1 + Math.floor(rnd() * 99), 1 + Math.floor(rnd() * 3));
      }
      while (s.phase !== 'settle') E.endPhase(s, 10);
      const r = t.lastResult!;
      const bonus = Object.values(r.bonus).reduce((a, b) => a + b, 0);
      expect(cashSum(t)).toBeCloseTo(bonus, 6);
      expect(r.pay.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
      for (const id of Object.keys(t.pos)) expect(t.pos[id].every((p) => p === 0)).toBe(true);
      expect(t.books.every((b) => b.bids.length === 0 && b.asks.length === 0)).toBe(true);
    }
  });

  it('pays the owner bonus and flags a thrown seat', () => {
    const s = make({ ownShortLimit: 5, ownerBonus: 300 }, [['a', 'b']]);
    const seatA = s.playerSeat.a;
    const seatB = s.playerSeat.b;
    const dice = [0, 1, 2, 3].map(() => ({ hidden: [1, 1], up: 1, pile: [1, 1, 1] })); // house seats: 3 then bust
    dice[seatA] = { hidden: [6, 5], up: 6, pile: [4, 4, 4] }; // 17: strong if it rolls on
    dice[seatB] = { hidden: [6, 3], up: 5, pile: [3, 2, 2] }; // 14
    rig(s, dice);
    // a sells 3 of its own seat to b, then sinks it by stopping... on 17? No: by rolling into nothing.
    order(s, 'b', seatA, 'buy', 60, 3);
    expect(order(s, 'a', seatA, 'sell', 60, 3).filled).toBe(3);
    E.endPhase(s, 10); // -> decide
    E.applyAction(s, 'a', { type: 'decide', choice: 'stop' }, 11); // stops on 17 (above the line: not a throw)
    E.applyAction(s, 'b', { type: 'decide', choice: 'roll' }, 11); // 14 + 3 -> bust (matches a secret 3)
    E.endPhase(s, 12);
    while (s.phase !== 'settle') E.endPhase(s, 20);
    const r = s.tables[0].lastResult!;
    expect(r.winners).toEqual([seatA]);
    expect(r.suspectedThrow[seatA]).toBe(false);
    expect(r.bonus.a).toBe(300);
    expect(r.pnl.a).toBe(180 - 300 + 300); // sold 3 at 60, paid 3 x 100, bonus 300

    // the same seat stopped on a low total while short: flagged
    const t2 = make({ ownShortLimit: 5, ownerBonus: 0 }, [['a', 'b']]);
    const lowA = t2.playerSeat.a;
    const low = [0, 1, 2, 3].map(() => ({ hidden: [2, 3], up: 4, pile: [6, 6, 6] })); // 9 -> 15 -> 21 -> 27
    low[lowA] = { hidden: [1, 2], up: 1, pile: [6, 6, 6] }; // 4: would roll to 22 but stops
    rig(t2, low);
    order(t2, 'b', lowA, 'buy', 20, 2);
    order(t2, 'a', lowA, 'sell', 20, 2);
    E.endPhase(t2, 10);
    E.applyAction(t2, 'a', { type: 'decide', choice: 'stop' }, 11);
    while (t2.phase !== 'settle') E.endPhase(t2, 20);
    const r2 = t2.tables[0].lastResult!;
    expect(r2.winners).not.toContain(lowA);
    expect(r2.suspectedThrow[lowA]).toBe(true);
    expect(r2.ownerPos[lowA]).toBe(-2);
  });
});

describe('house fair value', () => {
  it('simulated win probabilities add to 100 and respond to the dice', () => {
    let x = 1;
    const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const unknown = (up: number, drawn: number[] = [], active = true): E.McSeat => ({ up, drawn, secret: null, active });
    const even = E.winProbs([unknown(3), unknown(3), unknown(3), unknown(3)], 3, 4000, rnd);
    expect(even.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    for (const p of even) expect(Math.abs(p - 25)).toBeLessThan(4);
    // a known 6-6 + 6 = 18 that has stopped is strong
    const strong = E.winProbs([{ up: 6, drawn: [], secret: [6, 6], active: false }, unknown(2), unknown(3), unknown(1)], 3, 4000, rnd);
    expect(strong[0]).toBeGreaterThan(50);
    // a known bust (rolled a 4 with a secret 4) only wins if everyone else busts too
    const dead = E.winProbs([{ up: 6, drawn: [4], secret: [4, 6], active: false }, unknown(2), unknown(3), unknown(1)], 3, 4000, rnd);
    const alive = E.winProbs([{ up: 6, drawn: [4], secret: [3, 6], active: false }, unknown(2), unknown(3), unknown(1)], 3, 4000, rnd);
    expect(dead[0]).toBeLessThan(alive[0] / 4);
    // public face-up dice move the price: a seat showing 6 + 6 rolled beats one showing 1
    const shown = E.winProbs([unknown(6, [6], false), unknown(1, [], false), unknown(3, [], false), unknown(3, [], false)], 0, 4000, rnd);
    expect(shown[0]).toBeGreaterThan(shown[1] + 20);
  });

  it('the house quotes around public fair value, which sums to ~100 per table', () => {
    const s = make({ houseMM: true, houseSpread: 10, houseSize: 2 });
    const t = s.tables[0];
    expect(t.fair.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    t.books.forEach((b, i) => {
      const bid = b.bids.find((o) => o.pid === E.HOUSE);
      const ask = b.asks.find((o) => o.pid === E.HOUSE);
      if (bid) expect(Math.abs(bid.price - (t.fair[i] - 5))).toBeLessThanOrEqual(0.5);
      if (ask) expect(Math.abs(ask.price - (t.fair[i] + 5))).toBeLessThanOrEqual(0.5);
    });
    expect(s.mcMs).toBeLessThan(250);
  });
});

describe('phases, timers and control', () => {
  it('runs trade -> decide -> trade ... -> settle -> next hand -> finished on the clock', () => {
    const s = make({ hands: 2, maxDraws: 2, tradeSeconds: 10, decideSeconds: 5, drawTradeSeconds: 7, revealSeconds: 4 });
    expect(s.phaseEndsAt).toBe(10_000);
    expect(E.tick(s, 9_999)).toBe(false);
    const seen: string[] = [];
    let now = 10_000;
    for (let i = 0; i < 40 && s.status !== 'finished'; i++) {
      now = s.phaseEndsAt!;
      E.tick(s, now);
      if ((s.status as string) !== 'finished') seen.push(`${s.hand}:${s.phase}:${s.drawRound}`);
    }
    expect(s.status).toBe('finished');
    expect(s.handLog).toHaveLength(2);
    // hand 1: decide/trade pairs, then settle; then hand 2 opens with a fresh trade window
    expect(seen[0]).toBe('1:decide:0');
    expect(seen[1]).toBe('1:trade:1');
    const settle1 = seen.findIndex((x) => x.startsWith('1:settle'));
    expect(settle1).toBeGreaterThan(0);
    expect(seen[settle1 + 1]).toBe('2:trade:0');
    expect(seen.filter((x) => x.includes(':settle:'))).toHaveLength(2);
  });

  it('pause freezes time and resume restores it', () => {
    const s = make({ tradeSeconds: 30 });
    E.pause(s, 10_000);
    expect(s.pausedRemainingMs).toBe(20_000);
    expect(E.tick(s, 10_000_000)).toBe(false);
    E.resume(s, 50_000);
    expect(s.phaseEndsAt).toBe(70_000);
    expect(E.hostCommand(s, 'setSeconds', { phase: 'decide', seconds: 9 }, 0).ok).toBe(true);
    expect(s.settings.decideSeconds).toBe(9);
    expect(E.hostCommand(s, 'setSeconds', { phase: 'nope', seconds: 9 }, 0).ok).toBe(false);
  });

  it('advance while paused stays paused on the next phase', () => {
    const s = make();
    E.pause(s, 1000);
    E.hostCommand(s, 'advance', {}, 2000);
    expect(s.phase).toBe('decide');
    expect(s.status).toBe('paused');
    expect(s.phaseEndsAt).toBeNull();
    expect(s.pausedRemainingMs).toBe(s.settings.decideSeconds * 1000);
  });

  it('finishNow throws away an unsettled hand', () => {
    const s = make({ hands: 3, maxDraws: 1 });
    while (s.phase !== 'settle') E.endPhase(s, 10);
    const after1 = { ...s.tables[0].cash };
    E.endPhase(s, 20); // hand 2 starts
    order(s, 'a', 0, 'sell', 30, 2);
    order(s, 'b', 0, 'buy', 30, 2);
    expect(s.tables[0].cash.a).not.toBe(after1.a);
    E.finishNow(s);
    expect(s.status).toBe('finished');
    expect(s.tables[0].cash).toEqual(after1);
    expect(s.handLog).toHaveLength(1);
    const res = E.results(s);
    for (const p of ['a', 'b', 'c', 'd']) expect(res[p].pnl).toBeCloseTo(after1[p], 6);
  });

  it('publishes Form 4 snapshots of owners’ own-seat positions after each trading window', () => {
    const s = make({ form4: 'phase', ownShortLimit: 5 }, [['a', 'b']]);
    const seatA = s.playerSeat.a;
    order(s, 'b', seatA, 'buy', 40, 2);
    order(s, 'a', seatA, 'sell', 40, 2);
    E.endPhase(s, 10);
    const snap = s.tables[0].form4[0];
    expect(snap.label).toMatch(/opening trade/);
    expect(snap.positions[seatA]).toBe(-2);
    expect(snap.positions[s.playerSeat.b]).toBe(0);
    expect(E.playerView(s, 'b')!.form4).toHaveLength(1);
    expect(E.screenView(s).tables[0].form4?.positions[seatA]).toBe(-2);
    const off = make({ form4: 'off' });
    E.endPhase(off, 10);
    expect(off.tables[0].form4).toHaveLength(0);
  });

  it('continues identically after a JSON save/restore mid-hand', () => {
    const run = (s: E.ThrowState, from: number) => {
      const steps: (() => void)[] = [
        () => order(s, 'a', 1, 'buy', 35, 2),
        () => order(s, 'b', 1, 'sell', 33, 1),
        () => E.endPhase(s, 100),
        () => E.applyAction(s, 'a', { type: 'decide', choice: 'roll' }, 101),
        () => E.endPhase(s, 110),
        () => order(s, 'c', 2, 'sell', 20, 3),
        () => order(s, 'd', 2, 'buy', 25, 3),
        () => E.endPhase(s, 120),
        () => E.endPhase(s, 130),
        () => E.endPhase(s, 140),
        () => E.endPhase(s, 150),
        () => E.endPhase(s, 160),
      ];
      for (let i = from; i < steps.length; i++) steps[i]();
    };
    const a = make({ houseMM: true, mcSims: 500, hands: 3 }, [['a', 'b', 'c', 'd']], 99);
    const prefix = (s: E.ThrowState) => {
      order(s, 'a', 1, 'buy', 35, 2);
      order(s, 'b', 1, 'sell', 33, 1);
      E.endPhase(s, 100);
    };
    prefix(a);
    const b = JSON.parse(JSON.stringify(a)) as E.ThrowState;
    run(a, 3);
    run(b, 3);
    // mcMs is a wall-clock measurement, the only thing allowed to differ
    expect(JSON.stringify({ ...b, mcMs: 0 })).toBe(JSON.stringify({ ...a, mcMs: 0 }));
  });
});

describe('privacy', () => {
  it('players see only their own secret dice and only their own table until the reveal', () => {
    const s = make({ seats: 5 }, [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ]);
    order(s, 'd', 0, 'buy', 30, 1);
    for (const phaseStep of [0, 1, 2]) {
      for (const p of ['a', 'b', 'c']) {
        const v = E.playerView(s, p)!;
        const json = JSON.stringify(v);
        const mySeat = s.playerSeat[p];
        // no deal, no upcoming rolls, nobody else's secret dice, total or bust
        expect(json).not.toMatch(/"(deal|piles|pile|moves)"/);
        v.seats.forEach((x, i) => {
          if (i === mySeat) {
            expect(x.hidden).toEqual(s.tables[0].deal.hidden[i]);
            expect(x.total).not.toBeNull();
          } else {
            expect(x.hidden).toBeNull();
            expect(x.total).toBeNull();
            expect(x.busted).toBeNull();
          }
        });
        for (const other of ['d', 'e', 'f']) expect(json).not.toContain(`"${other}"`);
      }
      // the projector shows public dice only
      for (const tv of E.screenView(s).tables) {
        expect(JSON.stringify(tv)).not.toMatch(/"(deal|piles|pile|moves)"/);
        for (const seat of tv.seats) {
          expect(seat.hidden).toBeNull();
          expect(seat.total).toBeNull();
        }
      }
      if (phaseStep < 2) E.endPhase(s, 10 + phaseStep);
    }
    while (s.phase !== 'settle') E.endPhase(s, 50);
    const after = E.playerView(s, 'a')!;
    expect(after.seats.every((x) => x.hidden !== null)).toBe(true);
    expect(after.result).not.toBeNull();
    expect(E.screenView(s).tables[0].result).not.toBeNull();
  });
});

describe('duplicate scoring', () => {
  it('compares each player with the owners of the same seat at other tables', () => {
    const s = make({ dealMode: 'duplicate' }, [
      ['a', 'b'],
      ['c', 'd'],
    ]);
    s.status = 'finished';
    s.tables[0].cash = { a: 100, b: -100, [E.HOUSE]: 0 };
    s.tables[1].cash = { c: 50, d: -50, [E.HOUSE]: 0 };
    s.handLog = [{ hand: 1, pnl: { a: 100, b: -100, c: 50, d: -50 }, seatOf: { a: 0, b: 1, c: 0, d: 1 } }];
    const r = E.results(s);
    expect(r.a).toEqual({ pnl: 100, score: 25 });
    expect(r.c).toEqual({ pnl: 50, score: -25 });
    expect(r.b).toEqual({ pnl: -100, score: -25 });
    expect(r.d).toEqual({ pnl: -50, score: 25 });
    // a seat nobody else held falls back to the hand's average
    s.handLog = [{ hand: 1, pnl: { a: 100, b: -100, c: 50, d: -50 }, seatOf: { a: 0, b: 1, c: 2, d: 3 } }];
    expect(E.results(s).a.score).toBe(100);
    // the same log with separate decks: score is plain P&L
    s.settings.dealMode = 'separate';
    expect(E.results(s).a.score).toBe(100);
    expect(E.results(s).d.score).toBe(-50);
    // one table: score is plain P&L
    const one = make({ dealMode: 'duplicate' }, [['a', 'b']]);
    one.handLog = [{ hand: 1, pnl: { a: 40, b: -40 }, seatOf: { a: 0, b: 1 } }];
    one.tables[0].cash = { a: 40, b: -40, [E.HOUSE]: 0 };
    expect(E.results(one).a).toEqual({ pnl: 40, score: 40 });
  });
});
