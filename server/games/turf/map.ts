// Turf city maps: a few named neighbourhoods (hot spots) of different sizes, plus a thin spread of
// customers everywhere. Seeded, so a round's map can always be rebuilt from its seed.
//
// Each neighbourhood is kept as its own layer so a turn's event (a concert, a closure) can scale
// one neighbourhood up or down for that turn only.

import type { TurfMap, TurfSpot } from '../../../shared/turf.js';
import { type RngState, rand, shuffle } from '../../rng.js';

export const MAP_W = 40;
export const MAP_H = 24;

const NAMES = ['Downtown', 'Campus', 'Harbor', 'Old Town', 'Tech Park', 'Riverside', 'Stadium', 'Market', 'Airport', 'Hillside'];

/** Relative sizes of the 1st, 2nd, ... biggest neighbourhood (before a little randomness). */
const SIZE_STEPS = [1, 0.72, 0.52, 0.38, 0.28, 0.21];

/** Share of customers spread thinly over the whole city rather than living in a neighbourhood. */
const BACKGROUND = 0.12;

export interface CityBase {
  w: number;
  h: number;
  /** Customers per cell everywhere (the thin spread). */
  background: number;
  /** One layer per neighbourhood: its customers per cell (index = y * w + x). */
  layers: number[][];
  spots: TurfSpot[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function generateCity(rng: RngState, spots: number, total: number, w = MAP_W, h = MAP_H): CityBase {
  const k = Math.max(1, Math.min(SIZE_STEPS.length, Math.round(spots)));
  const raw = SIZE_STEPS.slice(0, k).map((s) => s * (0.88 + 0.24 * rand(rng)));
  const sum = raw.reduce((a, b) => a + b, 0);
  const shares = raw.map((r) => r / sum).sort((a, b) => b - a);
  const top = shares[0];

  // Places far enough apart to be distinct neighbourhoods, away from the edges.
  const margin = 3;
  let minSep = Math.min(w, h) * 0.4;
  const pts: { x: number; y: number }[] = [];
  for (let attempt = 0; pts.length < k; attempt++) {
    if (attempt > 0 && attempt % 400 === 0) minSep *= 0.9; // crowded map: relax a little
    const x = margin + Math.floor(rand(rng) * (w - 2 * margin));
    const y = margin + Math.floor(rand(rng) * (h - 2 * margin));
    if (pts.every((p) => Math.hypot(p.x - x, p.y - y) >= minSep)) pts.push({ x, y });
  }

  const names = shuffle(rng, NAMES).slice(0, k);
  const layers: number[][] = [];
  const spotList: TurfSpot[] = [];
  shares.forEach((share, i) => {
    const amount = total * (1 - BACKGROUND) * share;
    // bigger neighbourhoods are a bit more spread out
    const sigma = 1.7 + 2.4 * Math.sqrt(share / top);
    const g = new Array<number>(w * h);
    let gs = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = Math.exp(-((x - pts[i].x) ** 2 + (y - pts[i].y) ** 2) / (2 * sigma * sigma));
        g[y * w + x] = v;
        gs += v;
      }
    }
    layers.push(g.map((v) => r2((amount * v) / gs)));
    spotList.push({ name: names[i], x: pts[i].x, y: pts[i].y, customers: amount });
  });
  return { w, h, background: r2((total * BACKGROUND) / (w * h)), layers, spots: spotList };
}

/** The map for one turn: every neighbourhood scaled by its factor (1 = normal). */
export function cityMap(base: CityBase, factors?: number[]): TurfMap {
  const n = base.w * base.h;
  const demand = new Array<number>(n).fill(base.background);
  base.layers.forEach((layer, k) => {
    const f = factors?.[k] ?? 1;
    if (f === 0) return;
    for (let c = 0; c < n; c++) demand[c] += layer[c] * f;
  });
  const rounded = demand.map(r2);
  return {
    w: base.w,
    h: base.h,
    demand: rounded,
    spots: base.spots.map((s, k) => ({ ...s, customers: Math.round((s.customers * (factors?.[k] ?? 1)) / 50) * 50 })),
    total: Math.round(rounded.reduce((a, b) => a + b, 0)),
  };
}

/** One-turn shocks to the city, announced before players move. */
export interface CityEvent {
  turn: number;
  spot: number;
  kind: 'boom' | 'slump';
  factor: number;
}

export const BOOM = 2.5;
export const SLUMP = 0.3;

/** One event per turn from turn 2 on; never the same neighbourhood twice in a row. */
export function drawEvents(rng: RngState, base: CityBase, turns: number): CityEvent[] {
  const out: CityEvent[] = [];
  let lastSpot = -1;
  for (let t = 2; t <= turns; t++) {
    let spot = Math.floor(rand(rng) * base.spots.length);
    if (spot === lastSpot && base.spots.length > 1) spot = (spot + 1 + Math.floor(rand(rng) * (base.spots.length - 1))) % base.spots.length;
    lastSpot = spot;
    const boom = rand(rng) < 0.6;
    out.push({ turn: t, spot, kind: boom ? 'boom' : 'slump', factor: boom ? BOOM : SLUMP });
  }
  return out;
}

export function eventText(base: { spots: { name: string }[] }, e: CityEvent): string {
  const name = base.spots[e.spot]?.name ?? 'A neighbourhood';
  return e.kind === 'boom' ? `Big event in ${name}: ${e.factor}× the usual customers there this turn.` : `${name} is mostly closed: only ${Math.round(e.factor * 100)}% of its usual customers this turn.`;
}
