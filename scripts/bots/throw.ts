import { winProbs, type McSeat } from '../../server/games/throw/engine.js';
import type { Bot } from '../botlib.js';
import type { GameBot } from './index.js';

const STRATEGIES = ['fair', 'taker', 'thrower', 'random'] as const;
type Strategy = (typeof STRATEGIES)[number];

/**
 * fair: estimates every seat's win chance from what it can see (its own secret dice included) and
 * quotes two seats at a time around that estimate. taker: only trades when a price is far from its
 * estimate. thrower: when allowed to short its own seat and its seat looks weak, sells its own seat
 * and then sinks it by stopping on a low total. random: occasional orders near its estimate.
 * As owners they roll while behind the best face-up total + 7 (more boldly with a secret pair), and
 * stop once bust. Each bot acts at most every ~2.5 s, and only within its limits.
 */
export const throwBot: GameBot = {
  strategies: STRATEGIES,
  onView(bot, view, g) {
    const strat = bot.pick(STRATEGIES);
    const roundId = view.round!.id;

    if (g.phase === 'decide' && g.canDecide) {
      const key = `${roundId}:${g.hand}:${g.drawRound}`;
      if (bot.memory.decided !== key) {
        bot.memory.decided = key;
        const choice = ownerChoice(g, strat);
        bot.later(() => void bot.action({ type: 'decide', choice }));
      }
    }

    if (!g.canTrade) return;
    const phaseKey = `${roundId}:${g.hand}:${g.phase}:${g.drawRound}`;
    const now = Date.now();
    if (bot.memory.busy) return;
    if (bot.memory.phaseKey === phaseKey && now - (bot.memory.lastAt ?? 0) < 2500) return;
    bot.memory.phaseKey = phaseKey;
    bot.memory.lastAt = now;
    bot.memory.busy = true;
    bot.later(async () => {
      try {
        const cur = bot.view?.game as any;
        if (cur?.type === 'throw' && cur.canTrade) await trade(bot, cur, strat);
      } finally {
        bot.memory.busy = false;
      }
    });
  },
};

/** Roll or stop for this bot's own seat. */
export function ownerChoice(g: any, strat: string): 'roll' | 'stop' {
  const me = g.seats[g.mySeat];
  if (me.busted) return 'stop';
  const total = me.total ?? 0;
  // sinking your own seat: stop low
  if (strat === 'thrower' && me.myPos < 0) return 'stop';
  const pair = me.hidden && me.hidden[0] === me.hidden[1];
  const others = g.seats.filter((s: any) => s.index !== g.mySeat);
  const target = Math.max(...others.map((s: any) => s.showing + 7));
  return total < (pair ? Math.max(target, 15) : Math.min(target, 16)) ? 'roll' : 'stop';
}

/** Win chance per seat (x100) from this player's point of view. */
export function estimate(g: any, sims = 300): number[] {
  const seats: McSeat[] = g.seats.map((s: any) => ({ up: s.up, drawn: s.drawn, secret: s.hidden ?? null, active: s.active }));
  return winProbs(seats, g.maxDraws - g.drawRound, sims, Math.random, g.rules.houseRollBelow);
}

const clamp = (p: number) => Math.max(1, Math.min(99, Math.round(p)));

async function trade(bot: Bot, g: any, strat: Strategy) {
  const est = estimate(g);
  const order = (seat: number, side: 'buy' | 'sell', price: number, qty: number, ioc = false) =>
    qty > 0 && price >= 1 && price <= 99 ? bot.action({ type: 'order', seat, side, price, qty, ioc }) : Promise.resolve(null);
  const restingQty = (s: any, side: 'buy' | 'sell') => s.myOrders.filter((o: any) => o.side === side).reduce((a: number, o: any) => a + o.qty, 0);

  const requote = async (i: number, edge: number) => {
    const s = g.seats[i];
    if (s.myOrders.length) await bot.action({ type: 'cancelAll', seat: i });
    const buyCap = s.cap.buy + restingQty(s, 'buy');
    const sellCap = s.cap.sell + restingQty(s, 'sell');
    const bid = clamp(est[i] - edge);
    const ask = clamp(est[i] + edge);
    if (bid < ask && est[i] - edge >= 1) await order(i, 'buy', bid, Math.min(2, buyCap, g.rules.maxOrderQty));
    if (bid < ask && est[i] + edge <= 99) await order(i, 'sell', ask, Math.min(2, sellCap, g.rules.maxOrderQty));
  };

  const take = async (i: number, threshold: number) => {
    const s = g.seats[i];
    if (s.bestAsk !== null && s.bestAsk <= est[i] - threshold && s.cap.buy > 0) return order(i, 'buy', s.bestAsk, Math.min(2, s.cap.buy), true);
    if (s.bestBid !== null && s.bestBid >= est[i] + threshold && s.cap.sell > 0) return order(i, 'sell', s.bestBid, Math.min(2, s.cap.sell), true);
    return null;
  };

  const n = g.seats.length;
  const randomSeat = () => Math.floor(Math.random() * n);

  switch (strat) {
    case 'fair': {
      const a = randomSeat();
      await requote(a, 4);
      const b = (a + 1 + Math.floor(Math.random() * (n - 1))) % n;
      await requote(b, 4);
      break;
    }
    case 'taker': {
      let done = 0;
      for (const i of [...Array(n).keys()].sort(() => Math.random() - 0.5)) {
        if (done >= 2) break;
        if (await take(i, 6)) done++;
      }
      break;
    }
    case 'thrower': {
      const own = g.mySeat;
      const s = g.seats[own];
      const wantShort = Math.min(g.rules.ownShortLimit, 4);
      if (g.rules.ownShortLimit > 0 && est[own] < 35 && s.myPos > -wantShort) {
        if (s.myOrders.length) await bot.action({ type: 'cancelAll', seat: own });
        const room = Math.min(s.cap.sell + restingQty(s, 'sell'), wantShort + s.myPos, g.rules.maxOrderQty);
        if (s.bestBid !== null && s.bestBid >= 3) await order(own, 'sell', s.bestBid, Math.min(room, 2), true);
        else await order(own, 'sell', clamp(est[own] + 3), room);
      } else {
        await requote((own + 1 + Math.floor(Math.random() * (n - 1))) % n, 5);
      }
      break;
    }
    default: {
      if (Math.random() < 0.5) {
        const i = randomSeat();
        const s = g.seats[i];
        const side = Math.random() < 0.5 ? 'buy' : 'sell';
        const cap = side === 'buy' ? s.cap.buy : s.cap.sell;
        await order(i, side, clamp(est[i] + (Math.random() * 30 - 15)), Math.min(1, cap));
      }
    }
  }
}
