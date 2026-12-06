import express from 'express';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { writeFile, rename } from 'node:fs/promises';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Server as IOServer, type Socket } from 'socket.io';
import type { Ack } from '../shared/types.js';
import { BotManager } from './bots.js';
import { Hub, type HubSnapshot } from './hub.js';

export interface StartOptions {
  port: number;
  hostKey: string;
  dataDir: string | null;
  clientDir?: string | null;
  tickMs?: number;
  /** Minimum gap between room-wide view pushes. Bounds CPU on tiny hosts no matter how fast people click. */
  broadcastMs?: number;
  log?: (msg: string) => void;
}

export interface RunningServer {
  hub: Hub;
  url: string;
  port: number;
  http: HttpServer;
  io: IOServer;
  saveNow: () => void;
  close: () => Promise<void>;
}

type AckFn = (res: Ack<unknown>) => void;

export async function startServer(opts: StartOptions): Promise<RunningServer> {
  const log = opts.log ?? ((m: string) => console.log(m));
  const hub = new Hub({ hostKey: opts.hostKey });
  const statePath = opts.dataDir ? path.join(opts.dataDir, 'state.json') : null;

  // ---- restore the last saved state, if any
  if (statePath && existsSync(statePath)) {
    try {
      const snap = JSON.parse(readFileSync(statePath, 'utf8')) as HubSnapshot;
      hub.restore(snap, 'The server restarted and reloaded its last save.');
      log(`[cib] restored state from ${statePath} (${snap.players.length} players, ${snap.rounds.length} rounds)`);
    } catch (e) {
      log(`[cib] could not read ${statePath}: ${(e as Error).message}`);
    }
  }
  if (opts.dataDir) mkdirSync(opts.dataDir, { recursive: true });

  // ---- HTTP
  const app = express();
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, uptime: Math.round(process.uptime()), players: hub.activePlayers().length });
  });
  const clientDir = opts.clientDir;
  // The page is stamped with a build id (a hash of the built index.html, which names the hashed
  // assets). Every connection is told the server's id; a tab from an older deploy reloads itself.
  let buildId = 'dev';
  if (clientDir && existsSync(path.join(clientDir, 'index.html'))) {
    const rawIndex = readFileSync(path.join(clientDir, 'index.html'), 'utf8');
    buildId = createHash('sha1').update(rawIndex).digest('hex').slice(0, 12);
    const stampedIndex = rawIndex.replace('</head>', `  <meta name="cib-build" content="${buildId}" />\n  </head>`);
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '30d' }));
    app.use(express.static(clientDir, { index: false, maxAge: 0 }));
    const sendIndex = (_req: express.Request, res: express.Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(stampedIndex);
    };
    app.get(['/', '/host', '/screen', '/play'], sendIndex);
  } else {
    app.get('/', (_req, res) => {
      res.type('text').send('cib_games server is running. The web client is not built here: run `npm run dev` and open the Vite URL, or `npm run build`.');
    });
  }

  const http = createHttpServer(app);
  const io = new IOServer(http, {
    pingInterval: 10_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 5e6,
    cors: { origin: true },
  });

  // ---- pushing views
  // The socket that acted gets its own view immediately (before its ack). Everyone else is updated by
  // a throttled broadcast at most every `broadcastMs`, so CPU stays bounded on a 0.1-CPU free host
  // even when 15 people are trading as fast as they can click.
  const lastSent = new Map<string, string>();
  const sockets = new Map<string, Socket>();
  const broadcastMs = opts.broadcastMs ?? 100;
  let lastBroadcastRev = -1;
  let lastFlushAt = 0;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  function flush(force = false): void {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    lastFlushAt = Date.now();
    if (!force && hub.rev === lastBroadcastRev) return;
    lastBroadcastRev = hub.rev;
    let standings: ReturnType<typeof hub.standings> | undefined; // computed once, only if a host is connected
    for (const [sid, sock] of sockets) {
      if (!standings && hub.isHost(sid)) standings = hub.standings();
      const view = hub.viewFor(sid, standings);
      if (!view) continue;
      const { serverNow, ...rest } = view;
      const key = JSON.stringify(rest);
      if (!force && lastSent.get(sid) === key) continue;
      lastSent.set(sid, key);
      sock.emit('view', { ...rest, serverNow });
    }
  }
  function queueFlush(): void {
    if (flushTimer) return;
    const wait = Math.max(0, lastFlushAt + broadcastMs - Date.now());
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flush();
    }, wait);
  }
  function sendTo(sid: string, force = false): void {
    const sock = sockets.get(sid);
    const view = hub.viewFor(sid);
    if (!sock || !view) return;
    const { serverNow, ...rest } = view;
    const key = JSON.stringify(rest);
    if (!force && lastSent.get(sid) === key) return;
    lastSent.set(sid, key);
    sock.emit('view', view);
  }

  /**
   * Run a request, send the caller its updated view, then acknowledge. Socket.IO keeps messages in
   * order, so by the time a client sees the ack it already has the view that reflects its request.
   * Everyone else catches up on the next throttled broadcast.
   */
  function handler<T>(sock: Socket, fn: (req: T) => Ack<unknown>, forceView = false) {
    return (req: T, ack?: AckFn) => {
      let res: Ack<unknown>;
      try {
        res = fn(req);
      } catch (e) {
        res = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
      try {
        sendTo(sock.id, forceView);
        if (hub.rev !== lastBroadcastRev) queueFlush();
      } catch (e) {
        log(`[cib] view push failed: ${(e as Error).message}`);
      }
      if (typeof ack === 'function') ack(res);
    };
  }

  let listenPort = opts.port;
  const bots = new BotManager(hub, () => `http://127.0.0.1:${listenPort}`);

  io.on('connection', (sock) => {
    sock.emit('build', buildId);
    hub.connect(sock.id);
    sockets.set(sock.id, sock);
    // clock sync: browsers measure round trips against this to agree on countdowns
    sock.on('time', (_req: unknown, ack?: (t: number) => void) => {
      if (typeof ack === 'function') ack(Date.now());
    });
    sock.on('hello', handler(sock, (req: any) => hub.hello(sock.id, req), true));
    sock.on('join', handler(sock, (req: any) => hub.join(sock.id, req), true));
    sock.on('logout', handler(sock, () => hub.logout(sock.id), true));
    sock.on('action', handler(sock, (req: any) => hub.playerAction(sock.id, req)));
    sock.on('chat', handler(sock, (req: any) => hub.chat(sock.id, req)));
    sock.on('ready', handler(sock, () => hub.ready(sock.id)));
    // practice bots: async (they connect back to this server), host only
    sock.on('bots', async (req: any, ack?: AckFn) => {
      let res: Ack<unknown>;
      if (!hub.isHost(sock.id)) res = { ok: false, error: 'Host only.' };
      else if (req?.cmd === 'add') res = await bots.add(Number(req?.n ?? 5));
      else if (req?.cmd === 'remove') res = bots.remove();
      else res = { ok: false, error: 'Unknown bots command.' };
      sendTo(sock.id);
      if (hub.rev !== lastBroadcastRev) queueFlush();
      if (typeof ack === 'function') ack(res);
    });
    sock.on('host', handler(sock, (req: any) => hub.hostCommand(sock.id, String(req?.cmd), req?.args)));
    sock.on('disconnect', () => {
      hub.disconnect(sock.id);
      sockets.delete(sock.id);
      lastSent.delete(sock.id);
      queueFlush();
    });
  });

  // ---- game clock, periodic resend, autosave
  // A phase ending on the clock is pushed to every screen at once (not throttled), so everyone
  // sees the new phase together; these happen a few times a minute at most.
  const tickTimer = setInterval(() => {
    if (hub.tick()) flush();
    else if (hub.rev !== lastBroadcastRev) queueFlush();
  }, opts.tickMs ?? 50);
  const resendTimer = setInterval(() => flush(true), 10_000);

  let lastSavedRev = -1;
  let saving = false;
  async function saveAsync(): Promise<void> {
    if (!statePath || saving || hub.rev === lastSavedRev) return;
    saving = true;
    const rev = hub.rev;
    try {
      const tmp = statePath + '.tmp';
      await writeFile(tmp, JSON.stringify(hub.snapshot()));
      await rename(tmp, statePath);
      lastSavedRev = rev;
    } catch (e) {
      log(`[cib] save failed: ${(e as Error).message}`);
    } finally {
      saving = false;
    }
  }
  function saveNow(): void {
    if (!statePath) return;
    const tmp = statePath + '.tmp';
    writeFileSync(tmp, JSON.stringify(hub.snapshot()));
    renameSync(tmp, statePath);
    lastSavedRev = hub.rev;
  }
  const saveTimer = setInterval(() => void saveAsync(), 1000);

  await new Promise<void>((resolve) => http.listen(opts.port, resolve));
  const port = (http.address() as AddressInfo).port;
  listenPort = port;
  const url = `http://localhost:${port}`;

  return {
    hub,
    url,
    port,
    http,
    io,
    saveNow,
    close: async () => {
      clearInterval(tickTimer);
      clearInterval(resendTimer);
      clearInterval(saveTimer);
      if (flushTimer) clearTimeout(flushTimer);
      bots.close();
      try {
        saveNow();
      } catch {
        /* ignore */
      }
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
