import type { GameMeta } from '../../shared/types.js';
import type { GameModule } from './types.js';
import { cartelModule } from './cartel/index.js';

/** Playable games. Add new games here. */
export const GAMES: Record<string, GameModule> = {
  [cartelModule.meta.id]: cartelModule,
};

/** Games we plan to build, shown greyed out on the host dashboard. */
export const UPCOMING: GameMeta[] = [
  { id: 'throw', name: 'Throw', tagline: 'The card game: trade on who wins the hand, while owners control the draws.', available: false, settingsSchema: [], presets: [], lineupLabel: 'Table' },
  { id: 'peg', name: 'The Peg', tagline: 'Attack a currency peg; rotating central bank committees defend it.', available: false, settingsSchema: [], presets: [], lineupLabel: 'Role' },
];

export function allGameMeta(): GameMeta[] {
  return [...Object.values(GAMES).map((g) => g.meta), ...UPCOMING];
}
