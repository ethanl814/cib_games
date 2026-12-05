// Headless players that connect exactly like the browser client does. Used by the integration
// tests and by `npm run bots` to fill a real (local or hosted) server for rehearsals.

import { io, type Socket } from 'socket.io-client';
import type { Ack, PlayerPayload } from '../shared/types.js';

export type CartelStrategy = 'collude' | 'undercut' | 'random' | 'grim' | 'idle';

export interface BotOptions {
  url: string;
  name: string;
  pin?: string;
  strategy?: CartelStrategy;
  /** milliseconds to wait before reacting to a new period (simulates thinking) */
  reactMs?: number;
}

export class Bot {
  socket: Socket | null = null;
  token: string | null = null;
  playerId: string | null = null;
  view: PlayerPayload | null = null;
  viewsReceived = 0;
  private lastActedKey = '';
  private punishUntil = 0;

  constructor(public opts: BotOptions) {}

  get name() {
    return this.opts.name;
  }

  async connect(): Promise<void> {
    const socket = io(this.opts.url, { transports: ['websocket'], reconnection: true, forceNew: true });
    this.socket = socket;
    socket.on('view', (v: PlayerPayload) => {
      this.view = v;
      this.viewsReceived++;
      this.maybeAct();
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

  action(action: unknown) {
    return this.emit('action', { roundId: this.view?.round?.id, action });
  }

  disconnect() {
    this.socket?.disconnect();
    this.socket = null;
    this.view = null;
  }

  private maybeAct() {
    const v = this.view;
    const g = v?.game as any;
    if (!v?.inRound || !g || g.type !== 'cartel' || g.status !== 'running') return;
    const key = `${v.round!.id}:${g.period}`;
    if (key === this.lastActedKey) return;
    this.lastActedKey = key;
    const width = this.chooseWidth(g);
    if (width === null) return;
    const send = () => void this.action({ type: 'quote', width });
    if (this.opts.reactMs) setTimeout(send, Math.random() * this.opts.reactMs);
    else send();
  }

  private chooseWidth(g: any): number | null {
    const max: number = g.rules.maxWidth;
    switch (this.opts.strategy ?? 'random') {
      case 'idle':
        return null;
      case 'collude':
        return Math.min(4, max);
      case 'undercut':
        return Math.min(3, max);
      case 'grim': {
        // collude at 4; after a period with zero fills, punish at 1 tick for 3 periods
        const last = g.history.at(-1);
        if (last && last.fills === 0 && last.width > 1) this.punishUntil = g.period + 3;
        return g.period < this.punishUntil ? 1 : Math.min(4, max);
      }
      default:
        return 1 + Math.floor(Math.random() * max);
    }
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

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(cond: () => boolean, timeoutMs = 5000, what = 'condition'): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}
