import type { PlayerPayload } from '../../shared/types.js';
import type { Bot } from '../botlib.js';
import { cartelBot } from './cartel.js';
import { pegBot } from './peg.js';
import { throwBot } from './throw.js';
import { turfBot } from './turf.js';

export interface GameBot {
  /** Strategy names this game understands (first is the default). */
  strategies: readonly string[];
  /** Called on every view while the bot is in a round of this game. Must be idempotent: views repeat. */
  onView(bot: Bot, view: PlayerPayload, game: any): void;
}

/** Bot players per game type (the `type` field of the game's player view). Add new games here. */
export const GAME_BOTS: Record<string, GameBot> = {
  cartel: cartelBot,
  throw: throwBot,
  turf: turfBot,
  peg: pegBot,
};
