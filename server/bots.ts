// Practice bots the host can add from the dashboard, to try every game alone on one computer.
// They connect to this same server over Socket.IO, exactly like the browser does, and play with
// the same logic as `npm run bots` (scripts/bots/*). They leave team decisions to any human on
// their team.

import { randomBytes } from 'node:crypto';
import { Bot } from '../scripts/botlib.js';
import type { Hub } from './hub.js';

export const MAX_PRACTICE_BOTS = 40;

export class BotManager {
  private bots: Bot[] = [];
  private ids = new Set<string>();

  constructor(
    private hub: Hub,
    private url: () => string,
  ) {}

  count(): number {
    return this.bots.length;
  }

  async add(n: number): Promise<{ ok: boolean; error?: string; data?: { added: number } }> {
    const want = Math.max(1, Math.min(Math.round(n) || 0, MAX_PRACTICE_BOTS - this.bots.length));
    if (this.bots.length >= MAX_PRACTICE_BOTS) return { ok: false, error: `At most ${MAX_PRACTICE_BOTS} practice bots.` };
    const taken = new Set(this.hub.activePlayers().map((p) => p.name.toLowerCase()));
    let k = 1;
    let added = 0;
    for (let i = 0; i < want; i++) {
      while (taken.has(`bot ${k}`)) k++;
      const name = `Bot ${k}`;
      taken.add(name.toLowerCase());
      const bot = new Bot({
        url: this.url(),
        name,
        pin: String(1000 + (randomBytes(2).readUInt16BE(0) % 9000)),
        strategy: 'mix',
        index: k,
        reactMs: 1500,
        peers: this.ids,
      });
      try {
        await bot.connect();
      } catch (e) {
        return { ok: added > 0, error: (e as Error).message, data: { added } };
      }
      this.bots.push(bot);
      this.ids.add(bot.playerId!);
      this.hub.markBot(bot.playerId!);
      added++;
    }
    return { ok: true, data: { added } };
  }

  /** Disconnect every practice bot and remove their players (between rounds only). */
  remove(): { ok: boolean; error?: string } {
    const res = this.hub.removeBots();
    if (!res.ok) return res;
    for (const b of this.bots) b.disconnect();
    this.bots = [];
    this.ids.clear();
    return { ok: true };
  }

  close(): void {
    for (const b of this.bots) b.disconnect();
    this.bots = [];
  }
}
