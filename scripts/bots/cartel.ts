import type { GameBot } from './index.js';

const STRATEGIES = ['grim', 'collude', 'undercut', 'random', 'idle'] as const;

/**
 * collude: always 4 ticks. undercut: always 3. random: anything. idle: never touches the quote.
 * grim: collude at 4; after a period with zero fills, punish at 1 tick for 3 periods.
 */
export const cartelBot: GameBot = {
  strategies: STRATEGIES,
  onView(bot, view, g) {
    if (g.status !== 'running') return;
    const key = `${view.round!.id}:${g.period}`;
    if (bot.memory.acted === key) return;
    bot.memory.acted = key;
    const max: number = g.rules.maxWidth;
    let width: number | null;
    switch (bot.pick(STRATEGIES)) {
      case 'idle':
        width = null;
        break;
      case 'collude':
        width = Math.min(4, max);
        break;
      case 'undercut':
        width = Math.min(3, max);
        break;
      case 'grim': {
        const last = g.history.at(-1);
        if (last && last.fills === 0 && last.width > 1) bot.memory.punishUntil = g.period + 3;
        width = g.period < (bot.memory.punishUntil ?? 0) ? 1 : Math.min(4, max);
        break;
      }
      default:
        width = 1 + Math.floor(Math.random() * max);
    }
    if (width !== null) bot.later(() => void bot.action({ type: 'quote', width }));
  },
};
