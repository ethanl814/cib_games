// The Peg over real sockets: a server, a host, a projector and 15 bot players (5 committees of 3).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot, ScreenClient } from '../scripts/botlib.js';
import { sleep, waitFor } from '../scripts/botlib.js';
import { joinBots, screenClient, startTestEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let bots: Bot[];
let screen: ScreenClient;

const host = () => env.host;
const game = () => host().view?.game as any;
const liveEpisode = () => game().episodes.find((e: any) => e.live) ?? game().episodes.at(-1);
const botById = (id: string) => bots.find((b) => b.playerId === id)!;

beforeAll(async () => {
  env = await startTestEnv();
  bots = await joinBots(env.server.url, 15, { strategy: 'mix' });
  screen = await screenClient(env.server.url);
});

afterAll(async () => {
  for (const b of bots ?? []) b.disconnect();
  screen?.disconnect();
  await env?.close();
});

/** Drive one phase forward: wait for bots to act, then end the phase from the host if it hasn't moved. */
async function step(naturalResult = false) {
  const g = game();
  const key = `${g.episode}:${g.round}:${g.phase}`;
  if (g.phase === 'policy') {
    // the committee bot leader drafts and submits on its own
    await waitFor(() => `${game().episode}:${game().round}:${game().phase}` !== key, 2000, 'committee to lock').catch(async () => {
      await host().cmd('round.game', { cmd: 'advance' });
    });
    return;
  }
  if (g.phase === 'attack') {
    await sleep(250); // speculator bots react to the attack view (throttled broadcast)
    await host().cmd('round.game', { cmd: 'advance' });
    return;
  }
  if (g.phase === 'result' && naturalResult) {
    await waitFor(() => `${game().episode}:${game().round}:${game().phase}` !== key, 5000, 'natural clock to end the result phase');
    return;
  }
  await host().cmd('round.game', { cmd: 'advance' });
}

describe('The Peg over sockets with 15 players', () => {
  it('builds 5 committees of 3 and starts one episode per committee', async () => {
    expect((await host().cmd('draft.new', { gameId: 'peg', presetId: 'standard' })).ok).toBe(true);
    // θ >= 0.4 so the bot committee always defends (never devalues in round 1): every episode has attack phases
    expect((await host().cmd('draft.update', { settings: { resultSeconds: 2, revealSeconds: 3, thetaMin: 0.4 } })).ok).toBe(true);
    const lineup = host().view.draft.lineup;
    expect(lineup.groups.map((g: string[]) => g.length)).toEqual([3, 3, 3, 3, 3]);
    expect(host().view.games.find((g: any) => g.id === 'peg').lineupLabel).toBe('Committee');
    expect((await host().cmd('round.start', { begin: true })).ok).toBe(true);
    await waitFor(() => bots.every((b) => (b.view?.game as any)?.type === 'peg'), 3000, 'all bots in the game');
    expect(game().totalEpisodes).toBe(5);
    const roles = bots.map((b) => (b.view!.game as any).role);
    expect(roles.filter((r) => r === 'committee')).toHaveLength(3);
    expect(roles.filter((r) => r === 'speculator')).toHaveLength(12);
  });

  it('plays episode 1 on the bots and the natural clock, keeping θ off speculators and the screen', async () => {
    let checkedAttack = false;
    while (game().episode === 1 && game().status !== 'finished') {
      if (game().phase === 'attack' && !checkedAttack) {
        await sleep(200);
        const ep = liveEpisode();
        const spec = botById(ep.speculators[0].id);
        const v = spec.view!.game as any;
        expect(v.role).toBe('speculator');
        expect(v.committee).toBeNull();
        expect(v.current.theta).toBeNull();
        expect(JSON.stringify(v)).not.toMatch(/"(draft|edits|signals|attacks)"/);
        expect(screen.view.game.current.theta).toBeNull();
        expect(JSON.stringify(screen.view.game)).not.toMatch(/"(draft|edits|signals|attacks)"/);
        const member = botById(ep.committee[0].id).view!.game as any;
        expect(member.committee.theta).toBe(ep.theta);
        checkedAttack = true;
      }
      if (game().phase === 'reveal') {
        expect(screen.view.game.reveal.theta).toBe(liveEpisode().theta);
        expect(screen.view.game.reveal.strip).toHaveLength(12);
        await waitFor(() => game().episode === 2, 6000, 'natural clock to start episode 2');
        break;
      }
      await step(true);
    }
    expect(checkedAttack).toBe(true);
    const ep1 = game().episodes[0];
    expect(ep1.outcome).not.toBeNull();
    expect(ep1.lockedBy === null || ep1.committee.some((m: any) => m.name === ep1.lockedBy)).toBe(true);
  });

  it('survives a speculator dropping and rejoining mid-episode', async () => {
    while (game().phase !== 'attack') await step();
    const ep = liveEpisode();
    const b = botById(ep.speculators[2].id);
    b.disconnect();
    await waitFor(() => host().view.players.find((p: any) => p.id === b.playerId)?.connected === false, 3000, 'host sees disconnect');
    await host().cmd('round.game', { cmd: 'advance' }); // the round resolves without them
    await b.connect();
    await waitFor(() => (b.view?.game as any)?.role === 'speculator', 3000, 'rejoined as speculator');
    expect(b.view!.me!.id).toBe(b.playerId);
    expect((b.view!.game as any).speculator.signal).toBe(ep.speculators.find((s: any) => s.id === b.playerId).signal);
  });

  it('shares one draft between committee members on different sockets', async () => {
    // play on to the next episode's policy phase with its bot leader offline, so humans-style edits happen
    while (game().phase !== 'reveal') await step();
    const next = game().episode; // revealed episode index (1-based); the next committee is episode next+1
    const committee = host().view.current.lineup.groups[next];
    const ids = committee.slice().sort();
    const leader = botById(ids[0]);
    leader.disconnect();
    await host().cmd('round.game', { cmd: 'advance' }); // start the next episode
    await waitFor(() => game().episode === next + 1 && game().phase === 'policy', 3000, 'next episode policy');
    const m2 = botById(ids[1]);
    const m3 = botById(ids[2]);
    await waitFor(() => (m2.view?.game as any)?.committee && (m3.view?.game as any)?.committee, 3000, 'members see console');
    expect((await m2.action({ type: 'draft', rate: 15 })).ok).toBe(true);
    expect((await m3.action({ type: 'draft', reserves: 0.05, statement: 0.1 })).ok).toBe(true);
    await waitFor(() => (m2.view!.game as any).committee.draft.reserves === 0.05, 2000, 'member 2 sees member 3 edit');
    expect((m3.view!.game as any).committee.draft.rate).toBe(15);
    const draft = liveEpisode().draft;
    expect(draft).toEqual({ rate: 15, reserves: 0.05, statement: 0.1 });
    expect(liveEpisode().edits.map((e: any) => e.name)).toEqual([m2.name, m3.name]);
    // speculators can't see the draft before it locks
    const spec = botById(liveEpisode().speculators[0].id);
    expect(JSON.stringify(spec.view!.game)).not.toContain('"draft"');
    expect((await m3.action({ type: 'submit' })).ok).toBe(true);
    await waitFor(() => game().phase === 'attack', 2000, 'locked');
    expect(liveEpisode().lockedBy).toBe(m3.name);
    expect(liveEpisode().statement).not.toBeNull();
    await waitFor(() => (spec.view!.game as any).current.statement !== null, 2000, 'speculators see the statement');
    await leader.connect();
  });

  it('pauses across a server restart mid-episode and resumes', async () => {
    while (game().phase !== 'policy') await step();
    const before = { episode: game().episode, round: game().round };
    await env.restart();
    expect(host().view.current.status).toBe('paused');
    expect(host().view.notice).toMatch(/paused/i);
    for (const b of bots) {
      b.disconnect();
      b.opts.url = env.server.url;
    }
    await Promise.all(bots.map((b) => b.connect()));
    screen.disconnect();
    screen = await screenClient(env.server.url);
    await waitFor(() => host().view.players.filter((p: any) => p.connected).length === 15, 5000, 'all bots back');
    await waitFor(() => screen.view?.game?.type === 'peg', 3000, 'projector back');
    expect({ episode: game().episode, round: game().round }).toEqual(before);
    expect((await host().cmd('round.resume')).ok).toBe(true);
    expect(host().view.current.status).toBe('running');
  });

  it('computes all 17 views quickly', () => {
    const hub = env.server.hub;
    const sids = hub.sessionIds();
    expect(sids.length).toBeGreaterThanOrEqual(16);
    const standings = hub.standings();
    const t0 = performance.now();
    const N = 50;
    for (let i = 0; i < N; i++) for (const sid of sids) hub.viewFor(sid, standings);
    const ms = (performance.now() - t0) / N;
    console.log(`[peg perf] all ${sids.length} views: ${ms.toFixed(2)} ms per broadcast`);
    expect(ms).toBeLessThan(25);
  });

  it('finishes every episode, scores everyone, and feeds the standings', async () => {
    let guard = 0;
    while (host().view.current.status !== 'finished' && guard++ < 200) await step();
    expect(host().view.current.status).toBe('finished');
    const g = game();
    expect(g.episodes).toHaveLength(5);
    const served: Record<string, number> = {};
    for (const ep of g.episodes) for (const m of ep.committee) served[m.id] = (served[m.id] ?? 0) + 1;
    expect(Object.keys(served)).toHaveLength(15);
    expect(Object.values(served).every((n) => n === 1)).toBe(true);
    const results = host().view.current.results;
    expect(Object.keys(results)).toHaveLength(15);
    const st = host().view.standings;
    expect(st.games.map((x: any) => x.gameId)).toContain('peg');
    const pts = st.rows.map((r: any) => r.perGame.peg?.rankPoints);
    expect(pts.every((p: any) => typeof p === 'number')).toBe(true);
    // the ranking stays with the host: the projector gets none, each player only their own line
    await waitFor(() => screen.view?.game?.status === 'finished', 2000, 'screen sees the end');
    expect('final' in screen.view.game).toBe(false);
    await waitFor(() => bots.every((b) => (b.view?.game as any)?.final), 3000, 'every player sees their result');
    for (const b of bots) {
      const f = (b.view!.game as any).final;
      expect(f.id).toBe(b.playerId);
      expect(f.of).toBe(15);
      expect(f.rank).toBe(1 + Object.values(results as Record<string, { score: number }>).filter((r) => r.score > results[b.playerId!].score + 1e-9).length);
    }
    // Expected rejections: phase moved on (locked/closed/paused) or requests cut off by the deliberate restart.
    for (const b of bots) expect(b.actionErrors.filter((e) => !/locked|closed|paused|already|timeout|not connected/i.test(e))).toEqual([]);
  });
});
