import { describe, expect, it } from 'vitest';
import { type PlacedStore, customersAt, territories } from '../shared/turf.js';
import { makeRng } from '../server/rng.js';
import * as E from '../server/games/turf/engine.js';
import { cityMap, drawEvents, generateCity } from '../server/games/turf/map.js';
import { turfModule } from '../server/games/turf/index.js';

const lineup = (n: number) => ({ groups: [Array.from({ length: n }, (_, i) => `p${i}`)], labels: ['A'] });
const names = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, `Player ${i}`]));
const make = (over: Partial<E.TurfSettings> = {}, n = 3, seed = 42) => E.createState(E.normalizeSettings({ ...E.DEFAULT_SETTINGS, ...over }), lineup(n), names(n), seed, 0);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe('Turf map and territories', () => {
  it('draws the same city from the same seed, with the right number of customers', () => {
    const a = generateCity(makeRng(7), 4, 9600);
    const b = generateCity(makeRng(7), 4, 9600);
    expect(a).toEqual(b);
    const m = cityMap(a);
    expect(m.spots).toHaveLength(4);
    expect(Math.abs(m.total - 9600)).toBeLessThan(10);
    expect(m.demand.every((d) => d > 0)).toBe(true);
    // biggest neighbourhood first
    expect(m.spots[0].customers).toBeGreaterThanOrEqual(m.spots[3].customers);
    // neighbourhoods are distinct places
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(Math.hypot(m.spots[i].x - m.spots[j].x, m.spots[i].y - m.spots[j].y)).toBeGreaterThan(5);
  });

  it('gives every customer to the nearest store and splits exact ties', () => {
    const map = { w: 4, h: 1, demand: [10, 20, 30, 40], spots: [], total: 100 };
    const t = territories(map, [{ x: 0, y: 0, size: 'kiosk' }, { x: 3, y: 0, size: 'kiosk' }]);
    expect(t.customers).toEqual([30, 70]);
    // two stores on the same cell share everything
    const same = territories(map, [{ x: 1, y: 0, size: 'kiosk' }, { x: 1, y: 0, size: 'kiosk' }]);
    expect(same.customers).toEqual([50, 50]);
    // a cell exactly between two stores is split
    const mid = territories({ w: 3, h: 1, demand: [10, 10, 10], spots: [], total: 30 }, [{ x: 0, y: 0, size: 'kiosk' }, { x: 2, y: 0, size: 'kiosk' }]);
    expect(mid.customers).toEqual([15, 15]);
    expect(mid.tie[1]).toBe(1);
    // nobody: nothing assigned
    expect(territories(map, [null, null]).customers).toEqual([0, 0]);
  });

  it('never loses or invents customers, and bigger stores reach farther', () => {
    const map = cityMap(generateCity(makeRng(3), 5, 8000));
    const stores: PlacedStore[] = [
      { x: 5, y: 5, size: 'kiosk' },
      { x: 20, y: 10, size: 'kiosk' },
      { x: 33, y: 18, size: 'kiosk' },
    ];
    const t = territories(map, stores);
    expect(sum(t.customers)).toBeCloseTo(sum(map.demand), 6);
    const big = territories(map, stores.map((s, i) => (i === 1 ? { ...s, size: 'flagship' as const } : s)));
    expect(big.customers[1]).toBeGreaterThan(t.customers[1]);
    expect(sum(big.customers)).toBeCloseTo(sum(map.demand), 6);
    // everyone the same size: same territories as all kiosks
    const all = territories(map, stores.map((s) => ({ ...s, size: 'store' as const })));
    all.customers.forEach((c, i) => expect(c).toBeCloseTo(t.customers[i], 6));
    expect(customersAt(map, stores.slice(0, 2), 33, 18)).toBeCloseTo(t.customers[2], 6);
  });

  it('draws one event per turn from turn 2, never the same neighbourhood twice in a row', () => {
    const city = generateCity(makeRng(11), 5, 8000);
    const ev = drawEvents(makeRng(12), city, 6);
    expect(ev.map((e) => e.turn)).toEqual([2, 3, 4, 5, 6]);
    for (let i = 1; i < ev.length; i++) expect(ev[i].spot).not.toBe(ev[i - 1].spot);
    const boomed = cityMap(city, city.spots.map((_, k) => (k === 0 ? 2.5 : 1)));
    expect(boomed.total).toBeGreaterThan(cityMap(city).total);
  });
});

