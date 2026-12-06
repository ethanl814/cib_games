// Balance check for Turf: npx tsx sim/turf.ts [players] [maps]
// Plays simple strategies against each other and reports how customers spread, how often the best
// reply moves, and whether bigger stores pay.

import { type PlacedStore, type StoreSize, customersAt, territories } from '../shared/turf.js';
import { makeRng, rand } from '../server/rng.js';
import { cityMap, drawEvents, generateCity } from '../server/games/turf/map.js';
import { type TurfStrategy, chooseStore } from '../server/games/turf/strategy.js';

const N = Number(process.argv[2] ?? 12);
const MAPS = Number(process.argv[3] ?? 30);
const costs: Record<StoreSize, number> = { kiosk: 0, store: 450, flagship: 1000 };

const mix: TurfStrategy[] = Array.from({ length: N }, (_, i) => (['best', 'best', 'spot', 'contrarian', 'best', 'random'] as TurfStrategy[])[i % 6]);
const byStrat: Record<string, number[]> = {};
let moved = 0;
let moves = 0;
let tMs = 0;
let calls = 0;
const sizeGain: Record<StoreSize, number[]> = { kiosk: [], store: [], flagship: [] };

for (let m = 0; m < MAPS; m++) {
  const rng = makeRng(1000 + m);
  const city = generateCity(rng, 5, 800 * N);
  const events = drawEvents(rng, city, 4);
  const rnd = () => rand(rng);
  let map = cityMap(city);
  let stores: (PlacedStore | null)[] = Array.from({ length: N }, () => null);
  for (let turn = 1; turn <= 4; turn++) {
    const e = events.find((x) => x.turn === turn);
    map = cityMap(city, e ? city.spots.map((_, k) => (k === e.spot ? e.factor : 1)) : undefined);
    const prev = stores;
    stores = mix.map((strat, i) => {
      const others = prev.filter((s, j) => j !== i && s) as PlacedStore[];
      const t0 = performance.now();
      const c = chooseStore(strat, { map, others, current: prev[i], moveFee: 100, sizes: false, costs, rnd });
      tMs += performance.now() - t0;
      calls++;
      if (prev[i]) {
        moves++;
        if (prev[i]!.x !== c.x || prev[i]!.y !== c.y) moved++;
      }
      return { x: c.x, y: c.y, size: 'kiosk' as StoreSize };
    });
    const { customers } = territories(map, stores);
    mix.forEach((s, i) => (byStrat[s] ??= []).push(customers[i]));
  }
  // size economics: against everyone as kiosks at their final spots, what does upsizing one store add?
  for (let i = 0; i < N; i++) {
    const others = stores.filter((_, j) => j !== i) as PlacedStore[];
    const me = stores[i]!;
    for (const size of ['kiosk', 'store', 'flagship'] as StoreSize[]) sizeGain[size].push(customersAt(map, others, me.x, me.y, size) - costs[size]);
  }
}

const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
console.log(`${N} players, ${MAPS} maps × 4 turns with events, ${800 * N} customers (fair share 800 before events)`);
for (const [s, v] of Object.entries(byStrat)) console.log(`  ${s.padEnd(11)} avg customers/turn ${Math.round(avg(v))}  (min ${Math.round(Math.min(...v))}, max ${Math.round(Math.max(...v))})`);
console.log(`  stores that moved between turns: ${Math.round((100 * moved) / Math.max(1, moves))}%`);
console.log(`  choice time ${(tMs / calls).toFixed(1)} ms`);
for (const size of ['kiosk', 'store', 'flagship'] as StoreSize[]) console.log(`  one player upsizes to ${size.padEnd(8)}: profit/turn ${Math.round(avg(sizeGain[size]))} (others stay kiosks)`);

// everyone flagship = nobody gains territory, everyone pays
{
  const rng = makeRng(7);
  const map = cityMap(generateCity(rng, 5, 800 * N));
  const rnd = () => rand(rng);
  const spots = Array.from({ length: N }, () => ({ x: Math.floor(rnd() * map.w), y: Math.floor(rnd() * map.h) }));
  const k = territories(map, spots.map((p) => ({ ...p, size: 'kiosk' as StoreSize }))).customers;
  const f = territories(map, spots.map((p) => ({ ...p, size: 'flagship' as StoreSize }))).customers;
  console.log(`  all kiosks vs all flagships, same spots: customers identical? ${k.every((v, i) => Math.abs(v - f[i]) < 1e-6)}`);
}
