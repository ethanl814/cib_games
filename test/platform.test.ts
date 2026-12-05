import { describe, expect, it } from 'vitest';
import { groupSizes, makeGroups, makeGroupsBySizes, pairKey, recordPairs, tableSizes, type PairCounts } from '../server/grouping.js';
import { makeRng } from '../server/rng.js';
import { computeStandings, rankPoints, type ScoredRound } from '../server/standings.js';

describe('grouping', () => {
  it('makes even group sizes and avoids singletons', () => {
    expect(groupSizes(10, 4)).toEqual([4, 3, 3]);
    expect(groupSizes(15, 4)).toEqual([4, 4, 4, 3]);
    expect(groupSizes(12, 4)).toEqual([4, 4, 4]);
    expect(groupSizes(5, 4)).toEqual([5]);
    expect(groupSizes(3, 4)).toEqual([3]);
    expect(groupSizes(1, 4)).toEqual([1]);
    expect(groupSizes(13, 3)).toEqual([4, 3, 3, 3]);
  });

  it('seats players at as few tables as possible, evenly', () => {
    expect(tableSizes(10, 5)).toEqual([5, 5]);
    expect(tableSizes(12, 5)).toEqual([4, 4, 4]);
    expect(tableSizes(13, 5)).toEqual([5, 4, 4]);
    expect(tableSizes(15, 5)).toEqual([5, 5, 5]);
    expect(tableSizes(3, 5)).toEqual([3]);
    const players = Array.from({ length: 13 }, (_, i) => `p${i}`);
    const g = makeGroupsBySizes(players, tableSizes(13, 5), {}, makeRng(3));
    expect(g.map((x) => x.length)).toEqual([5, 4, 4]);
    expect(g.flat().sort()).toEqual(players.slice().sort());
    expect(() => makeGroupsBySizes(players, [5, 5], {}, makeRng(3))).toThrow();
  });

  it('keeps everyone and avoids repeat pairings across rounds', () => {
    const players = Array.from({ length: 16 }, (_, i) => `p${i}`);
    const counts: PairCounts = {};
    const rng = makeRng(7);
    const r1 = makeGroups(players, 4, counts, rng);
    expect(r1.flat().sort()).toEqual(players.slice().sort());
    recordPairs(counts, r1);
    const r2 = makeGroups(players, 4, counts, rng);
    expect(r2.flat().sort()).toEqual(players.slice().sort());
    let repeats = 0;
    for (const g of r2) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) repeats += counts[pairKey(g[i], g[j])] ?? 0;
    expect(repeats).toBe(0);
  });
});

describe('standings', () => {
  it('gives 100..0 rank points with averaged ties', () => {
    expect(rankPoints({ a: 30, b: 20, c: 10 })).toEqual({ a: { rank: 1, points: 100 }, b: { rank: 2, points: 50 }, c: { rank: 3, points: 0 } });
    const t = rankPoints({ a: 5, b: 5, c: 1 });
    expect(t.a.points).toBe(75);
    expect(t.b.points).toBe(75);
    expect(t.c.points).toBe(0);
    expect(rankPoints({ a: -3 }).a.points).toBe(100);
  });

  it('sums scored rounds per game, ignores practice, and weights games', () => {
    const players = [
      { id: 'a', name: 'Ann' },
      { id: 'b', name: 'Bob' },
      { id: 'c', name: 'Cat' },
    ];
    const games = [
      { id: 'g1', name: 'G1' },
      { id: 'g2', name: 'G2' },
    ];
    const rounds: ScoredRound[] = [
      { gameId: 'g1', practice: true, status: 'finished', results: { a: { pnl: 0, score: 1000 }, b: { pnl: 0, score: 0 }, c: { pnl: 0, score: 0 } } },
      { gameId: 'g1', practice: false, status: 'finished', results: { a: { pnl: 10, score: 10 }, b: { pnl: 30, score: 30 }, c: { pnl: 20, score: 20 } } },
      { gameId: 'g1', practice: false, status: 'aborted', results: null },
      { gameId: 'g2', practice: false, status: 'finished', results: { a: { pnl: 5, score: 5 }, b: { pnl: 1, score: 1 } } },
    ];
    const st = computeStandings(rounds, players, games, { g2: 2 });
    const row = (id: string) => st.rows.find((r) => r.playerId === id)!;
    expect(row('b').perGame.g1?.rankPoints).toBe(100);
    expect(row('a').perGame.g1?.rankPoints).toBe(0);
    expect(row('a').perGame.g2?.rankPoints).toBe(100);
    expect(row('c').perGame.g2).toBeNull();
    expect(row('a').total).toBe(200); // 0 + 2 x 100
    expect(row('b').total).toBe(100); // 100 + 2 x 0
    expect(st.rows[0].playerId).toBe('a');
  });
});
