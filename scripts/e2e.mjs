// Browser end-to-end check: builds must exist (npm run build). Starts the real server, opens a host
// dashboard, a projector screen and N player browsers (separate profiles, like separate laptops),
// joins through the UI, plays a Spread Cartel round, reloads a player mid-round, ends the round, and
// saves screenshots. Fails on any page error.
//
//   node scripts/e2e.mjs [--players 12] [--out e2e-shots] [--url http://...]   (--url skips starting a server)

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// Playwright isn't a project dependency (it's large); use a globally installed copy.
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('This check needs Playwright: npm i -g playwright && npx playwright install chromium');
  process.exit(1);
}

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const N = Number(args.players ?? 12);
const OUT = args.out ?? 'e2e-shots';
const KEY = args.key ?? 'e2e-key';
mkdirSync(OUT, { recursive: true });

let server;
let base = args.url;
const port = 4100 + Math.floor(Math.random() * 800);
async function startServerProc() {
  // a fresh, empty data directory each time: like Render's free tier after a restart
  const proc = spawn('node', ['dist/server.mjs'], {
    env: { ...process.env, PORT: String(port), HOST_KEY: KEY, DATA_DIR: mkdtempSync(path.join(tmpdir(), 'cib-e2e-')), NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => d.toString().includes('listening') && resolve());
    proc.on('exit', (c) => reject(new Error('server exited ' + c)));
  });
  return proc;
}
const managed = !base;
if (managed) {
  base = `http://localhost:${port}`;
  server = await startServerProc();
}

const errors = [];
const browser = await chromium.launch();
const step = (m) => console.log(`[e2e] ${m}`);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: name.startsWith('player') || name.startsWith('host') });

