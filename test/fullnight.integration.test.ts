// The whole night, end to end over real sockets: 15 bots play every step of the host's run of
// show (all three games, practice and scored rounds) while connections drop, and the server
// restarts mid-round in Throw and in The Peg. Then the combined standings are checked.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RUN_OF_SHOW } from '../client/src/runOfShow.js';
import type { Bot } from '../scripts/botlib.js';
import { sleep, waitFor } from '../scripts/botlib.js';
import { joinBots, screenClient, startTestEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let bots: Bot[] = [];

/** Shorter rounds so the night runs in seconds; the host's advance drives every phase anyway. */
const FAST: Record<string, Record<string, unknown>> = {
  cartel: { minPeriods: 5, maxPeriods: 5 },
  throw: { hands: 2 },
  peg: { roundsPerEpisode: 2 },
};
const RESTART_IN = new Set(['throw:block2', 'peg:standard']);

beforeAll(async () => {
  env = await startTestEnv({ broadcastMs: 100 });
  bots = await joinBots(env.server.url, 15, { reactMs: 40 });
});

afterAll(async () => {
  for (const b of bots) b.disconnect();
  await env?.close();
});

async function playToEnd(maxSteps = 400) {
  for (let i = 0; i < maxSteps; i++) {
    const cur = env.host.view.current;
    if (cur.status === 'finished') return;
    await sleep(70); // let bots see the phase and act
    const r = await env.host.cmd('round.game', { cmd: 'advance' });
    if (!r.ok && env.host.view.current.status !== 'finished') throw new Error(`advance failed: ${r.error}`);
  }
  throw new Error('round did not finish');
}

describe('a full night: every run-of-show step, all three games, 15 players', () => {
  it('plays every step and keeps every player scored', async () => {
    const screen = await screenClient(env.server.url);
    const expectedScored: Record<string, number> = {};
    let dropCounter = 0;

    for (const step of RUN_OF_SHOW) {
      const key = `${step.gameId}:${step.presetId}`;
      const host = env.host;
      expect((await host.cmd('draft.new', { gameId: step.gameId, presetId: step.presetId })).ok, key).toBe(true);
      await host.cmd('draft.update', { settings: FAST[step.gameId] ?? {} });
      expect(host.view.draft.lineup.groups.flat(), `${key} lineup`).toHaveLength(15);
      // the real flow: the round opens on its rules, every bot says it has read them, then the host begins
      expect((await host.cmd('round.start')).ok, `${key} start`).toBe(true);
      expect(host.view.current.status, `${key} briefing`).toBe('briefing');
      await waitFor(() => env.host.view.current.ready.length === 15, 10000, `${key}: everyone ready`);
      expect((await env.host.cmd('round.begin')).ok, `${key} begin`).toBe(true);
      const practice = host.view.current.practice;
      if (!practice) expectedScored[step.gameId] = (expectedScored[step.gameId] ?? 0) + 1;

      await waitFor(() => bots.filter((b) => (b.view?.game as any)?.type === step.gameId).length === 15, 10000, `${key}: all bots in`);
      // the projector follows the round automatically
      await waitFor(() => screen.view?.round?.id === host.view.current.id, 10000, `${key}: projector follows`);

      // a couple of players drop and come back during every round
      for (let k = 0; k < 2; k++) {
        const b = bots[dropCounter++ % bots.length];
        b.disconnect();
        await sleep(100);
        await b.connect();
      }

      if (RESTART_IN.has(key)) {
        for (let k = 0; k < 3; k++) {
          await sleep(70);
          await env.host.cmd('round.game', { cmd: 'advance' });
        }
        await env.restart(); // same address: everyone reconnects on their own
        expect(env.host.view.current.status, `${key} paused after restart`).toBe('paused');
        await waitFor(() => bots.every((b) => b.view?.me?.id === b.playerId), 10000, `${key}: bots back after restart`);
        expect((await env.host.cmd('round.resume')).ok).toBe(true);
      }

      await playToEnd();
      const results = env.host.view.current.results as Record<string, unknown>;
      expect(Object.keys(results).sort(), `${key} results`).toEqual(bots.map((b) => b.playerId).sort());
    }

    // ---- combined standings
    const host = env.host;
    const st = host.view.standings;
    expect(st.games.map((g: any) => g.gameId).sort()).toEqual(['cartel', 'peg', 'throw']);
    for (const g of st.games) expect(g.scoredRounds, g.gameId).toBe(expectedScored[g.gameId]);
    expect(st.rows).toHaveLength(15);
    for (const row of st.rows) {
      let sum = 0;
      for (const g of st.games) {
        const cell = row.perGame[g.gameId];
        expect(cell, `${row.name} has a ${g.gameId} score`).not.toBeNull();
        expect(cell.rankPoints).toBeGreaterThanOrEqual(0);
        expect(cell.rankPoints).toBeLessThanOrEqual(100);
        sum += cell.rankPoints * g.weight;
      }
      expect(row.total).toBeCloseTo(sum, 6);
    }
    for (let i = 1; i < st.rows.length; i++) expect(st.rows[i - 1].total).toBeGreaterThanOrEqual(st.rows[i].total);
    // equal weights: each game's points average 50, so the room's average total is 150
    expect(st.rows.reduce((a: number, r: any) => a + r.total, 0) / 15).toBeCloseTo(150, 6);

    // rounds played: 9 steps, 3 of them practice
    expect(host.view.rounds.filter((r: any) => r.status === 'finished')).toHaveLength(RUN_OF_SHOW.length);
    expect(host.view.rounds.filter((r: any) => r.practice)).toHaveLength(3);

    // ---- the overall ranking is private to the host
    // the projector has no standings mode, and neither players nor the projector ever receive standings
    expect((await host.cmd('screen.mode', { mode: 'standings' })).ok).toBe(false);
    expect((await host.cmd('screen.mode', { mode: 'lobby' })).ok).toBe(true);
    await waitFor(() => screen.view?.mode === 'lobby', 5000, 'projector join screen');
    await sleep(300);
    const totals = st.rows.map((r: any) => r.total.toFixed(1));
    expect('standings' in screen.view).toBe(false);
    for (const b of bots) {
      expect('standings' in b.view!).toBe(false);
      const json = JSON.stringify(b.view);
      expect(json).not.toContain('rankPoints');
      expect(json).not.toContain('"total"');
      // each player sees only their own result in each of the nine rounds, ranked within that round
      const mine = b.view!.myRounds;
      expect(mine).toHaveLength(RUN_OF_SHOW.length);
      for (const r of mine) {
        const round = host.view.rounds.find((x: any) => x.id === r.roundId);
        const scores = Object.values(round.results as Record<string, { score: number }>).map((x) => x.score);
        const myScore = round.results[b.playerId!].score;
        expect(r.rank).toBe(1 + scores.filter((x) => x > myScore + 1e-9).length);
        expect(r.of).toBe(15);
        expect(r.pnl).toBe(round.results[b.playerId!].pnl);
      }
    }
    void totals;

    // no bot ever crashed on a view from any game
    const crashes = bots.flatMap((b) => b.actionErrors.filter((e) => e.startsWith('bot crashed')));
    expect(crashes).toEqual([]);
    screen.disconnect();
  });
});
