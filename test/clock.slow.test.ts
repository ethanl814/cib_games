// Every game on its own clock: no host "advance" at all, the shortest allowed timers, 15 bots.
// Exercises the deadline/tick paths that the faster tests skip with the host's advance button.
// Takes ~2 minutes: run with `npm run test:slow`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot } from '../scripts/botlib.js';
import { sleep, waitFor } from '../scripts/botlib.js';
import { joinBots, startTestEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let bots: Bot[] = [];

beforeAll(async () => {
  env = await startTestEnv({ tickMs: 100, broadcastMs: 100 });
  bots = await joinBots(env.server.url, 15, { reactMs: 600 });
});

afterAll(async () => {
  for (const b of bots) b.disconnect();
  await env?.close();
});

const RUNS: { gameId: string; presetId: string; settings: Record<string, unknown>; maxSeconds: number }[] = [
  { gameId: 'throw', presetId: 'block2', settings: { hands: 1, tradeSeconds: 5, decideSeconds: 3, drawTradeSeconds: 3, revealSeconds: 3, mcSims: 600 }, maxSeconds: 60 },
  // Turf ends each turn early once every bot has pressed "I'm done"; the results phases run on the clock
  { gameId: 'turf', presetId: 'round2', settings: { turns: 3, firstTurnSeconds: 10, turnSeconds: 10, revealSeconds: 3 }, maxSeconds: 60 },
  { gameId: 'peg', presetId: 'standard', settings: { maxEpisodes: 2, roundsPerEpisode: 2, policySeconds: 5, attackSeconds: 5, resultSeconds: 2, revealSeconds: 3 }, maxSeconds: 90 },
];

describe('each game runs to the end on its own timers', () => {
  for (const run of RUNS) {
    it(`${run.gameId} (${run.presetId})`, async () => {
      const host = env.host;
      expect((await host.cmd('draft.new', { gameId: run.gameId, presetId: run.presetId })).ok).toBe(true);
      expect((await host.cmd('draft.update', { settings: run.settings })).ok).toBe(true);
      expect((await host.cmd('round.start', { begin: true })).ok).toBe(true);

      // watch the clock move the game along by itself
      const seen = new Set<string>();
      const t0 = Date.now();
      while (host.view.current.status !== 'finished') {
        const g = host.view.game as any;
        seen.add(JSON.stringify([g.turn, g.hand, g.phase, g.drawRound, g.episode ?? g.current, g.round]));
        if (Date.now() - t0 > run.maxSeconds * 1000) throw new Error(`${run.gameId} did not finish on its own in ${run.maxSeconds}s`);
        await sleep(200);
      }
      expect(seen.size, 'the game moved through several phases by itself').toBeGreaterThan(3);

      const results = host.view.current.results as Record<string, unknown>;
      expect(Object.keys(results).sort()).toEqual(bots.map((b) => b.playerId).sort());
      await waitFor(() => bots.every((b) => (b.view?.game as any)?.status === 'finished'), 5000, 'every bot sees the end');
      expect(bots.flatMap((b) => b.actionErrors.filter((e) => e.startsWith('bot crashed')))).toEqual([]);
    });
  }
});