async function newPage(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: Number(args.scale ?? 1) });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label} console: ${m.text()}`));
  page.on('dialog', (d) => d.accept());
  return page;
}

try {
  const screen = await newPage({ width: 1920, height: 1080 }, 'screen');
  await screen.goto(`${base}/screen`);
  await screen.getByText('Open this on your laptop').waitFor();

  step(`${N} players join through the UI`);
  const names = ['Alex K', 'Priya S', 'Jordan L', 'Mei T', 'Sam R', 'Diego M', 'Hannah W', 'Omar F', 'Lena B', 'Chris P', 'Tara N', 'Ben Y', 'Ivy Q', 'Raj D', 'Zoe H', 'Max E'];
  const players = [];
  await Promise.all(
    Array.from({ length: N }, async (_, i) => {
      const page = await newPage({ width: 1366, height: 820 }, `player${i}`);
      await page.goto(base);
      await page.getByPlaceholder('e.g. Alex K').fill(names[i % names.length] + (i >= names.length ? ` ${i}` : ''));
      await page.getByPlaceholder('••••').fill(String(1000 + i));
      await page.getByRole('button', { name: 'Join' }).click();
      await page.getByText('You’re in').or(page.getByText("You're in")).first().waitFor();
      players[i] = page;
    }),
  );
  await shot(screen, 'screen-1-lobby');
  await shot(players[0], 'player-1-lobby');

  step('host logs in and sets up the tutorial round');
  const host = await newPage({ width: 1500, height: 950 }, 'host');
  await host.goto(`${base}/host?key=${KEY}`);
  await host.getByText(`${N} online / ${N}`).waitFor();
  if (host.url().includes('key=')) throw new Error('host key was left in the URL');
  await host.getByRole('button', { name: 'Tutorial (practice)' }).click();
  await host.getByRole('button', { name: /Start round/ }).waitFor();
  await shot(host, 'host-1-draft');
  await host.getByRole('button', { name: /Start round/ }).click();

  step('players quote, chat, and see results');
  await Promise.all(players.map((p) => p.getByRole('heading', { name: 'Your quote' }).waitFor()));
  await Promise.all(players.map((p, i) => p.locator('.width-buttons button').nth(i % 3 === 0 ? 2 : 3).click()));
  await players[0].getByPlaceholder('Message your group').fill('Everyone hold 4? Undercutters get punished.');
  await players[0].getByRole('button', { name: 'Send' }).click();
  for (let k = 0; k < 3; k++) {
    await host.getByRole('button', { name: /Next period now/ }).click();
    await host.waitForTimeout(300);
  }
  await players[1].keyboard.press('2'); // keyboard shortcut
  await host.getByRole('button', { name: /Next period now/ }).click();
  await players[0].locator('table').getByText('4', { exact: true }).first().waitFor();
  await host.waitForTimeout(500);
  await shot(players[0], 'player-2-in-round');
  await shot(screen, 'screen-2-in-round');
  await shot(host, 'host-2-live');

  step('a player reloads mid-round and lands back in the game');
  await players[2].reload();
  await players[2].getByRole('heading', { name: 'Your quote' }).waitFor({ timeout: 10_000 });

  step('host ends the round; everyone sees the reveal');
  await host.getByRole('button', { name: /End round/ }).click();
  await players[0].getByText('The reveal').waitFor();
  await screen.getByText('Round results').waitFor();
  await host.waitForTimeout(400);
  await shot(players[0], 'player-3-reveal');
  await shot(screen, 'screen-3-reveal');

  step('a scored Standard round, then standings on the projector');
  await host.getByRole('button', { name: 'Round 1: Standard' }).click();
  await host.getByRole('button', { name: /Start round/ }).click();
  await Promise.all(players.map((p) => p.getByRole('heading', { name: 'Your quote' }).waitFor()));
  await Promise.all(players.map((p, i) => p.locator('.width-buttons button').nth(1 + (i % 4)).click()));
  for (let k = 0; k < 2; k++) {
    await host.getByRole('button', { name: /Next period now/ }).click();
    await host.waitForTimeout(250);
  }
  await shot(players[3], 'player-4-standard');
  await host.getByRole('button', { name: /End round/ }).click();
  await host.getByRole('button', { name: 'Standings' }).click();
  await screen.getByText('Standings').first().waitFor();
  await screen.waitForTimeout(300);
  await shot(screen, 'screen-4-standings');
  await host.getByText('Rounds played').waitFor();
  await shot(host, 'host-3-after');

  if (managed) {
    step('crash: the server dies and comes back EMPTY (as on Render free tier); host restores from the browser backup');
    await host.waitForTimeout(11_000); // let the 10 s browser backup capture the latest round
    server.removeAllListeners('exit');
    server.kill('SIGKILL');
    await new Promise((r) => server.once('exit', r));
    server = await startServerProc();
    await host.getByRole('button', { name: 'Restore backup' }).waitFor({ timeout: 20_000 });
    await shot(host, 'host-4-restore-banner');
    await host.getByRole('button', { name: 'Restore backup' }).click();
    await host.getByText(`${N} online / ${N}`).waitFor({ timeout: 15_000 });
    // players reconnect by themselves with their saved tokens, no clicks
    await Promise.all(players.map((p) => p.getByRole('button', { name: 'switch' }).waitFor({ timeout: 15_000 })));
    await screen.getByText('Standings').first().waitFor({ timeout: 10_000 });
    const rows = await host.locator('text=Round 1: Standard').count();
    if (rows < 1) throw new Error('restored rounds missing');
    step('restore OK: all players back, standings intact');
  }

  // socket reconnect noise while the server was down is expected; anything else is a failure
  const real = errors.filter((e) => !/ERR_CONNECTION_REFUSED|WebSocket connection|Failed to load resource|socket\.io/i.test(e));
  errors.length = 0;
  errors.push(...real);
  if (errors.length) throw new Error('page errors:\n' + errors.join('\n'));
  step(`PASS: screenshots in ${OUT}/`);
} catch (e) {
  console.error('[e2e] FAIL', e);
  if (errors.length) console.error(errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server?.kill();
}
