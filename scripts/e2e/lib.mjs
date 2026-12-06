// Shared harness for real-browser checks. Each scenario (scripts/e2e/<name>.mjs) exports
// `async function run(ctx)`; scripts/e2e/run.mjs gives each scenario a fresh server and browser.
//
// The harness starts the BUILT server (npm run build first) with an empty data directory, exactly
// like Render's free tier, and every player is a separate browser profile (like separate laptops).

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// Playwright isn't a project dependency (it's large); use a globally installed copy.
export function loadPlaywright() {
  try {
    return createRequire(import.meta.url)('playwright');
  } catch {
    console.error('Browser checks need Playwright: npm i -g playwright && npx playwright install chromium');
    process.exit(1);
  }
}

export function loadChromium() {
  try {
    return createRequire(import.meta.url)('playwright').chromium;
  } catch {
    console.error('Browser checks need Playwright: npm i -g playwright && npx playwright install chromium');
    process.exit(1);
  }
}

export const NAMES = ['Alex K', 'Priya S', 'Jordan L', 'Mei T', 'Sam R', 'Diego M', 'Hannah W', 'Omar F', 'Lena B', 'Chris P', 'Tara N', 'Ben Y', 'Ivy Q', 'Raj D', 'Zoe H', 'Max E', 'Nia O', 'Leo G', 'Ana V', 'Kai J'];

