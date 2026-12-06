// Headless players that connect exactly like the browser client does. Used by the integration
// tests and by `npm run bots` to fill a real (local or hosted) server for rehearsals.
//
// Game-specific play lives in scripts/bots/<game>.ts, registered in scripts/bots/index.ts.

import { io, type Socket } from 'socket.io-client';
import type { Ack, PlayerPayload } from '../shared/types.js';
import { GAME_BOTS } from './bots/index.js';

export interface BotOptions {
  url: string;
  name: string;
  pin?: string;
  /**
   * Strategy name. Each game bot uses it if it recognises it, otherwise picks one of its own
   * strategies from `index` (so 'mix' gives a spread of behaviours in every game).
   */
  strategy?: string;
  /** Position of this bot in its batch; used to spread strategies. */
  index?: number;
  /** Max milliseconds to wait before acting (simulates thinking). 0 = act at once. */
  reactMs?: number;
  /**
   * Player ids of all bots in this batch (shared and kept up to date by whoever runs them). When set,
   * bots treat everyone else as a human and leave team decisions to them (e.g. a Peg committee).
   */
  peers?: Set<string>;
}

export class Bot {
  socket: Socket | null = null;
  token: string | null = null;
  playerId: string | null = null;
  view: PlayerPayload | null = null;
  viewsReceived = 0;
  /** Scratch space for game bots (keyed however they like). Reset when a new round starts. */
  memory: Record<string, any> = {};
  private memoryRound = '';
  actionsSent = 0;
  actionErrors: string[] = [];

  constructor(public opts: BotOptions) {}

  get name() {
    return this.opts.name;
  }

  async connect(): Promise<void> {
    // same reconnect pacing as the browser client (client/src/net.ts)
    const socket = io(this.opts.url, { transports: ['websocket'], reconnection: true, reconnectionDelay: 500, reconnectionDelayMax: 3000, forceNew: true });
    this.socket = socket;
    // a view from before a disconnect is stale: drop it so "back online" means a fresh view arrived
    socket.on('disconnect', () => {
      this.view = null;
    });
    socket.on('view', (v: PlayerPayload) => {
      this.view = v;
      this.viewsReceived++;
      this.onView(v);
    });
    socket.on('connect', () => {
      // like the browser: re-identify on every (re)connect
      socket.emit('hello', { role: 'player', token: this.token ?? undefined });
    });
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    if (!this.token) {
      const res = await this.emit<{ token: string; playerId: string }>('join', { name: this.opts.name, pin: this.opts.pin ?? '1234' });
      if (!res.ok) throw new Error(`${this.opts.name}: join failed: ${res.error}`);
      this.token = res.data!.token;
      this.playerId = res.data!.playerId;
    }
  }

  emit<T = unknown>(event: string, payload?: unknown): Promise<Ack<T>> {
    return new Promise((resolve) => {
      if (!this.socket) return resolve({ ok: false, error: 'not connected' });
      this.socket.timeout(5000).emit(event, payload, (err: unknown, res: Ack<T>) => {
        resolve(err ? { ok: false, error: 'timeout' } : res);
      });
    });
  }

  /** Send a game action for the current round. Records errors for tests to inspect. */
  async action(action: unknown): Promise<Ack> {
    this.actionsSent++;
    const res = await this.emit('action', { roundId: this.view?.round?.id, action });
    if (!res.ok && res.error) this.actionErrors.push(res.error);
    return res;
  }

  /** Run `fn` after a random think time (0..reactMs). */
  later(fn: () => void) {
    if (this.opts.reactMs) setTimeout(fn, Math.random() * this.opts.reactMs);
    else fn();
  }

  disconnect() {
    this.socket?.disconnect();
    this.socket = null;
    this.view = null;
  }

  private onView(v: PlayerPayload) {
    const g = v?.game as { type?: string } | null;
    if (!v?.inRound || !g?.type || !v.round) return;
    if (v.round.id !== this.memoryRound) {
      this.memoryRound = v.round.id;
      this.memory = {};
    }
    if (v.round.status === 'briefing') {
      // read the rules, then say so (once); nothing to play yet
      if (!v.ready && !this.memory.readySent) {
        this.memory.readySent = true;
        this.later(() => void this.emit('ready'));
      }
      return;
    }
    // 'idle' bots join and read the rules but never play (tests use them as silent players)
    if (this.opts.strategy === 'idle') return;
    const handler = GAME_BOTS[g.type];
    if (!handler) return;
    try {
      handler.onView(this, v, g);
    } catch (e) {
      this.actionErrors.push(`bot crashed: ${(e as Error).message}`);
    }
  }

  /** True if `pid` is known to be a human playing alongside this bot. */
  isHuman(pid: string): boolean {
    return !!this.opts.peers && !this.opts.peers.has(pid);
  }

  /** The strategy this bot should use in a game that offers `options`. */
  pick<T extends string>(options: readonly T[]): T {
    const s = this.opts.strategy;
    if (s && (options as readonly string[]).includes(s)) return s as T;
    return options[(this.opts.index ?? 0) % options.length];
  }
}

export class HostClient {
  socket: Socket | null = null;
  view: any = null;

  constructor(
    public url: string,
    public key: string,
  ) {}

  async connect(): Promise<Ack> {
    const socket = io(this.url, { transports: ['websocket'], forceNew: true });
    this.socket = socket;
    socket.on('view', (v) => (this.view = v));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    // like the browser: identify again after any automatic reconnect
    socket.io.on('reconnect', () => void this.emit('hello', { role: 'host', key: this.key }));
    return this.emit('hello', { role: 'host', key: this.key });
  }

  emit<T = unknown>(event: string, payload?: unknown): Promise<Ack<T>> {
    return new Promise((resolve) => {
      this.socket!.timeout(5000).emit(event, payload, (err: unknown, res: Ack<T>) => resolve(err ? { ok: false, error: 'timeout' } : res));
    });
  }

  cmd<T = unknown>(cmd: string, args?: unknown): Promise<Ack<T>> {
    return this.emit<T>('host', { cmd, args });
  }

  disconnect() {
    this.socket?.disconnect();
  }
}

/** A read-only projector connection (to check what the room sees). */
export class ScreenClient {
  socket: Socket | null = null;
  view: any = null;
  constructor(public url: string) {}
  async connect(): Promise<void> {
    const socket = io(this.url, { transports: ['websocket'], forceNew: true });
    this.socket = socket;
    socket.on('view', (v) => (this.view = v));
    // like the browser: identify again on every (re)connect
    socket.on('connect', () => socket.emit('hello', { role: 'screen' }));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
  }
  disconnect() {
    this.socket?.disconnect();
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(cond: () => boolean, timeoutMs = 5000, what = 'condition'): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}
