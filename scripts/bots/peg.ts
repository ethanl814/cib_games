import { SPEC_STRATEGIES, type SpecInfo, smartCommittee, speculatorAttack } from '../../server/games/peg/strategy.js';
import type { GameBot } from './index.js';

/**
 * Speculators: 'threshold' (global-games reference: attack fully iff P(break) > rate / devaluation),
 * 'cautious', 'aggressive', 'random'. On the committee, the member with the lowest player id runs a
 * sensible policy (smartCommittee) and submits early; the other members leave the draft alone.
 * Acts once per phase.
 */
export const pegBot: GameBot = {
  strategies: SPEC_STRATEGIES,
  onView(bot, view, g) {
    if (g.status !== 'running' || !g.current) return;
    const key = `${view.round!.id}:${g.episode}:${g.round}:${g.phase}`;

    if (g.role === 'speculator' && g.phase === 'attack' && g.speculator) {
      if (bot.memory.acted === key) return;
      bot.memory.acted = key;
      const info: SpecInfo = {
        signal: g.speculator.signal,
        sigma: g.speculator.sigma,
        thetaMin: g.rules.thetaMin,
        thetaMax: g.rules.thetaMax,
        statement: g.current.statement,
        history: g.current.rounds.filter((r: { A: number | null }) => r.A !== null),
        rate: g.currentRate.rate,
        reservesNow: g.current.rounds.at(-1)?.reservesUsed ?? null,
        reservesTotal: g.rules.reserves,
        devaluation: g.rules.devaluation,
      };
      const size = speculatorAttack(info, bot.pick(SPEC_STRATEGIES));
      if (size !== g.speculator.attack) bot.later(() => void bot.action({ type: 'attack', size }));
      return;
    }

    if (g.role === 'committee' && g.phase === 'policy' && g.committee) {
      if (bot.memory.acted === key) return;
      bot.memory.acted = key;
      // a human on the committee runs the policy; bots don't touch the shared draft
      if (g.current.committee.some((m: { id: string }) => bot.isHuman(m.id))) return;
      const leader = g.current.committee.map((m: { id: string }) => m.id).sort()[0];
      if (leader !== bot.playerId) return;
      const c = g.committee;
      const choice = smartCommittee(g.rules, c.theta, c.reservesLeft, g.round, c.costsSoFar, !!g.current.statement);
      bot.later(async () => {
        if (choice.devalue) {
          await bot.action({ type: 'devalue' });
          return;
        }
        await bot.action({ type: 'draft', rate: choice.rate, reserves: Math.min(choice.reserves, c.reservesLeft), statement: choice.statement });
        await bot.action({ type: 'submit' });
      });
    }
  },
};
