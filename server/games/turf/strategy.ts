// Simple Turf players, used by practice bots, the test bots and sim/turf.ts. They only use what a
// player can see: the map and where every store stood last turn.

import { type PlacedStore, STORE_SIZES, type StoreSize, type TurfMap, customersAt } from '../../../shared/turf.js';

export const TURF_STRATEGIES = ['best', 'spot', 'contrarian', 'random'] as const;
export type TurfStrategy = (typeof TURF_STRATEGIES)[number];

export interface TurfChoiceInput {
  map: TurfMap;
  /** Other players' stores at the end of last turn (empty on the first turn). */
  others: PlacedStore[];
  /** Your own store last turn / right now, if any. */
  current: { x: number; y: number } | null;
  moveFee: number;
  sizes: boolean;
  costs: Record<StoreSize, number>;
  rnd: () => number;
}

const clampTo = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A random cell near a neighbourhood picked with probability ∝ its customers. */
function nearSpot(map: TurfMap, rnd: () => number, spread = 2) {
  const total = map.spots.reduce((a, s) => a + s.customers, 0);
  let u = rnd() * total;
  let spot = map.spots[0];
  for (const s of map.spots) {
    u -= s.customers;
    if (u <= 0) {
      spot = s;
      break;
    }
  }
  return {
    x: clampTo(spot.x + Math.round((rnd() * 2 - 1) * spread), 0, map.w - 1),
    y: clampTo(spot.y + Math.round((rnd() * 2 - 1) * spread), 0, map.h - 1),
  };
}

/**
 * Good spots (and sizes) against everyone else staying where they were, from a coarse search, best
 * first. Everyone who plays the single best reply ends up crowding the same spot, so bots pick among
 * the top few.
 */
export function bestResponses(inp: TurfChoiceInput, keep = 3): { x: number; y: number; size: StoreSize; value: number }[] {
  const { map, others, current } = inp;
  const cands: { x: number; y: number }[] = [];
  for (let y = 1; y < map.h; y += 2) for (let x = 1; x < map.w; x += 2) cands.push({ x, y });
  for (const s of map.spots) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) cands.push({ x: clampTo(s.x + dx, 0, map.w - 1), y: clampTo(s.y + dy, 0, map.h - 1) });
  // right next to each rival is often the best place to steal from
  for (const o of others) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) cands.push({ x: clampTo(o.x + dx, 0, map.w - 1), y: clampTo(o.y + dy, 0, map.h - 1) });
  if (current) cands.push(current);
  const sizes: StoreSize[] = inp.sizes ? STORE_SIZES : ['kiosk'];
  const seen = new Set<string>();
  const scored: { x: number; y: number; size: StoreSize; value: number }[] = [];
  for (const c of cands) {
    const key = `${c.x},${c.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const moved = current && (current.x !== c.x || current.y !== c.y);
    let best: { x: number; y: number; size: StoreSize; value: number } | null = null;
    for (const size of sizes) {
      const v = customersAt(map, others, c.x, c.y, size) - inp.costs[size] - (moved ? inp.moveFee : 0);
      if (!best || v > best.value + 1e-9) best = { x: c.x, y: c.y, size, value: v };
    }
    scored.push(best!);
  }
  scored.sort((a, b) => b.value - a.value);
  return scored.slice(0, keep);
}

export function chooseStore(strategy: TurfStrategy, inp: TurfChoiceInput): { x: number; y: number; size: StoreSize } {
  const { map, others, current, rnd } = inp;
  const firstTurn = others.length === 0;
  switch (strategy) {
    case 'best': {
      if (firstTurn) return { ...nearSpot(map, rnd), size: 'kiosk' };
      const top = bestResponses(inp);
      const b = top[Math.floor(rnd() * top.length)];
      return { x: b.x, y: b.y, size: b.size };
    }
    case 'spot': {
      if (current && rnd() < 0.7) return { ...current, size: 'kiosk' };
      return { ...nearSpot(map, rnd), size: inp.sizes && rnd() < 0.3 ? 'store' : 'kiosk' };
    }
    case 'contrarian': {
      // the neighbourhood with the fewest stores per customer last turn
      if (firstTurn) return { ...nearSpot(map, rnd, 3), size: 'kiosk' };
      const scored = map.spots.map((s) => {
        const near = others.filter((o) => Math.hypot(o.x - s.x, o.y - s.y) <= 4).length;
        return { s, v: s.customers / (1 + near) };
      });
      scored.sort((a, b) => b.v - a.v);
      const t = scored[0].s;
      if (current && Math.hypot(current.x - t.x, current.y - t.y) <= 3) return { ...current, size: 'kiosk' };
      return { x: clampTo(t.x + Math.round(rnd() * 2 - 1), 0, map.w - 1), y: clampTo(t.y + Math.round(rnd() * 2 - 1), 0, map.h - 1), size: 'kiosk' };
    }
    default:
      return { x: Math.floor(rnd() * map.w), y: Math.floor(rnd() * map.h), size: 'kiosk' };
  }
}