describe('Turf turns', () => {
  it('scores a turn: customers, then the next turn starts with stores where they were', () => {
    const st = make({ moveFee: 100 });
    expect(st.phase).toBe('place');
    expect(st.map.total).toBeGreaterThan(2000); // 800 per player × 3
    for (const [i, p] of ['p0', 'p1', 'p2'].entries()) expect(E.applyAction(st, p, { type: 'place', x: 5 + 12 * i, y: 10 }, 1).ok).toBe(true);
    expect(E.tick(st, st.phaseEndsAt! - 1)).toBe(false);
    expect(E.tick(st, st.phaseEndsAt!)).toBe(true);
    expect(st.phase).toBe('reveal');
    const t1 = st.history[0];
    expect(sum(Object.values(t1.customers))).toBeCloseTo(st.map.total, -1);
    expect(t1.moveFee).toEqual({ p0: 0, p1: 0, p2: 0 });
    E.tick(st, st.phaseEndsAt!);
    expect(st.turn).toBe(2);
    expect(st.pos.p0).toEqual({ x: 5, y: 10 });
    // p0 moves, p1 re-places on the same spot (no fee), p2 stays
    E.applyAction(st, 'p0', { type: 'place', x: 6, y: 10 }, 0);
    E.applyAction(st, 'p1', { type: 'place', x: 17, y: 10 }, 0);
    E.tick(st, st.phaseEndsAt!);
    expect(st.history[1].moveFee).toEqual({ p0: 100, p1: 0, p2: 0 });
    expect(st.history[1].profit.p0).toBeCloseTo(st.history[1].customers.p0 - 100, 1);
  });

  it('keeps choices secret until the turn ends', () => {
    const st = make();
    E.applyAction(st, 'p0', { type: 'place', x: 1, y: 2 }, 0);
    const v1 = E.playerView(st, 'p1')!;
    expect(v1.myPos).toBeNull();
    expect(v1.last).toBeNull();
    expect(JSON.stringify(v1)).not.toContain('"x":1,"y":2');
    expect(v1.placedCount).toBe(1);
    expect(E.playerView(st, 'p0')!.myPos).toEqual({ x: 1, y: 2 });
    // the host sees it
    expect(E.hostView(st).current.find((c) => c.id === 'p0')!.pos).toEqual({ x: 1, y: 2 });
    E.tick(st, st.phaseEndsAt!);
    // after the turn everyone sees every store
    expect(E.playerView(st, 'p1')!.last![0]).toEqual({ x: 1, y: 2, size: 'kiosk' });
  });

  it('ends the turn early once everyone has locked in, and unlocks on a change', () => {
    const st = make({ turnSeconds: 60, firstTurnSeconds: 90 });
    expect(E.applyAction(st, 'p0', { type: 'lock' }, 0).error).toMatch(/place your store/i);
    for (const p of ['p0', 'p1', 'p2']) E.applyAction(st, p, { type: 'place', x: 1, y: 1 }, 0);
    E.applyAction(st, 'p0', { type: 'lock' }, 1000);
    E.applyAction(st, 'p1', { type: 'lock' }, 1000);
    E.applyAction(st, 'p1', { type: 'place', x: 2, y: 2 }, 1000);
    expect(st.locked.p1).toBe(false);
    E.applyAction(st, 'p1', { type: 'lock' }, 1000);
    expect(st.phaseEndsAt).toBe(90_000);
    E.applyAction(st, 'p2', { type: 'lock' }, 5000);
    expect(st.phaseEndsAt).toBe(5000);
    expect(E.tick(st, 5000)).toBe(true);
    expect(st.phase).toBe('reveal');
  });

  it('refuses moves at the wrong time and off the map', () => {
    const st = make({ sizes: false });
    expect(E.applyAction(st, 'p0', { type: 'place', x: 99, y: 0 }, 0).ok).toBe(false);
    expect(E.applyAction(st, 'p0', { type: 'place', x: 1.5, y: 0 }, 0).ok).toBe(false);
    expect(E.applyAction(st, 'p0', { type: 'size', size: 'flagship' }, 0).error).toMatch(/not part/);
    expect(E.applyAction(st, 'zz', { type: 'place', x: 1, y: 1 }, 0).ok).toBe(false);
    E.pause(st, 10);
    expect(E.applyAction(st, 'p0', { type: 'place', x: 1, y: 1 }, 20).error).toMatch(/paused/i);
    E.resume(st, 30);
    E.tick(st, st.phaseEndsAt!);
    expect(E.applyAction(st, 'p0', { type: 'place', x: 1, y: 1 }, 0).ok).toBe(false); // reveal
  });

  it('charges store sizes every turn and doubles the last turn', () => {
    const st = make({ sizes: true, storeCost: 450, flagshipCost: 1000, turns: 2, lastTurnDouble: true, moveFee: 0 });
    E.applyAction(st, 'p0', { type: 'place', x: 5, y: 5 }, 0);
    E.applyAction(st, 'p0', { type: 'size', size: 'flagship' }, 0);
    E.applyAction(st, 'p1', { type: 'place', x: 30, y: 15 }, 0);
    E.applyAction(st, 'p1', { type: 'size', size: 'store' }, 0);
    E.tick(st, st.phaseEndsAt!);
    const t1 = st.history[0];
    expect(t1.sizeCost).toEqual({ p0: 1000, p1: 450, p2: 0 });
    expect(t1.weight).toBe(1);
    expect(t1.profit.p0).toBeCloseTo(t1.customers.p0 - 1000, 1);
    E.tick(st, st.phaseEndsAt!);
    expect(E.playerView(st, 'p0')!.turnWeight).toBe(2);
    E.tick(st, st.phaseEndsAt!);
    const t2 = st.history[1];
    expect(t2.weight).toBe(2);
    // the customers count double; the store cost is paid once
    expect(t2.profit.p1).toBeCloseTo(2 * t2.customers.p1 - 450, 1);
    // p2 never placed: no store, no customers, no cost
    expect(t2.profit.p2).toBe(0);
    E.tick(st, st.phaseEndsAt!);
    expect(st.status).toBe('finished');
    const res = E.results(st);
    expect(res.p0.pnl).toBeCloseTo(t1.profit.p0 + t2.profit.p0, 1);
    expect(E.playerView(st, 'p0')!.final).toEqual({ rank: expect.any(Number), of: 3, total: res.p0.pnl });
    expect('leaderboard' in E.screenView(st)).toBe(false);
    expect(E.hostView(st).leaderboard).toHaveLength(3); // the host still sees everyone
  });

  it('applies and announces each turn’s city event', () => {
    const st = make({ events: true, turns: 3 });
    expect(st.events.map((e) => e.turn)).toEqual([2, 3]);
    expect(E.playerView(st, 'p0')!.event).toBeNull();
    const base = st.map.total;
    E.tick(st, st.phaseEndsAt!);
    E.tick(st, st.phaseEndsAt!);
    const e = st.events[0];
    const v = E.playerView(st, 'p0')!;
    expect(v.event!.spot).toBe(e.spot);
    expect(v.event!.text).toContain(st.city.spots[e.spot].name);
    expect(st.map.total).not.toBe(base);
    if (e.kind === 'boom') expect(st.map.total).toBeGreaterThan(base);
    else expect(st.map.total).toBeLessThan(base);
    E.tick(st, st.phaseEndsAt!);
    expect(st.history[1].event).toEqual(e);
    expect(E.playerView(st, 'p0')!.lastTurn!.event).toContain(st.city.spots[e.spot].name);
  });

  it('ending early keeps finished turns and drops the one in progress', () => {
    const st = make();
    E.applyAction(st, 'p0', { type: 'place', x: 5, y: 5 }, 0);
    E.tick(st, st.phaseEndsAt!);
    E.tick(st, st.phaseEndsAt!);
    E.applyAction(st, 'p0', { type: 'place', x: 9, y: 9 }, 0);
    E.finishNow(st);
    expect(st.status).toBe('finished');
    expect(st.history).toHaveLength(1);
    expect(E.results(st).p0.pnl).toBeCloseTo(st.history[0].profit.p0, 2);
  });

  it('host advance and timers; the state is plain JSON', () => {
    const st = make();
    expect(E.hostCommand(st, 'setSeconds', { phase: 'turn', seconds: 45 }, 0).ok).toBe(true);
    expect(st.settings.turnSeconds).toBe(45);
    expect(E.hostCommand(st, 'setSeconds', { phase: 'nope', seconds: 45 }, 0).ok).toBe(false);
    expect(E.hostCommand(st, 'advance', null, 100).ok).toBe(true);
    expect(st.phase).toBe('reveal');
    E.hostCommand(st, 'advance', null, 200);
    expect(st.turn).toBe(2);
    expect(st.phaseEndsAt).toBe(200 + 45_000);
    const copy = JSON.parse(JSON.stringify(st));
    expect(copy).toEqual(st);
  });

  it('puts everyone on one map', () => {
    const l = turfModule.makeLineup(['a', 'b', 'c'], turfModule.normalizeSettings({}), {}, makeRng(1));
    expect(l.groups).toEqual([['a', 'b', 'c']]);
    for (const p of turfModule.meta.presets) expect(() => turfModule.normalizeSettings(p.settings)).not.toThrow();
  });
});
