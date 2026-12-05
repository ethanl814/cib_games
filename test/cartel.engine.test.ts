import { describe, expect, it } from 'vitest';
import * as E from '../server/games/cartel/engine.js';

const names = { a: 'Ann', b: 'Bob', c: 'Cat', d: 'Dan', e: 'Eve', f: 'Fay', g: 'Gus', h: 'Hal' };

function make(over: Partial<E.CartelSettings> = {}, groups = [['a', 'b', 'c', 'd']], seed = 42) {
  const settings = E.normalizeSettings({ minPeriods: 10, maxPeriods: 10, demandShocks: false, newsProb: 0, ...over });
  const labels = groups.map((_, i) => String.fromCharCode(65 + i));
  return E.createState(settings, { groups, labels }, names, seed, 0);
}

function setAll(s: E.CartelState, w: Record<string, number>) {
  for (const [pid, width] of Object.entries(w)) expect(E.applyAction(s, pid, { type: 'quote', width }, 0).ok).toBe(true);
}

describe('spread cartel engine', () => {
  it('sends all customer flow to the tightest quote', () => {
    const s = make();
    setAll(s, { a: 4, b: 4, c: 3, d: 4 });
    E.resolvePeriod(s, 1000);
    const h = s.groups[0].history[0];
    expect(h.wMin).toBe(3);
    expect(h.fills.c.normal).toBe(h.normalOrders);
    for (const m of ['a', 'b', 'd']) expect(h.fills[m].normal).toBe(0);
    expect(h.pnl.c).toBe(3 * h.normalOrders * s.settings.tickValue);
  });

  it('splits flow among tied quotes and conserves orders', () => {
    const s = make({ ordersPerMM: 20 });
    setAll(s, { a: 2, b: 2, c: 5, d: 5 });
    E.resolvePeriod(s, 1000);
    const h = s.groups[0].history[0];
    expect(h.fills.a.normal + h.fills.b.normal).toBe(h.normalOrders);
    expect(h.fills.a.normal).toBeGreaterThan(0);
    expect(h.fills.b.normal).toBeGreaterThan(0);
    expect(h.fills.c.normal + h.fills.d.normal).toBe(0);
  });

  it('gives every group the same market draws (common random numbers)', () => {
    const s = make({}, [
      ['a', 'b', 'c', 'd'],
      ['e', 'f', 'g', 'h'],
    ]);
    setAll(s, { a: 4, b: 4, c: 4, d: 4, e: 4, f: 4, g: 4, h: 4 });
    for (let i = 0; i < 10; i++) E.resolvePeriod(s, 1000 * (i + 1));
    const g0 = s.groups[0].history.map((h) => h.normalOrders);
    const g1 = s.groups[1].history.map((h) => h.normalOrders);
    expect(g0).toEqual(g1);
  });

  it('charges informed (toxic) fills (width - jump) ticks, and wide quotes avoid them', () => {
    const s = make({ newsProb: 1, toxicPerMM: 3, jumpTicks: 6 });
    setAll(s, { a: 2, b: 7, c: 7, d: 7 });
    E.resolvePeriod(s, 1000);
    const h = s.groups[0].history[0];
    expect(h.news).toBe(true);
    expect(h.toxicOrders).toBeGreaterThan(0);
    expect(h.fills.a.toxic).toBe(h.toxicOrders);
    expect(h.pnl.a).toBe((2 * h.fills.a.normal + (2 - 6) * h.fills.a.toxic) * s.settings.tickValue);

    const t = make({ newsProb: 1, toxicPerMM: 3, jumpTicks: 6 });
    setAll(t, { a: 6, b: 6, c: 6, d: 6 });
    E.resolvePeriod(t, 1000);
    expect(t.groups[0].history[0].toxicOrders).toBe(0);
  });

  it('demand falls as the best quote widens (elasticity)', () => {
    let tight = 0;
    let wide = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const s = make({}, [['a', 'b']], seed);
      setAll(s, { a: 1, b: 1 });
      E.resolvePeriod(s, 1);
      tight += s.groups[0].history[0].normalOrders;
      const t = make({}, [['a', 'b']], seed);
      setAll(t, { a: 5, b: 5 });
      E.resolvePeriod(t, 1);
      wide += t.groups[0].history[0].normalOrders;
    }
    // expected ratio exp(-0.25 * 4) = 0.37
    expect(wide / tight).toBeGreaterThan(0.3);
    expect(wide / tight).toBeLessThan(0.45);
  });

  it('pays the reporter and fines the rest when there is evidence', () => {
    const s = make({ leniency: true, evidenceWindow: 3, evidenceThreshold: 2.5, fineMultiple: 2, rewardShare: 0.5, ordersPerMM: 10 });
    setAll(s, { a: 4, b: 4, c: 4, d: 4 });
    for (let i = 0; i < 3; i++) E.resolvePeriod(s, 1000 * (i + 1));
    const g = s.groups[0];
    const tallyB = g.tally.b;
    const pnlBefore = { ...g.pnl };
    expect(tallyB).toBeGreaterThan(0);
    const res = E.applyAction(s, 'a', { type: 'report' }, 5000);
    expect(res.ok).toBe(true);
    expect(g.pnl.b).toBe(pnlBefore.b - Math.round(2 * tallyB));
    const totalFines = ['b', 'c', 'd'].reduce((acc, m) => acc + (pnlBefore[m] - g.pnl[m]), 0);
    expect(g.pnl.a).toBe(pnlBefore.a + Math.round(0.5 * totalFines));
    expect(Object.values(g.tally).every((v) => v === 0)).toBe(true);
    expect(s.events.at(-1)?.kind).toBe('report-success');
    // evidence restarts: an immediate second report by someone else is rejected
    expect(E.evidence(s, g)).toBeNull();
    // and the reporter is on cooldown
    expect(E.applyAction(s, 'a', { type: 'report' }, 5001).ok).toBe(false);
  });

  it('rejects a report without evidence and charges the penalty', () => {
    const s = make({ leniency: true, falseReportPenalty: 100 });
    setAll(s, { a: 1, b: 1, c: 1, d: 1 });
    for (let i = 0; i < 4; i++) E.resolvePeriod(s, 1000 * (i + 1));
    const before = s.groups[0].pnl.b;
    E.applyAction(s, 'b', { type: 'report' }, 6000);
    expect(s.groups[0].pnl.b).toBe(before - 100);
    expect(s.events.at(-1)?.kind).toBe('report-rejected');
    expect(s.events.at(-1)?.scope).toBe(0);
  });

  it('audits convict a colluding group', () => {
    const s = make({ auditProb: 1, evidenceWindow: 2, evidenceThreshold: 2.5, fineMultiple: 1, ordersPerMM: 10 });
    setAll(s, { a: 4, b: 4, c: 4, d: 4 });
    E.resolvePeriod(s, 1000); // one period: not enough evidence yet
    expect(s.groups[0].history[0].audit?.convicted).toBe(false);
    E.resolvePeriod(s, 2000);
    expect(s.groups[0].history[1].audit?.convicted).toBe(true);
    expect(s.groups[0].convictions).toBe(1);
    expect(s.groups[0].fines.a + s.groups[0].fines.b + s.groups[0].fines.c + s.groups[0].fines.d).toBeGreaterThan(0);
  });

  it('runs on a clock, pauses, resumes and finishes at the hidden length', () => {
    const s = make({ minPeriods: 3, maxPeriods: 3, periodSeconds: 10 });
    const first = s.periodEndsAt!;
    expect(first).toBe(10_000 + E.FIRST_PERIOD_BONUS_MS);
    expect(E.tick(s, first - 1)).toBe(false);
    expect(E.tick(s, first)).toBe(true);
    expect(s.period).toBe(2);
    E.pause(s, first + 4000);
    expect(s.pausedRemainingMs).toBe(6000);
    expect(E.tick(s, first + 60_000)).toBe(false);
    E.resume(s, 100_000);
    expect(s.periodEndsAt).toBe(106_000);
    E.tick(s, 106_000);
    E.tick(s, 116_000);
    expect(s.status).toBe('finished');
    expect(s.groups[0].history).toHaveLength(3);
    const r = E.results(s);
    expect(Object.keys(r).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(E.applyAction(s, 'a', { type: 'quote', width: 2 }, 0).ok).toBe(false);
  });

  it('continues identically after a JSON save/restore', () => {
    const s = make({ demandShocks: true, newsProb: 0.3, minPeriods: 12, maxPeriods: 12 });
    setAll(s, { a: 3, b: 4, c: 4, d: 5 });
    for (let i = 0; i < 4; i++) E.resolvePeriod(s, i);
    const copy = JSON.parse(JSON.stringify(s)) as E.CartelState;
    for (let i = 4; i < 12; i++) {
      E.resolvePeriod(s, i);
      E.resolvePeriod(copy, i);
    }
    expect(copy.groups[0].pnl).toEqual(s.groups[0].pnl);
    expect(copy.groups[0].history).toEqual(s.groups[0].history);
  });

  it('never leaks rivals’ quotes or other groups to a player unless the setting allows it', () => {
    const s = make({}, [
      ['a', 'b'],
      ['c', 'd'],
    ]);
    setAll(s, { a: 3, b: 7, c: 2, d: 2 });
    E.resolvePeriod(s, 1);
    const v = E.playerView(s, 'a')!;
    const json = JSON.stringify(v);
    expect(v.rivalQuotes).toBeNull();
    expect(v.history[0].rivals).toBeNull();
    expect(json).not.toContain('"c"');
    expect(json).not.toContain('Cat');
    expect(v.reveal).toBeNull();
    expect(JSON.stringify(E.screenView(s))).not.toContain('"widths"');
  });

  it('has the incentives we designed: collusion beats competition, undercutting tempts', () => {
    // Expected per-MM ticks per period with 4 MMs, defaults (6 orders/MM, elasticity 0.25)
    const s = E.DEFAULT_SETTINGS;
    const flow = (w: number) => s.ordersPerMM * 4 * Math.exp(-s.elasticity * (w - 1));
    const collude = (4 * flow(4)) / 4;
    const compete = (1 * flow(1)) / 4;
    const undercut = 3 * flow(3);
    expect(collude / compete).toBeGreaterThan(1.8);
    expect(undercut / collude).toBeGreaterThan(3.5);
    // 4 ticks maximises joint profit on the 1..8 grid
    const joint = [1, 2, 3, 4, 5, 6, 7, 8].map((w) => w * flow(w));
    expect(joint.indexOf(Math.max(...joint)) + 1).toBe(4);
  });
});
