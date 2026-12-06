// End-to-end over real sockets: a server, a host and 15 bot players.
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
const strategies = ['collude', 'grim', 'undercut', 'random'];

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

describe('platform + Spread Cartel over sockets', () => {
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

  it('builds a lineup, runs a round, and keeps hidden information hidden', async () => {
    let r = await host.cmd('draft.new', { gameId: 'cartel', presetId: 'standard' });
    expect(r.ok).toBe(true);
    r = await host.cmd('draft.update', { settings: { minPeriods: 6, maxPeriods: 6, periodSeconds: 60 } });
    expect(r.ok).toBe(true);
    await waitFor(() => host.view?.draft?.settings?.minPeriods === 6, 10000, 'draft update');
    const lineup = host.view.draft.lineup;
    expect(lineup.groups.map((g: string[]) => g.length).sort()).toEqual([3, 4, 4, 4]);

    r = await host.cmd('round.start', { begin: true });
    expect(r.ok).toBe(true);
    await waitFor(() => bots.every((b) => (b.view?.game as any)?.status === 'running'), 10000, 'all bots see the round');

    const v = bots[0].view!.game as any;
    expect(v.type).toBe('cartel');
    expect(v.totalPeriods).toBeNull(); // hidden length
    expect(v.rivalQuotes).toBeNull();
    // A player's game data never mentions players outside their group (standings are public anyway)
    const myGroup = new Set(v.group.members.map((m: any) => m.id));
    const gameJson = JSON.stringify(bots[0].view!.game);
    for (const b of bots) {
      if (!myGroup.has(b.playerId)) expect(gameJson).not.toContain(b.playerId!);
    }
  });

  it('delivers group chat only to the group', async () => {
    const sender = bots[0];
    const res = await sender.action({ type: 'chat', text: 'hold 4 ticks?' });
    expect(res.ok).toBe(true);
    const groupIds = new Set((sender.view!.game as any).group.members.map((m: any) => m.id));
    await sleep(400); // others catch up on the next throttled broadcast
    for (const b of bots) {
      const sees = JSON.stringify((b.view!.game as any).chat).includes('hold 4 ticks?');
      expect(sees).toBe(groupIds.has(b.playerId));
    }
  });

  it('survives a player dropping and rejoining mid-round', async () => {
    const b = bots[5];
    const before = (b.view!.game as any).group.label;
    b.disconnect();
    await waitFor(() => host.view.players.find((p: any) => p.id === b.playerId)?.connected === false, 10000, 'host sees disconnect');
    await host.cmd('round.game', { cmd: 'advance' }); // the game goes on without them
    await b.connect(); // reconnects with its saved token
    await waitFor(() => (b.view?.game as any)?.group?.label === before, 10000, 'rejoined view');
    expect(b.view!.me!.id).toBe(b.playerId);
    expect((b.view!.game as any).resolved).toBeGreaterThanOrEqual(1);
  });

  it('runs on the real clock: pause holds time, resume continues', async () => {
    await host.cmd('round.game', { cmd: 'setPeriodSeconds', args: { seconds: 3 } });
    await host.cmd('round.game', { cmd: 'advance' });
    const p = (host.view.game as any).period;
    await host.cmd('round.pause');
    await sleep(3500);
    expect((host.view.game as any).period).toBe(p);
    await host.cmd('round.resume');
    await waitFor(() => (host.view.game as any).period === p + 1 || host.view.current.status === 'finished', 10000, 'clock advanced the period');
  });

  it('finishes, scores everyone, and reveals the quotes', async () => {
    while (host.view.current.status !== 'finished') {
      await sleep(50); // give bots a moment to quote
      const r = await host.cmd('round.game', { cmd: 'advance' });
      if (!r.ok) break;
      await sleep(30);
    }
    await waitFor(() => host.view.current.status === 'finished', 10000, 'finished');
    const results = host.view.current.results;
    expect(Object.keys(results)).toHaveLength(15);
    const st = host.view.standings;
    expect(st.games.map((g: any) => g.gameId)).toEqual(['cartel']);
    const pts: number[] = st.rows.map((row: any) => row.perGame.cartel.rankPoints);
    // Every group faces the same market draws, so players in different groups can tie exactly,
    // even for first place (tied players share averaged points). So: top > 50, and the top
    // row's points match its rank and tie count.
    const top = st.rows.filter((r: any) => r.perGame.cartel.rank === 1).length;
    expect(Math.max(...pts)).toBeCloseTo((100 * (15 - (1 + top) / 2)) / 14, 6);
    // ties share averaged points, so the average is always exactly 50
    expect(pts.reduce((a, b) => a + b, 0) / pts.length).toBeCloseTo(50, 6);
    await waitFor(() => !!(bots[0].view?.game as any)?.reveal, 10000, 'reveal');
    expect((bots[0].view!.game as any).reveal.periods.length).toBe(6);
  });

  it('a practice round does not change the standings', async () => {
    const before = JSON.stringify(host.view.standings.rows.map((r: any) => [r.playerId, r.total]));
    await host.cmd('draft.new', { gameId: 'cartel', presetId: 'tutorial' });
    expect(host.view.draft.presetId).toBe('tutorial');
    expect(host.view.draft.practice).toBe(true);
    await host.cmd('round.start', { begin: true });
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
    await host.cmd('draft.new', { gameId: 'cartel', presetId: 'standard' });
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

  it('handles 40 simultaneous players', async () => {
    const crowd: Bot[] = [];
    await Promise.all(
      Array.from({ length: 40 }, async (_, i) => {
        const b = new Bot({ url: server.url, name: `Crowd ${i}`, pin: '4321', strategy: 'random' });
        await b.connect();
        crowd.push(b);
      }),
    );
    await host.cmd('draft.new', { gameId: 'cartel', presetId: 'standard' });
    await host.cmd('draft.update', { settings: { minPeriods: 5, maxPeriods: 5 } });
    const t0 = Date.now();
    await host.cmd('round.start', { begin: true });
    for (let i = 0; i < 5; i++) {
      await sleep(60);
      await host.cmd('round.game', { cmd: 'advance' });
    }
    await waitFor(() => host.view.current.status === 'finished', 10000, 'crowd round finished');
    expect(Object.keys(host.view.current.results).length).toBeGreaterThanOrEqual(40);
    expect(Date.now() - t0).toBeLessThan(5000);
    for (const b of crowd) b.disconnect();
  });
});
