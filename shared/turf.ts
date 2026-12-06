// Turf geometry, shared by the server (scoring) and the browser (territories, previews), so both
// always agree on who gets which customers.
//
// The city is a grid of cells. Each cell holds some customers. Every customer goes to the store
// with the smallest distance ÷ reach (reach 1 for a kiosk, bigger for bigger stores); customers
// exactly level between stores are split evenly.

export type StoreSize = 'kiosk' | 'store' | 'flagship';
export const STORE_SIZES: StoreSize[] = ['kiosk', 'store', 'flagship'];

/** How far each size pulls customers from, relative to a kiosk. */
export const SIZE_REACH: Record<StoreSize, number> = { kiosk: 1, store: 1.2, flagship: 1.4 };
export const SIZE_LABEL: Record<StoreSize, string> = { kiosk: 'Kiosk', store: 'Store', flagship: 'Flagship' };

export interface TurfSpot {
  name: string;
  x: number;
  y: number;
  /** Customers in this neighbourhood (roughly: its own crowd, not counting the thin spread everywhere). */
  customers: number;
}

export interface TurfMap {
  w: number;
  h: number;
  /** Customers per cell, row by row (index = y * w + x). */
  demand: number[];
  spots: TurfSpot[];
  total: number;
}

export interface PlacedStore {
  x: number;
  y: number;
  size: StoreSize;
}

const EPS = 1e-9;

export interface Territories {
  /** For each cell, the index of the store that gets it (the first one if several tie), or -1. */
  owner: Int32Array;
  /** 1 where two or more stores tie for a cell. */
  tie: Uint8Array;
  /** Customers won by each store (ties split evenly). */
  customers: number[];
}

/** Who gets which customers, for stores given by index (null = no store). */
export function territories(map: TurfMap, stores: (PlacedStore | null)[]): Territories {
  const n = map.w * map.h;
  const owner = new Int32Array(n).fill(-1);
  const tie = new Uint8Array(n);
  const customers = new Array<number>(stores.length).fill(0);
  const live: { k: number; x: number; y: number; r2: number }[] = [];
  stores.forEach((s, k) => {
    if (s) live.push({ k, x: s.x, y: s.y, r2: SIZE_REACH[s.size] * SIZE_REACH[s.size] });
  });
  if (live.length === 0) return { owner, tie, customers };
  const winners: number[] = [];
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      let best = Infinity;
      winners.length = 0;
      for (const s of live) {
        const dx = x - s.x;
        const dy = y - s.y;
        const e = (dx * dx + dy * dy) / s.r2;
        if (e < best - EPS) {
          best = e;
          winners.length = 0;
          winners.push(s.k);
        } else if (e <= best + EPS) {
          winners.push(s.k);
        }
      }
      const cell = y * map.w + x;
      owner[cell] = winners[0];
      if (winners.length > 1) tie[cell] = 1;
      const d = map.demand[cell] / winners.length;
      for (const k of winners) customers[k] += d;
    }
  }
  return { owner, tie, customers };
}

/** Customers a store at (x, y) of this size would get against `others` (who stay where they are). */
export function customersAt(map: TurfMap, others: PlacedStore[], x: number, y: number, size: StoreSize = 'kiosk'): number {
  const t = territories(map, [...others, { x, y, size }]);
  return t.customers[others.length];
}

export function inBounds(map: { w: number; h: number }, x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < map.w && y < map.h;
}
