import type { GameMeta } from '../../shared/types.js';
import type { GameModule } from './types.js';
import { pegModule } from './peg/index.js';
import { throwModule } from './throw/index.js';
import { turfModule } from './turf/index.js';

/** Playable games, in the order of the night. Add new games here. (Retired games live in reserve/.) */
export const GAMES: Record<string, GameModule> = {
  [throwModule.meta.id]: throwModule,
  [turfModule.meta.id]: turfModule,
  [pegModule.meta.id]: pegModule,
};

/** Games we plan to build, shown greyed out on the host dashboard. */
export const UPCOMING: GameMeta[] = [];

export function allGameMeta(): GameMeta[] {
  return [...Object.values(GAMES).map((g) => g.meta), ...UPCOMING];
}
