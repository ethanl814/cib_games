// Network chaos: 15 bots play while connections randomly drop and come back, the host advances
// the game, and the server restarts once mid-round. At the end every player must be scored exactly
// once, every bot must be recognised again, and each bot's own view must agree with the host's record.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot } from '../scripts/botlib.js';
import { sleep, waitFor } from '../scripts/botlib.js';
import { joinBots, startTestEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let bots: Bot[] = [];

beforeAll(async () => {
  env = await startTestEnv({ broadcastMs: 100 });
  bots = await joinBots(env.server.url, 15, { reactMs: 150 });
});

afterAll(async () => {
  for (const b of bots) b.disconnect();
  await env?.close();
});

/** Randomly disconnect and reconnect bots until `stop()` is called. */
function startChaos(rate = 0.3) {
  let running = true;
  const loop = (async () => {
    while (running) {
      await sleep(120);
      const b = bots[Math.floor(Math.random() * bots.length)];
      if (Math.random() < rate && b.socket) {
        b.disconnect();
        await sleep(50 + Math.random() * 400);
        await b.connect().catch(() => {});
      }
    }
  })();
  return async () => {
    running = false;
    await loop;
  };
}

async function reconnectAll() {
  for (const b of bots) {
    if (!b.socket) await b.connect(); // dropped by the chaos loop; live ones auto-reconnect
  }
  await waitFor(() => bots.every((b) => b.view?.me?.id === b.playerId), 8000, 'all bots recognised');
}

describe('chaos: drops, reconnects and a restart while 15 players play', () => {
  it('Spread Cartel survives', async () => {
    const host = () => env.host;
    expect((await host().cmd('draft.new', { gameId: 'cartel', presetId: 'leniency' })).ok).toBe(true);
    await host().cmd('draft.update', { settings: { minPeriods: 14, maxPeriods: 14, periodSeconds: 60, auditProb: 0.3 } });
    expect(host().view.draft.lineup.groups.flat()).toHaveLength(15);
    expect((await host().cmd('round.start', { begin: true })).ok).toBe(true);

    let stop = startChaos();
    for (let i = 0; i < 6; i++) {
      await sleep(250);
      // some bots also chat and report under chaos
      const b = bots[i % bots.length];
      if (b.socket) {
        void b.action({ type: 'chat', text: `msg ${i}` });
        if (i % 3 === 0) void b.action({ type: 'report' });
      }
      expect((await host().cmd('round.game', { cmd: 'advance' })).ok).toBe(true);
    }
    await stop();

    // restart mid-round: comes back paused, then resumes
    await env.restart();
    expect(host().view.current.status).toBe('paused');
    await reconnectAll();
    expect((await host().cmd('round.resume')).ok).toBe(true);

    stop = startChaos();
    while (host().view.current.status !== 'finished') {
      await sleep(250);
      const r = await host().cmd('round.game', { cmd: 'advance' });
      if (!r.ok) break;
    }
    await stop();
    await reconnectAll();

    const results = host().view.current.results as Record<string, { pnl: number }>;
    expect(Object.keys(results).sort()).toEqual(bots.map((b) => b.playerId).sort());
    // each bot's own final view matches the host's record of it
    await waitFor(() => bots.every((b) => (b.view?.game as any)?.status === 'finished'), 5000, 'every bot sees the end');
    for (const b of bots) {
      const g = b.view!.game as any;
      expect(g.status).toBe('finished');
      expect(g.pnl).toBe(results[b.playerId!].pnl);
    }
    // 14 periods resolved in every group
    for (const grp of (host().view.game as any).groups) expect(grp.periods).toHaveLength(14);
    const st = host().view.standings;
    expect(st.rows).toHaveLength(15);
  });

  for (const [gameId, presetId, fast] of [
    ['throw', 'block2', { hands: 2 }],
    ['peg', 'standard', { roundsPerEpisode: 2 }],
  ] as const) {
    it(`${gameId} survives the same treatment`, async () => {
      const host = () => env.host;
      await reconnectAll();
      expect((await host().cmd('draft.new', { gameId, presetId })).ok).toBe(true);
      await host().cmd('draft.update', { settings: fast });
      expect((await host().cmd('round.start', { begin: true })).ok).toBe(true);

      let stop = startChaos();
      for (let i = 0; i < 5; i++) {
        await sleep(200);
        expect((await host().cmd('round.game', { cmd: 'advance' })).ok).toBe(true);
      }
      await stop();
      await env.restart();
      expect(host().view.current.status).toBe('paused');
      await reconnectAll();
      expect((await host().cmd('round.resume')).ok).toBe(true);

      stop = startChaos();
      for (let i = 0; i < 400 && host().view.current.status !== 'finished'; i++) {
        await sleep(120);
        const r = await host().cmd('round.game', { cmd: 'advance' });
        if (!r.ok) break;
      }
      await stop();
      await reconnectAll();
      expect(host().view.current.status).toBe('finished');
      const results = host().view.current.results as Record<string, { pnl: number }>;
      expect(Object.keys(results).sort()).toEqual(bots.map((b) => b.playerId).sort());
      await waitFor(() => bots.every((b) => (b.view?.game as any)?.status === 'finished'), 5000, 'every bot sees the end');
      expect(bots.flatMap((b) => b.actionErrors.filter((e) => e.startsWith('bot crashed')))).toEqual([]);
    });
  }
});
