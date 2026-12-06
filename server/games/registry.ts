import type { GameMeta } from '../../shared/types.js';
import type { GameModule } from './types.js';
import { cartelModule } from './cartel/index.js';
import { pegModule } from './peg/index.js';
import { throwModule } from './throw/index.js';
import { turfModule } from './turf/index.js';

/** Playable games. Add new games here. */
export const GAMES: Record<string, GameModule> = {
  [cartelModule.meta.id]: cartelModule,
  [throwModule.meta.id]: throwModule,
  [turfModule.meta.id]: turfModule,
  [pegModule.meta.id]: pegModule,
};

/** Games we plan to build, shown greyed out on the host dashboard. */
export const UPCOMING: GameMeta[] = [];

export function allGameMeta(): GameMeta[] {
  return [...Object.values(GAMES).map((g) => g.meta), ...UPCOMING];
}
