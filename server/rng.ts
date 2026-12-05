// Seeded PRNG whose whole state is a plain object, so game state can be saved to JSON
// and restored exactly (mulberry32).

export interface RngState {
  s: number;
}

export function makeRng(seed: number): RngState {
  return { s: seed >>> 0 };
}

/** Uniform in [0, 1). Advances the state. */
export function rand(r: RngState): number {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randInt(r: RngState, lo: number, hi: number): number {
  return lo + Math.floor(rand(r) * (hi - lo + 1));
}

export function shuffle<T>(r: RngState, arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand(r) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Inverse CDF of Poisson(mean) at u. Using one shared u across groups couples their draws. */
export function poissonInv(u: number, mean: number): number {
  if (mean <= 0) return 0;
  let k = 0;
  let p = Math.exp(-mean);
  let cdf = p;
  while (u > cdf && k < 10000) {
    k++;
    p *= mean / k;
    cdf += p;
  }
  return k;
}

export function newSeed(): number {
  return Math.floor(Math.random() * 4294967296) >>> 0;
}
