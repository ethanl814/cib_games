// Run real-browser scenarios, each against a fresh built server and browser.
//
//   npm run build && npm run e2e                     # every scenario
//   npm run e2e -- turf --players 15 --scale 2       # one scenario, 15 players, retina screenshots
//   npm run e2e -- turf --url https://x.onrender.com     # against a deployed server (no crash test)
//
// Screenshots go to e2e-shots/<scenario>/ (or --out DIR). Exit code 1 if any scenario fails or any
// page logs an error.

import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createContext } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flags = {};
const names = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[++i];
  else names.push(argv[i]);
}
const all = readdirSync(here)
  .filter((f) => f.endsWith('.mjs') && !['lib.mjs', 'run.mjs'].includes(f))
  .map((f) => f.replace(/\.mjs$/, ''))
  .sort();
const scenarios = names.length ? names : all;

let failed = 0;
for (const name of scenarios) {
  if (!all.includes(name)) {
    console.error(`no scenario "${name}" (have: ${all.join(', ')})`);
    failed++;
    continue;
  }
  const ctx = await createContext({ name, url: flags.url, players: Number(flags.players ?? 12), out: flags.out ?? 'e2e-shots', scale: Number(flags.scale ?? 1), key: flags.key ?? 'e2e-key' });
  const t0 = Date.now();
  try {
    const mod = await import(pathToFileURL(path.join(here, `${name}.mjs`)).href);
    await mod.run(ctx);
    if (ctx.errors.length) throw new Error('page errors:\n' + ctx.errors.join('\n'));
    console.log(`[e2e:${name}] PASS in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  } catch (e) {
    failed++;
    console.error(`[e2e:${name}] FAIL`, e);
  } finally {
    await ctx.close();
  }
}
process.exit(failed ? 1 : 0);
