import type { PlacedStore, StoreSize } from '../../shared/turf.js';
import { TURF_STRATEGIES, chooseStore } from '../../server/games/turf/strategy.js';
import type { GameBot } from './index.js';

/**
 * 'best' picks one of the top few spots against everyone staying where they were last turn,
 * 'spot' goes to a busy neighbourhood and mostly stays, 'contrarian' heads for the neighbourhood with
 * the fewest stores per customer, 'random' anywhere. Each bot places once per turn, then says it's done.
 */
export const turfBot: GameBot = {
  strategies: TURF_STRATEGIES,
  onView(bot, view, g) {
    if (!g.canPlace) return;
    const key = `${view.round!.id}:${g.turn}`;
    if (bot.memory.placed === key) return;
    bot.memory.placed = key;
    const others: PlacedStore[] = (g.last ?? []).filter((s: PlacedStore | null, i: number) => s && i !== g.myIndex);
    const costs: Record<StoreSize, number> = { kiosk: 0, store: g.rules.sizes ? g.rules.storeCost : 0, flagship: g.rules.sizes ? g.rules.flagshipCost : 0 };
    const choice = chooseStore(bot.pick(TURF_STRATEGIES), { map: g.map, others, current: g.myPos, moveFee: g.rules.moveFee, sizes: g.rules.sizes, costs, rnd: Math.random });
    bot.later(async () => {
      const cur = bot.view?.game as any;
      if (cur?.type !== 'turf' || !cur.canPlace || cur.turn !== g.turn) return;
      if (g.rules.sizes && choice.size !== cur.mySize) await bot.action({ type: 'size', size: choice.size });
      if (!cur.myPos || cur.myPos.x !== choice.x || cur.myPos.y !== choice.y) await bot.action({ type: 'place', x: choice.x, y: choice.y });
      await bot.action({ type: 'lock' });
    });
  },
};
