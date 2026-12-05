import express from 'express';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { writeFile, rename } from 'node:fs/promises';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Server as IOServer, type Socket } from 'socket.io';
import type { Ack } from '../shared/types.js';
import { Hub, type HubSnapshot } from './hub.js';

export interface StartOptions {
  port: number;
  hostKey: string;
  dataDir: string | null;
  clientDir?: string | null;
  tickMs?: number;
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
  if (clientDir && existsSync(path.join(clientDir, 'index.html'))) {
    app.use('/assets', express.static(path.join(clientDir, 'assets'), { immutable: true, maxAge: '30d' }));
    app.use(express.static(clientDir, { index: false, maxAge: 0 }));
    const sendIndex = (_req: express.Request, res: express.Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDir, 'index.html'));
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
  const lastSent = new Map<string, string>();
  const sockets = new Map<string, Socket>();
  let lastBroadcastRev = -1;
  let flushQueued = false;

  function flush(force = false): void {
    flushQueued = false;
    if (!force && hub.rev === lastBroadcastRev) return;
    lastBroadcastRev = hub.rev;
    const standings = hub.standings();
    for (const [sid, sock] of sockets) {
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
    if (flushQueued) return;
    flushQueued = true;
    setImmediate(() => flush());
  }
  function sendTo(sid: string): void {
    const sock = sockets.get(sid);
    const view = hub.viewFor(sid);
    if (!sock || !view) return;
    const { serverNow, ...rest } = view;
    lastSent.set(sid, JSON.stringify(rest));
    sock.emit('view', view);
  }

  /**
   * Run a request, push any changed views, then acknowledge. Socket.IO keeps messages in order,
   * so by the time a client sees the ack it already has the view that reflects its request.
   */
  function handler<T>(fn: (req: T) => Ack<unknown>, after?: () => void) {
    return (req: T, ack?: AckFn) => {
      let res: Ack<unknown>;
      try {
        res = fn(req);
      } catch (e) {
        res = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
      try {
        after?.();
        flush();
      } catch (e) {
        log(`[cib] view push failed: ${(e as Error).message}`);
      }
      if (typeof ack === 'function') ack(res);
    };
  }

  io.on('connection', (sock) => {
    hub.connect(sock.id);
    sockets.set(sock.id, sock);
    sock.on('hello', handler((req: any) => hub.hello(sock.id, req), () => sendTo(sock.id)));
    sock.on('join', handler((req: any) => hub.join(sock.id, req), () => sendTo(sock.id)));
    sock.on('logout', handler(() => hub.logout(sock.id), () => sendTo(sock.id)));
    sock.on('action', handler((req: any) => hub.playerAction(sock.id, req)));
    sock.on('host', handler((req: any) => hub.hostCommand(sock.id, String(req?.cmd), req?.args)));
    sock.on('disconnect', () => {
      hub.disconnect(sock.id);
      sockets.delete(sock.id);
      lastSent.delete(sock.id);
      queueFlush();
    });
  });

  // ---- game clock, periodic resend, autosave
  const tickTimer = setInterval(() => {
    hub.tick();
    if (hub.rev !== lastBroadcastRev) queueFlush();
  }, opts.tickMs ?? 100);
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
