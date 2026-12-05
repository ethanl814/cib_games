// Shared helpers for integration tests: a real server on a random port plus socket clients.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startServer, type RunningServer } from '../server/app.js';
import { Bot, HostClient, ScreenClient } from '../scripts/botlib.js';

export const TEST_KEY = 'test-key';

export interface TestEnv {
  server: RunningServer;
  dataDir: string;
  host: HostClient;
  /** Stop the server (saving state) and start a new one on the same data directory. */
  restart(): Promise<void>;
  close(): Promise<void>;
}

export async function startTestEnv(opts: { tickMs?: number; broadcastMs?: number } = {}): Promise<TestEnv> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'cib-test-'));
  const boot = (port = 0) => startServer({ port, hostKey: TEST_KEY, dataDir, clientDir: null, tickMs: opts.tickMs ?? 20, broadcastMs: opts.broadcastMs, log: () => {} });
  const env: TestEnv = {
    server: await boot(),
    dataDir,
    host: null as unknown as HostClient,
    /** Same port, like a real host restarting: clients' automatic reconnection finds it again. */
    async restart() {
      env.host.disconnect();
      const port = env.server.port;
      await env.server.close();
      env.server = await boot(port);
      env.host = new HostClient(env.server.url, TEST_KEY);
      const r = await env.host.connect();
      if (!r.ok) throw new Error('host reconnect failed');
    },
    async close() {
      env.host?.disconnect();
      await env.server.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
  env.host = new HostClient(env.server.url, TEST_KEY);
  const r = await env.host.connect();
  if (!r.ok) throw new Error('host connect failed');
  return env;
}

/** Join `n` bots in parallel. Names default to "Player 1".."Player n" with PINs 1000+i. */
export async function joinBots(url: string, n: number, opts: { strategy?: string; prefix?: string; reactMs?: number } = {}): Promise<Bot[]> {
  const bots = Array.from(
    { length: n },
    (_, i) => new Bot({ url, name: `${opts.prefix ?? 'Player'} ${i + 1}`, pin: String(1000 + i), strategy: opts.strategy ?? 'mix', index: i, reactMs: opts.reactMs ?? 0 }),
  );
  await Promise.all(bots.map((b) => b.connect()));
  return bots;
}

export async function screenClient(url: string): Promise<ScreenClient> {
  const s = new ScreenClient(url);
  await s.connect();
  return s;
}
