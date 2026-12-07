// Throw over real sockets: a server, a host, a projector and 15 bot players at 3 tables.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot, ScreenClient } from '../scripts/botlib.js';
import { sleep, waitFor } from '../scripts/botlib.js';
import { joinBots, screenClient, startTestEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let bots: Bot[] = [];
let screen: ScreenClient;

const FAST = { tradeSeconds: 60, decideSeconds: 60, drawTradeSeconds: 60, revealSeconds: 60, mcSims: 800 };

beforeAll(async () => {
  env = await startTestEnv();
  bots = await joinBots(env.server.url, 15, { prefix: 'Trader' });
  screen = await screenClient(env.server.url);
  await waitFor(() => env.host.view?.players?.length === 15, 3000, '15 players');
});

afterAll(async () => {
  for (const b of bots) b.disconnect();
  screen?.disconnect();
  await env?.close();
});

const host = () => env.host;
const game = () => host().view.game as any;

/** Advance phases until `cond`, giving bots time to trade in between. */
async function advanceUntil(cond: () => boolean, pauseMs = 250, max = 60) {
  for (let i = 0; i < max && !cond(); i++) {
    await sleep(pauseMs);
    const r = await host().cmd('round.game', { cmd: 'advance' });
    if (!r.ok) break;
  }
  await waitFor(cond, 3000, 'advanceUntil condition');
}

/** A player's view may show their own secret dice only: nobody else's, no upcoming rolls, no busts. */
function assertPrivate(pid: string, v: any) {
  expect(JSON.stringify(v)).not.toMatch(/"(deal|piles|pile|moves)"/);
  for (const seat of v.seats) {
    if (seat.mine) {
      expect(seat.hidden).toHaveLength(2);
      continue;
    }
    expect(seat.hidden).toBeNull();
    expect(seat.total).toBeNull();
    expect(seat.busted).toBeNull();
  }
  expect(v.seats.filter((x: any) => x.mine)).toHaveLength(1);
  expect(v.seats.find((x: any) => x.mine).owner.id).toBe(pid);
}

describe('Throw with 15 players', () => {
  it('seats 15 players at 3 tables of 5', async () => {
    expect((await host().cmd('draft.new', { gameId: 'throw', presetId: 'block1' })).ok).toBe(true);
    const lineup = host().view.draft.lineup;
    expect(lineup.groups.map((g: string[]) => g.length)).toEqual([5, 5, 5]);
    expect(host().view.draft.settings.seats).toBe(5);
    // changing seats regroups
    await host().cmd('draft.update', { settings: { seats: 4 } });
    expect(host().view.draft.lineup.groups.map((g: string[]) => g.length)).toEqual([4, 4, 4, 3]);
    await host().cmd('draft.update', { settings: { seats: 5, ...FAST, hands: 2 } });
    expect(host().view.draft.lineup.groups).toHaveLength(3);
  });

  it('plays a hand: bots trade, owners decide, secret dice stay private, settlement is zero-sum', async () => {
    expect((await host().cmd('round.start', { begin: true })).ok).toBe(true);
    await waitFor(() => bots.every((b) => (b.view?.game as any)?.type === 'throw'), 3000, 'bots see the game');
    await sleep(3500); // let bots quote and trade in the opening window

    // privacy check in the middle of the opening trade
    for (const b of bots) assertPrivate(b.playerId!, b.view!.game);
    await waitFor(() => !!screen.view?.game, 2000, 'screen view');
    expect(JSON.stringify(screen.view.game)).not.toMatch(/"(deal|piles|pile|moves)"/);
    for (const tv of screen.view.game.tables) for (const seat of tv.seats) expect(seat.hidden).toBeNull();

    // bots trade at random moments: wait (bounded) for the first trade rather than assume one by now
    const trades = () => game().tables.reduce((a: number, t: any) => a + t.tape.length, 0);
    await waitFor(() => trades() > 0, 15000, 'at least one trade');

    await advanceUntil(() => game().phase === 'settle', 1500);
    for (const t of game().tables) {
      const total = t.positions.reduce((a: number, p: any) => a + p.handCash, 0);
      const bonus = Object.values(t.result.bonus as Record<string, number>).reduce((a, b) => a + b, 0);
      // host view rounds cash to cents (ties pay 33.33...), so allow rounding error only
      expect(Math.abs(total - bonus)).toBeLessThan(0.06);
      expect(t.result.pay.reduce((a: number, b: number) => a + b, 0)).toBeCloseTo(100, 6);
    }
    // after the reveal everyone at a table sees all its secret dice (once the broadcast reaches them)
    await waitFor(() => !!(bots[0].view?.game as any)?.result, 5000, 'reveal reaches the player');
    const v = bots[0].view!.game as any;
    expect(v.result).not.toBeNull();
    expect(v.seats.every((s: any) => s.hidden !== null)).toBe(true);
  });

  it('survives a player dropping mid-hand and rejoining', async () => {
    await advanceUntil(() => game().hand === 2 && game().phase === 'trade');
    const b = bots[4];
    const before = (b.view!.game as any).mySeat;
    b.disconnect();
    await waitFor(() => host().view.players.find((p: any) => p.id === b.playerId)?.connected === false, 3000, 'host sees drop');
    await host().cmd('round.game', { cmd: 'advance' }); // their seat plays by the house rule meanwhile
    await b.connect();
    await waitFor(() => (b.view?.game as any)?.mySeat === before, 3000, 'rejoined seat');
    expect(b.view!.me!.id).toBe(b.playerId);
  });

  it('pauses a live hand across a server restart, then resumes and finishes', async () => {
    const phaseBefore = game().phase;
    const handBefore = game().hand;
    for (const b of bots) b.disconnect();
    screen.disconnect();
    await env.restart();
    await waitFor(() => !!env.host.view?.current, 3000, 'host view after restart');
    expect(env.host.view.current.status).toBe('paused');
    expect(game().hand).toBe(handBefore);
    expect(game().phase).toBe(phaseBefore);
    for (const b of bots) {
      b.opts.url = env.server.url;
      await b.connect();
    }
    screen = await screenClient(env.server.url);
    expect((await host().cmd('round.resume')).ok).toBe(true);
    await advanceUntil(() => host().view.current.status === 'finished', 400, 80);
    const results = host().view.current.results;
    expect(Object.keys(results)).toHaveLength(15);
    const st = host().view.standings;
    expect(st.games.map((x: any) => x.gameId)).toContain('throw');
    const pts = st.rows.map((r: any) => r.perGame.throw?.rankPoints).filter((x: any) => x !== undefined && x !== null);
    expect(pts).toHaveLength(15);
    expect(pts.reduce((a: number, b: number) => a + b, 0) / pts.length).toBeCloseTo(50, 6);
    // the ranking stays with the host: the projector gets none, each player only their own result
    await waitFor(() => screen.view?.game?.status === 'finished', 3000, 'screen sees the end');
    expect('leaderboard' in screen.view.game).toBe(false);
    await waitFor(() => bots.every((b) => (b.view?.game as any)?.final), 3000, 'every player sees their result');
    for (const b of bots) {
      const f = (b.view!.game as any).final;
      expect(Object.keys(f).sort()).toEqual(['of', 'pnl', 'rank', 'score']);
      expect(f.of).toBe(15);
    }
  });

  it('runs on the natural clock with short timers', async () => {
    await host().cmd('draft.new', { gameId: 'throw', presetId: 'block2' });
    await host().cmd('draft.update', { settings: { hands: 1, maxDraws: 1, tradeSeconds: 5, decideSeconds: 3, drawTradeSeconds: 3, revealSeconds: 3, mcSims: 500 } });
    const t0 = Date.now();
    await host().cmd('round.start', { begin: true });
    await waitFor(() => host().view.current.status === 'finished', 25_000, 'clock-driven round to finish');
    const took = (Date.now() - t0) / 1000;
    expect(took).toBeGreaterThan(10);
    expect(took).toBeLessThan(22);
    expect(Object.keys(host().view.current.results)).toHaveLength(15);
  }, 40_000);

  it('bots mostly stay within their limits', () => {
    const errors = bots.flatMap((b) => b.actionErrors);
    const sent = bots.reduce((a, b) => a + b.actionsSent, 0);
    expect(sent).toBeGreaterThan(50);
    expect(errors.filter((e) => e.includes('crashed'))).toEqual([]);
    // races (a resting order filled between view and action) can cause the odd rejection
    expect(errors.length / sent).toBeLessThan(0.1);
  });

  it('computes every view for 15 players + host + screen quickly', async () => {
    await host().cmd('draft.new', { gameId: 'throw', presetId: 'block1' });
    await host().cmd('round.start', { begin: true });
    await sleep(3000); // books fill up
    const hub = env.server.hub;
    const sids = hub.sessionIds();
    expect(sids.length).toBeGreaterThanOrEqual(17);
    const st = hub.standings();
    const t0 = performance.now();
    const N = 20;
    let bytes = 0;
    for (let i = 0; i < N; i++) for (const sid of sids) bytes += JSON.stringify(hub.viewFor(sid, st) ?? {}).length;
    const ms = (performance.now() - t0) / N;
    console.log(`[perf] all ${sids.length} views (computed + serialized): ${ms.toFixed(2)} ms per broadcast, ${(bytes / N / 1024).toFixed(0)} KB total`);
    expect(ms).toBeLessThan(60);
    await host().cmd('round.abort');
  });
});