function freePort() {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/** Errors that are expected while a server is deliberately down. */
const RECONNECT_NOISE = /ERR_CONNECTION_REFUSED|WebSocket connection|Failed to load resource|socket\.io/i;

export async function createContext({ name, url, players = 12, out = 'e2e-shots', scale = 1, key = 'e2e-key' }) {
  const chromium = loadChromium();
  const outDir = path.join(out, name);
  mkdirSync(outDir, { recursive: true });
  const port = url ? null : await freePort();
  let server = null;
  let expectingOutage = false;

  async function startServerProc() {
    const proc = spawn('node', ['dist/server.mjs'], {
      env: { ...process.env, PORT: String(port), HOST_KEY: key, DATA_DIR: mkdtempSync(path.join(tmpdir(), 'cib-e2e-')), NODE_ENV: 'production' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((resolve, reject) => {
      proc.stdout.on('data', (d) => d.toString().includes('listening') && resolve());
      proc.on('exit', (c) => reject(new Error('server exited ' + c)));
    });
    return proc;
  }
  if (!url) server = await startServerProc();
  const base = url ?? `http://localhost:${port}`;

  const browser = await chromium.launch();
  const errors = [];
  const contexts = [];
  const promptAnswers = [];

  const ctx = {
    name,
    base,
    key,
    players,
    managed: !url,
    errors,
    browser,
    step: (m) => console.log(`[e2e:${name}] ${m}`),
    shot: (page, file, fullPage = true) => page.screenshot({ path: path.join(outDir, `${file}.png`), fullPage }),
    async newPage(viewport, label) {
      const bctx = await browser.newContext({ viewport, deviceScaleFactor: Number(scale) });
      contexts.push(bctx);
      const page = await bctx.newPage();
      page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() !== 'error') return;
        if (expectingOutage && RECONNECT_NOISE.test(m.text())) return;
        errors.push(`${label} console: ${m.text()}`);
      });
      page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept(promptAnswers.shift() ?? '') : d.accept()));
      return page;
    },
    /** The next window.prompt() on any page gets this answer (confirms are always accepted). */
    answerNextPrompt(text) {
      promptAnswers.push(text);
    },
    /** A page in an emulated phone/tablet (Playwright device name, e.g. 'iPhone 13', 'Pixel 7'). */
    async newDevicePage(device, label) {
      const { devices } = loadPlaywright();
      const bctx = await browser.newContext({ ...devices[device] });
      contexts.push(bctx);
      const page = await bctx.newPage();
      page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
      page.on('console', (m) => m.type() === 'error' && !(expectingOutage && RECONNECT_NOISE.test(m.text())) && errors.push(`${label} console: ${m.text()}`));
      page.on('dialog', (d) => d.accept());
      return page;
    },
    /** Fill the join form on `page`. Returns the error text shown, or null if it got in. */
    async join(page, name, pin) {
      // read the error box in one step inside the page: it disappears as soon as a join succeeds
      const errText = () => page.evaluate(() => (document.querySelector('.join .error')?.textContent ?? '').trim()).catch(() => '');
      const before = await errText();
      await page.getByPlaceholder('e.g. Alex K').fill(name);
      await page.getByPlaceholder('••••').fill(pin);
      await page.getByRole('button', { name: 'Join' }).click();
      const inOk = page.getByText("You're in").or(page.getByText('You’re in')).or(page.getByRole('button', { name: 'Switch' })).first();
      const t0 = Date.now();
      while (Date.now() - t0 < 10_000) {
        if (await inOk.isVisible().catch(() => false)) return null;
        const now = await errText();
        // a new error, or the same error again once the request has clearly come back
        if (now && (now !== before || Date.now() - t0 > 1500)) return now;
        await page.waitForTimeout(100);
      }
      throw new Error(`join of ${name} neither succeeded nor failed`);
    },
    async openScreen() {
      const page = await ctx.newPage({ width: 1920, height: 1080 }, 'screen');
      await page.goto(`${base}/screen`);
      return page;
    },
    async openHost() {
      const page = await ctx.newPage({ width: 1500, height: 950 }, 'host');
      await page.goto(`${base}/host?key=${key}`);
      await page.getByText('Players', { exact: false }).first().waitFor();
      return page;
    },
    /** Join `n` players through the real join form, in parallel. Returns pages in order. */
    async joinPlayers(n = players, viewport = { width: 1366, height: 820 }) {
      const pages = [];
      await Promise.all(
        Array.from({ length: n }, async (_, i) => {
          const page = await ctx.newPage(viewport, `player${i}`);
          await page.goto(base);
          await page.getByPlaceholder('e.g. Alex K').fill(NAMES[i % NAMES.length] + (i >= NAMES.length ? ` ${i}` : ''));
          await page.getByPlaceholder('••••').fill(String(1000 + i));
          await page.getByRole('button', { name: 'Join' }).click();
          await page.getByText("You're in").or(page.getByText('You’re in')).first().waitFor();
          pages[i] = page;
        }),
      );
      return pages;
    },
    /** After Start round: the round opens on its rules; press Begin play to start the clock. */
    async begin(host) {
      const btn = host.getByRole('button', { name: 'Begin play' });
      await btn.waitFor({ timeout: 10_000 });
      await btn.click();
      await btn.waitFor({ state: 'detached', timeout: 10_000 });
    },
    /** Elements that stick out past the right edge of the screen (sideways scrolling on phones). */
    async overflow(page) {
      return page.evaluate(() => {
        const vw = window.innerWidth;
        const out = [];
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (!r.width || r.right <= vw + 1) continue;
          // skip anything inside a horizontally scrollable box: that's intended
          let p = el.parentElement;
          let clipped = false;
          while (p && p !== document.body) {
            const cs = getComputedStyle(p);
            if (['auto', 'scroll', 'hidden', 'clip'].includes(cs.overflowX) && p.getBoundingClientRect().right <= vw + 1) {
              clipped = true;
              break;
            }
            p = p.parentElement;
          }
          const parentWide = el.parentElement && el.parentElement.getBoundingClientRect().right > vw + 1;
          if (!clipped && !parentWide) out.push(`${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : ''} right=${Math.round(r.right)} (screen ${vw})`);
        }
        const sw = document.documentElement.scrollWidth;
        if (sw > vw + 1 && out.length === 0) out.push(`page is ${sw}px wide on a ${vw}px screen`);
        return out.slice(0, 10);
      });
    },
    /** Kill the server and start an EMPTY one on the same address (what a Render restart does). */
    async crashAndRestartEmpty() {
      if (!server) throw new Error('crash test needs a managed server');
      expectingOutage = true;
      server.removeAllListeners('exit');
      server.kill('SIGKILL');
      await new Promise((r) => server.once('exit', r));
      server = await startServerProc();
    },
    /** From now until endOutage(), connection errors in page consoles are expected (a simulated Wi-Fi drop). */
    beginOutage() {
      expectingOutage = true;
    },
    endOutage() {
      expectingOutage = false;
    },
    async close() {
      for (const c of contexts) await c.close().catch(() => {});
      await browser.close();
      server?.kill();
    },
  };
  return ctx;
}
