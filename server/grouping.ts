import type { PlayerId } from '../shared/types.js';
import { type RngState, shuffle } from './rng.js';

/** How many times each pair of players has already shared a group, keyed "a|b" with a < b. */
export type PairCounts = Record<string, number>;

export function pairKey(a: PlayerId, b: PlayerId): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function recordPairs(counts: PairCounts, groups: PlayerId[][]): void {
  for (const g of groups) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const k = pairKey(g[i], g[j]);
        counts[k] = (counts[k] ?? 0) + 1;
      }
    }
  }
}

/** Sizes of `k` groups for `n` players, as even as possible (differ by at most one). */
export function groupSizes(n: number, targetSize: number): number[] {
  if (n <= 0) return [];
  const target = Math.max(2, Math.round(targetSize));
  let k = Math.max(1, Math.round(n / target));
  // never make groups of one if it can be avoided
  while (k > 1 && Math.floor(n / k) < 2) k--;
  const base = Math.floor(n / k);
  const extra = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}

function cost(groups: PlayerId[][], counts: PairCounts): number {
  let c = 0;
  for (const g of groups) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const n = counts[pairKey(g[i], g[j])] ?? 0;
        c += n * n; // squared: two repeats of one pair is worse than one repeat each of two pairs
      }
    }
  }
  return c;
}

/**
 * Split players into groups of roughly `targetSize`, keeping pairs who have already played
 * together apart where possible. Random restarts plus a greedy swap pass: plenty for <= 60 players.
 */
export function makeGroups(players: PlayerId[], targetSize: number, counts: PairCounts, rng: RngState, tries = 300): PlayerId[][] {
  return makeGroupsBySizes(players, groupSizes(players.length, targetSize), counts, rng, tries);
}

/** Sizes for tables that seat at most `seats` players each: as few tables as possible, filled evenly. */
export function tableSizes(n: number, seats: number): number[] {
  if (n <= 0) return [];
  const k = Math.ceil(n / Math.max(1, seats));
  const base = Math.floor(n / k);
  const extra = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}

/** Like makeGroups, but with explicit group sizes (must sum to players.length). */
export function makeGroupsBySizes(players: PlayerId[], sizes: number[], counts: PairCounts, rng: RngState, tries = 300): PlayerId[][] {
  if (sizes.length === 0 || players.length === 0) return [];
  if (sizes.reduce((a, b) => a + b, 0) !== players.length) throw new Error('group sizes must add up to the number of players');
  let best: PlayerId[][] = [];
  let bestCost = Infinity;
  for (let t = 0; t < tries; t++) {
    const order = shuffle(rng, players);
    const groups: PlayerId[][] = [];
    let idx = 0;
    for (const s of sizes) {
      groups.push(order.slice(idx, idx + s));
      idx += s;
    }
    let c = cost(groups, counts);
    // greedy improvement: swap pairs of players across groups while it helps
    let improved = c > 0;
    while (improved) {
      improved = false;
      for (let a = 0; a < groups.length && c > 0; a++) {
        for (let b = a + 1; b < groups.length; b++) {
          for (let i = 0; i < groups[a].length; i++) {
            for (let j = 0; j < groups[b].length; j++) {
              const x = groups[a][i];
              groups[a][i] = groups[b][j];
              groups[b][j] = x;
              const nc = cost(groups, counts);
              if (nc < c) {
                c = nc;
                improved = true;
              } else {
                groups[b][j] = groups[a][i];
                groups[a][i] = x;
              }
            }
          }
        }
      }
    }
    if (c < bestCost) {
      bestCost = c;
      best = groups.map((g) => g.slice());
      if (c === 0) break;
    }
  }
  return best;
}

export function groupLabels(n: number): string[] {
  return Array.from({ length: n }, (_, i) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : ''));
}
