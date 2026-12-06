// End-to-end over real sockets: a server, a host and 15 bot players (the platform, on Throw and Turf).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer, type RunningServer } from '../server/app.js';
import { Bot, HostClient, sleep, waitFor } from '../scripts/botlib.js';

const KEY = 'test-key';
let dataDir: string;
let server: RunningServer;
let host: HostClient;
const bots: Bot[] = [];
const game = () => host.view?.game as any;
const strategies = ['fair', 'taker', 'thrower', 'random'];

async function boot() {
  return startServer({ port: 0, hostKey: KEY, dataDir, clientDir: null, tickMs: 20, log: () => {} });
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'cib-test-'));
  server = await boot();
  host = new HostClient(server.url, KEY);
});

afterAll(async () => {
  for (const b of bots) b.disconnect();
  host?.disconnect();
  await server?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('platform over sockets (Throw and Turf)', () => {
  it('rejects a wrong host key and accepts the right one', async () => {
    const bad = new HostClient(server.url, 'nope');
    expect((await bad.connect()).ok).toBe(false);
    bad.disconnect();
    expect((await host.connect()).ok).toBe(true);
  });

  it('lets 15 players join with name + PIN, and protects names', async () => {
    for (let i = 0; i < 15; i++) {
      const b = new Bot({ url: server.url, name: `Player ${i + 1}`, pin: String(1000 + i), strategy: strategies[i % strategies.length], index: i });
      await b.connect();
      bots.push(b);
    }
    await waitFor(() => host.view?.players?.length === 15, 10000, '15 players on host view');
    expect(host.view.players.every((p: any) => p.connected)).toBe(true);

    // someone else trying to take a name
    const imposter = new Bot({ url: server.url, name: 'player 1', pin: '9999' });
    await expect(imposter.connect()).rejects.toThrow(/taken/);
    imposter.disconnect();

    // the same person rejoining from another laptop with the right PIN gets the same identity
    const second = new Bot({ url: server.url, name: 'Player 1', pin: '1000' });
    await second.connect();
    expect(second.playerId).toBe(bots[0].playerId);
    second.disconnect();
  });

  it('builds a lineup, runs a round, and keeps every table’s information at that table', async () => {
    let r = await host.cmd('draft.new', { gameId: 'throw', presetId: 'block1' });
    expect(r.ok).toBe(true);
    r = await host.cmd('draft.update', { settings: { hands: 1, tradeSeconds: 60, decideSeconds: 60, drawTradeSeconds: 60, revealSeconds: 60 } });
    expect(r.ok).toBe(true);
    await waitFor(() => host.view?.draft?.settings?.hands === 1, 10000, 'draft update');
    expect(host.view.draft.lineup.groups.map((g: string[]) => g.length)).toEqual([5, 5, 5]);

    r = await host.cmd('round.start', { begin: true });
    expect(r.ok).toBe(true);
    await waitFor(() => bots.every((b) => (b.view?.game as any)?.status === 'running'), 10000, 'all bots see the round');

    const v = bots[0].view!.game as any;
    expect(v.type).toBe('throw');
    // a player's game data never mentions players at other tables
    const table = new Set(game().tables.find((t: any) => t.humans.some((h: any) => h.id === bots[0].playerId)).humans.map((h: any) => h.id));
    const gameJson = JSON.stringify(v);
    for (const b of bots) if (!table.has(b.playerId)) expect(gameJson).not.toContain(b.playerId!);
    // and only its owner sees a seat's secret dice
    expect(v.seats.filter((s: any) => s.hidden !== null)).toHaveLength(1);
  });

  it('survives a player dropping and rejoining mid-round', async () => {
    const b = bots[5];
    const before = (b.view!.game as any).table.label;
    const seat = (b.view!.game as any).mySeat;
    b.disconnect();
    await waitFor(() => host.view.players.find((p: any) => p.id === b.playerId)?.connected === false, 10000, 'host sees disconnect');
    await host.cmd('round.game', { cmd: 'advance' }); // the game goes on without them
    await b.connect(); // reconnects with its saved token
    await waitFor(() => (b.view?.game as any)?.table?.label === before, 10000, 'rejoined view');
    expect(b.view!.me!.id).toBe(b.playerId);
    expect((b.view!.game as any).mySeat).toBe(seat);
    expect((b.view!.game as any).phase).toBe('decide');
  });

  it('runs on the real clock: pause holds time, resume continues', async () => {
    await host.cmd('round.game', { cmd: 'setSeconds', args: { phase: 'drawTrade', seconds: 3 } });
    await host.cmd('round.game', { cmd: 'advance' }); // decide -> trading after roll 1, 3 s
    await waitFor(() => game().phase === 'trade' && game().drawRound === 1, 3000, 'trading after roll 1');
    await host.cmd('round.pause');
    await sleep(3500);
    expect(game().phase).toBe('trade');
    expect(game().drawRound).toBe(1);
    await host.cmd('round.resume');
    await waitFor(() => game().phase !== 'trade' || host.view.current.status === 'finished', 10000, 'clock moved the phase on');
  });

  it('finishes, scores everyone, and reveals every seat', async () => {
    while (host.view.current.status !== 'finished') {
      const r = await host.cmd('round.game', { cmd: 'advance' });
      if (!r.ok) break;
      await sleep(30);
    }
    await waitFor(() => host.view.current.status === 'finished', 10000, 'finished');
    const results = host.view.current.results;
    expect(Object.keys(results)).toHaveLength(15);
    const st = host.view.standings;
    expect(st.games.map((g: any) => g.gameId)).toEqual(['throw']);
    const pts: number[] = st.rows.map((row: any) => row.perGame.throw.rankPoints);
    // tied players share averaged points, so the top row's points match its rank and tie count,
    // and the average is always exactly 50
    const top = st.rows.filter((r: any) => r.perGame.throw.rank === 1).length;
    expect(Math.max(...pts)).toBeCloseTo((100 * (15 - (1 + top) / 2)) / 14, 6);
    expect(pts.reduce((a, b) => a + b, 0) / pts.length).toBeCloseTo(50, 6);
    await waitFor(() => !!(bots[0].view?.game as any)?.result, 10000, 'reveal');
    expect((bots[0].view!.game as any).seats.every((s: any) => s.hidden !== null)).toBe(true);
  });

  it('a practice round does not change the standings', async () => {
    const before = JSON.stringify(host.view.standings.rows.map((r: any) => [r.playerId, r.total]));
    await host.cmd('draft.new', { gameId: 'turf', presetId: 'tutorial' });
    expect(host.view.draft.presetId).toBe('tutorial');
    expect(host.view.draft.practice).toBe(true);
    await host.cmd('round.start', { begin: true });
    await host.cmd('round.game', { cmd: 'advance' });
    await host.cmd('round.finish');
    await waitFor(() => host.view.current.practice === true && host.view.current.status === 'finished', 10000, 'practice finished');
    expect(JSON.stringify(host.view.standings.rows.map((r: any) => [r.playerId, r.total]))).toBe(before);
  });

  it('restores everything after a server restart, and players reconnect automatically', async () => {
    const standingsBefore = JSON.stringify(host.view.standings);
    const tokenBot = bots[3];
    for (const b of bots) b.disconnect();
    host.disconnect();
    await server.close();

    server = await boot();
    host = new HostClient(server.url, KEY);
    expect((await host.connect()).ok).toBe(true);
    await waitFor(() => !!host.view, 10000, 'host view after restart');
    expect(host.view.players).toHaveLength(15);
    expect(JSON.stringify(host.view.standings)).toBe(standingsBefore);

    tokenBot.opts.url = server.url;
    await tokenBot.connect();
    await waitFor(() => tokenBot.view?.me?.id === tokenBot.playerId, 10000, 'token rejoin after restart');
  });

  it('pauses a live round across a restart instead of losing it', async () => {
    await host.cmd('draft.new', { gameId: 'turf', presetId: 'round1' });
    await host.cmd('round.start', { begin: true });
    await waitFor(() => host.view.current?.status === 'running', 10000, 'running');
    host.disconnect();
    await server.close();
    server = await boot();
    host = new HostClient(server.url, KEY);
    await host.connect();
    await waitFor(() => !!host.view, 10000, 'view');
    expect(host.view.current.status).toBe('paused');
    expect(host.view.notice).toMatch(/paused/i);
    expect((await host.cmd('round.resume')).ok).toBe(true);
    await host.cmd('round.abort');
  });

  it('handles 40 simultaneous players on one map', async () => {
    const crowd: Bot[] = [];
    await Promise.all(
      Array.from({ length: 40 }, async (_, i) => {
        const b = new Bot({ url: server.url, name: `Crowd ${i}`, pin: '4321', strategy: 'random' });
        await b.connect();
        crowd.push(b);
      }),
    );
    await host.cmd('draft.new', { gameId: 'turf', presetId: 'round1' });
    const t0 = Date.now();
    await host.cmd('round.start', { begin: true });
    // the crowd places and locks in; each turn ends as soon as everyone still online is done, or by the host
    for (let i = 0; i < 12 && host.view.current.status !== 'finished'; i++) {
      await sleep(150);
      await host.cmd('round.game', { cmd: 'advance' });
    }
    await waitFor(() => host.view.current.status === 'finished', 10000, 'crowd round finished');
    expect(Object.keys(host.view.current.results).length).toBeGreaterThanOrEqual(40);
    expect(game().history.length).toBeGreaterThanOrEqual(1);
    expect(Date.now() - t0).toBeLessThan(10000);
    for (const b of crowd) b.disconnect();
  });
});
