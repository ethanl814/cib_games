import { describe, expect, it } from 'vitest';
import * as E from '../server/games/throw/engine.js';

const NAMES: Record<string, string> = Object.fromEntries('abcdefghijklmno'.split('').map((c) => [c, `P-${c}`]));
const C = (code: string) => E.parseCard(code);

function make(over: Partial<E.ThrowSettings> = {}, groups: string[][] = [['a', 'b', 'c', 'd']], seed = 7) {
  const settings = E.normalizeSettings({ seats: 4, houseMM: false, ...over });
  return E.createState(settings, { groups, labels: groups.map((_, i) => String.fromCharCode(65 + i)) }, NAMES, seed, 0);
}

/** Put specific cards on every table: per seat [hidden..., up, ...pile]. */
function rig(state: E.ThrowState, seats: { hidden: string[]; up: string; pile: string[] }[]) {
  for (const t of state.tables) {
    t.deal = {
      hidden: seats.map((s) => s.hidden.map(C)),
      up: seats.map((s) => C(s.up)),
      piles: seats.map((s) => s.pile.map(C)),
    };
  }
}

function order(state: E.ThrowState, pid: string, seat: number, side: 'buy' | 'sell', price: number, qty: number, ioc = false) {
  return E.applyAction(state, pid, { type: 'order', seat, side, price, qty, ioc }, 1);
}

function cashSum(t: E.TableState) {
  return Object.values(t.cash).reduce((a, b) => a + b, 0);
}

describe('cards', () => {
  it('codes round-trip and values follow blackjack', () => {
    for (let c = 0; c < 52; c++) expect(E.parseCard(E.cardCode(c))).toBe(c);
    expect(new Set(Array.from({ length: 52 }, (_, c) => E.cardCode(c))).size).toBe(52);
    expect(E.handTotal([C('AS'), C('KH')])).toEqual({ total: 21, soft: true });
    expect(E.handTotal([C('AS'), C('AH'), C('9D')])).toEqual({ total: 21, soft: true });
    expect(E.handTotal([C('AS'), C('9D'), C('5C')])).toEqual({ total: 15, soft: false });
    expect(E.handTotal([C('KS'), C('QD'), C('5C')]).total).toBe(25);
    expect(E.handTotal([C('10S'), C('JD')]).total).toBe(20);
    expect(E.houseWantsHit([C('10S'), C('6D')])).toBe(true);
    expect(E.houseWantsHit([C('AS'), C('6D')])).toBe(false); // soft 17 stands
  });

  it('pays the highest total <= 21; all bust -> lowest; ties split', () => {
    expect(E.payouts([20, 18, 22, 20])).toEqual({ winners: [0, 3], pay: [50, 0, 0, 50] });
    expect(E.payouts([25, 22, 23])).toEqual({ winners: [1], pay: [0, 100, 0] });
    expect(E.payouts([22, 22, 30]).pay).toEqual([50, 50, 0]);
    const p = E.payouts([19, 19, 19]).pay;
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });
});

describe('dealing and draws', () => {
  it('separate mode (default): each table gets its own deck, and a seed always deals the same', () => {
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
      const all = [...t.deal.hidden.flat(), ...t.deal.up, ...t.deal.piles.flat()];
      expect(new Set(all).size).toBe(all.length);
    }
    // same seed, same deals; and the next hand is deterministic too
    const again = make({}, groups, 31);
    expect(again.tables.map((t) => JSON.stringify(t.deal))).toEqual(deals);
    for (const st of [s, again]) while (st.hand === 1) E.endPhase(st, 10);
    expect(again.tables.map((t) => JSON.stringify(t.deal))).toEqual(s.tables.map((t) => JSON.stringify(t.deal)));
    // draws come from each table's own pile
    E.endPhase(s, 20);
    E.endPhase(s, 21);
    for (const t of s.tables) t.seats.forEach((seat, i) => expect(seat.drawn).toEqual(t.deal.piles[i].slice(0, seat.drawn.length)));
    // separate decks: score is plain P&L even with several tables
    while (s.status !== 'finished') E.endPhase(s, 30);
    const r = E.results(s);
    for (const id of Object.keys(r)) expect(r[id].score).toBe(r[id].pnl);
  });

  it('duplicate mode: every table gets the same cards, whatever other seats decide', () => {
    const s = make({ maxDraws: 3, dealMode: 'duplicate' }, [
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(JSON.stringify(s.tables[0].deal)).toBe(JSON.stringify(s.tables[1].deal));
    // play three draw rounds: table A humans always hit, table B humans always stand
    for (let r = 0; r < 3; r++) {
      E.endPhase(s, 10); // trade -> decide
      if (s.phase !== 'decide') break;
      for (const p of ['a', 'b']) E.applyAction(s, p, { type: 'decide', choice: 'hit' }, 11);
      for (const p of ['c', 'd']) E.applyAction(s, p, { type: 'decide', choice: 'stand' }, 11);
      E.endPhase(s, 12); // resolve
    }
    for (const t of s.tables) {
      t.seats.forEach((seat, i) => expect(seat.drawn).toEqual(s.tables[0].deal.piles[i].slice(0, seat.drawn.length)));
    }
    // house seats follow the same rule on the same cards, so they are identical across tables
    for (let i = 0; i < 4; i++) {
      if (s.tables[0].seats[i].owner === null && s.tables[1].seats[i].owner === null) {
        expect(s.tables[0].seats[i].drawn).toEqual(s.tables[1].seats[i].drawn);
      }
    }
    // every table shows the same up cards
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

  it('never deals a card twice in a hand', () => {
    const s = make({ seats: 6, maxDraws: 4, hiddenCards: 2 });
    const d = s.tables[0].deal;
    const all = [...d.hidden.flat(), ...d.up, ...d.piles.flat()];
    expect(new Set(all).size).toBe(all.length);
    expect(s.settings.maxDraws).toBe(4); // 6 x (2 + 1 + 4) = 42 <= 52
  });

  it('undecided seats and house seats use the house rule; busts are silent', () => {
    const s = make({}, [['a', 'b']]);
    rig(s, [
      { hidden: ['10S'], up: ['6H'][0], pile: ['KD', '2C', '3C'] },
      { hidden: ['10H'], up: '7H', pile: ['2D', '2S', '3S'] },
      { hidden: ['5S'], up: '5H', pile: ['4D', '4S', '4C'] },
      { hidden: ['AS'], up: '6S', pile: ['9D', '9S', '9C'] },
    ]);
    E.endPhase(s, 10); // -> decide; nobody decides
    E.endPhase(s, 20); // resolve by house rule
    const t = s.tables[0];
    expect(t.seats[0].drawn.map(E.cardCode)).toEqual(['KD']); // 16 hits -> 26 bust
    expect(t.seats[0].busted).toBe(true);
    expect(t.seats[1].drawn).toEqual([]); // 17 stands
    expect(t.seats[2].drawn.map(E.cardCode)).toEqual(['4D']); // 10 hits -> 14
    expect(t.seats[3].drawn).toEqual([]); // soft 17 stands
    const other = E.playerView(s, s.tables[0].seats[1].owner === 'a' ? 'b' : 'a')!;
    const bustedSeat = other.seats[0];
    if (!bustedSeat.mine) {
      expect(bustedSeat.busted).toBeNull();
      expect(bustedSeat.active).toBe(false);
    }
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
    const cards = [0, 1, 2, 3].map(() => ({ hidden: ['2C'], up: '3C', pile: ['2D', '2H', '2S'] }));
    cards[seatA] = { hidden: ['KS'], up: 'QS', pile: ['5S', '2H', '2S'] }; // 20, a hit busts
    cards[seatB] = { hidden: ['9H'], up: '9D', pile: ['KH', '3H', '4H'] }; // 18
    rig(s, cards);
    // a sells 3 of its own seat to b
    order(s, 'b', seatA, 'buy', 60, 3);
    expect(order(s, 'a', seatA, 'sell', 60, 3).filled).toBe(3);
    E.endPhase(s, 10); // -> decide
    E.applyAction(s, 'a', { type: 'decide', choice: 'hit' }, 11);
    E.applyAction(s, 'b', { type: 'decide', choice: 'stand' }, 11);
    E.endPhase(s, 12); // a busts
    while (s.phase !== 'settle') E.endPhase(s, 20);
    const r = s.tables[0].lastResult!;
    expect(r.busted[seatA]).toBe(true);
    expect(r.suspectedThrow[seatA]).toBe(true);
    expect(r.ownerPos[seatA]).toBe(-3);
    // the house seats were dealt 5, hit to 7.. at most 11, so b's 18 wins
    expect(r.winners).toEqual([seatB]);
    expect(r.bonus.b).toBe(300);
    expect(r.pnl.a).toBe(180); // sold 3 at 60, seat paid 0
    expect(r.pnl.b).toBe(-180 + 300);
  });
});

describe('house fair value', () => {
  it('simulated win probabilities add to 100 and respond to cards', () => {
    let x = 1;
    const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const unknown = (up: string): E.McSeat => ({ known: [C(up)], unknown: 1, active: true });
    const even = E.winProbs([unknown('7S'), unknown('7H'), unknown('7D'), unknown('7C')], 3, 4000, rnd);
    expect(even.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    for (const p of even) expect(Math.abs(p - 25)).toBeLessThan(4);
    const strong = E.winProbs([{ known: [C('KS'), C('QS')], unknown: 0, active: false }, unknown('5H'), unknown('6D'), unknown('4C')], 3, 4000, rnd);
    expect(strong[0]).toBeGreaterThan(40);
    const dead = E.winProbs([{ known: [C('KS'), C('QS'), C('5S')], unknown: 0, active: false }, unknown('5H'), unknown('6D'), unknown('4C')], 3, 4000, rnd);
    expect(dead[0]).toBeLessThan(1);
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
        () => E.applyAction(s, 'a', { type: 'decide', choice: 'hit' }, 101),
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
  /** Hidden cards (except one seat's) and undrawn pile cards at table `ti`. */
  function hiddenCodes(s: E.ThrowState, exceptSeat: number | null, ti = 0) {
    const t = s.tables[ti];
    const codes: string[] = [];
    t.deal.hidden.forEach((h, i) => {
      if (i !== exceptSeat) codes.push(...h.map(E.cardCode));
    });
    t.deal.piles.forEach((p, i) => codes.push(...p.slice(t.seats[i].drawn.length).map(E.cardCode)));
    return codes;
  }

  it('players see only their own hidden cards and only their own table until the reveal', () => {
    const s = make({ seats: 5, hiddenCards: 2 }, [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ]);
    order(s, 'd', 0, 'buy', 30, 1);
    for (const phaseStep of [0, 1, 2]) {
      for (const p of ['a', 'b', 'c']) {
        const v = E.playerView(s, p)!;
        const json = JSON.stringify(v);
        const mySeat = s.playerSeat[p];
        for (const code of hiddenCodes(s, mySeat)) {
          // pile cards already drawn are public; skip those
          expect(json).not.toContain(`"${code}"`);
        }
        for (const code of s.tables[0].deal.hidden[mySeat].map(E.cardCode)) expect(json).toContain(`"${code}"`);
        for (const other of ['d', 'e', 'f']) expect(json).not.toContain(other === 'd' ? '"d"' : `"${other}"`);
        expect(v.seats.every((x) => !x.mine ? x.hidden === null && x.total === null : true)).toBe(true);
      }
      // the projector shows each table's public cards only (decks differ per table, so check per table)
      E.screenView(s).tables.forEach((tv, ti) => {
        const json = JSON.stringify(tv);
        for (const code of hiddenCodes(s, null, ti)) expect(json).not.toContain(`"${code}"`);
      });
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
