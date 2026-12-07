// Turf over real sockets: a server, a host, a projector and 15 bot players on one map.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot, ScreenClient } from '../scripts/botlib.js';
import { sleep, waitFor } from '../scripts/botlib.js';
import { joinBots, screenClient, startTestEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let bots: Bot[];
let screen: ScreenClient;

const host = () => env.host;
const game = () => host().view?.game as any;
const bg = (b: Bot) => b.view?.game as any;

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

describe('Turf over sockets with 15 players', () => {
  it('puts everyone on one map, opens on the briefing, and starts on Begin play', async () => {
    expect((await host().cmd('draft.new', { gameId: 'turf', presetId: 'round2' })).ok).toBe(true);
    const lineup = host().view.draft.lineup;
    expect(lineup.groups).toHaveLength(1);
    expect(lineup.groups[0]).toHaveLength(15);
    expect((await host().cmd('round.start')).ok).toBe(true);
    expect(host().view.current.status).toBe('briefing');
    // bots read the rules and press ready; nobody can place yet
    await waitFor(() => host().view.current.ready.length === 15, 5000, 'everyone ready');
    expect((await bots[0].action({ type: 'place', x: 3, y: 3 })).error).toMatch(/host says go/i);
    expect((await host().cmd('round.begin')).ok).toBe(true);
    await waitFor(() => bots.every((b) => bg(b)?.type === 'turf' && bg(b)?.canPlace), 3000, 'all bots can place');
    // fair share scales with the room: 800 customers per player
    expect(game().map.total).toBeGreaterThan(15 * 800 - 50);
    expect(game().map.total).toBeLessThan(15 * 800 + 50);
  });

  it('plays a turn: everyone places in secret, locks in, and the turn ends early', async () => {
    // bots place and press "I'm done"; when all 15 have, the turn ends without waiting for the clock
    await waitFor(() => game().phase === 'reveal', 6000, 'turn 1 to end early');
    const t1 = game().lastTurn;
    expect(t1.turn).toBe(1);
    expect(t1.rows).toHaveLength(15);
    const won = t1.rows.reduce((a: number, r: any) => a + r.customers, 0);
    expect(Math.abs(won - game().map.total)).toBeLessThan(5);
    // every player sees every store now, and the projector too
    await waitFor(() => bots.every((b) => bg(b)?.last?.filter(Boolean).length === 15), 3000, 'stores public after the turn');
    expect(screen.view.game.last.filter(Boolean)).toHaveLength(15);
  });

  it('keeps this turn’s new spots secret until it ends, then charges anyone who moved', async () => {
    await host().cmd('round.game', { cmd: 'advance' }); // results → turn 2
    await waitFor(() => game().turn === 2 && game().phase === 'place', 3000, 'turn 2');
    // turn 2 has a city event, announced to everyone before they move
    expect(game().event).not.toBeNull();
    await waitFor(() => bots.every((b) => bg(b)?.event?.spot === game().event.spot), 3000, 'event announced');
    expect(screen.view.game.event.text).toMatch(/customers/);
    // a store placed now doesn't show up anywhere except to its owner and the host
    const spy = bots[1];
    const mover = bots[0];
    // let the bot make its own move first, then move it to the corner ourselves and lock in again
    await waitFor(() => bg(mover)?.myLocked === true, 5000, 'mover bot done');
    await mover.action({ type: 'place', x: 0, y: 0 });
    await sleep(250);
    expect(bg(mover).myPos).toEqual({ x: 0, y: 0 });
    const players = bg(spy).players as { id: string }[];
    const moverIdx = players.findIndex((p) => p.id === mover.playerId);
    expect(bg(spy).last[moverIdx]).not.toEqual({ x: 0, y: 0, size: 'kiosk' });
    expect(JSON.stringify(screen.view.game.last)).not.toContain('{"x":0,"y":0');
    expect(game().current[moverIdx].pos).toEqual({ x: 0, y: 0 });
    expect((await mover.action({ type: 'lock' })).ok).toBe(true);
    await waitFor(() => game().phase === 'reveal', 6000, 'turn 2 to end');
    const row = game().lastTurn.rows.find((r: any) => r.id === mover.playerId);
    expect(row.moveFee).toBe(100);
  });

  it('survives a restart mid-round and plays to the end, scoring everyone', async () => {
    await env.restart();
    expect(host().view.current.status).toBe('paused');
    await waitFor(() => bots.every((b) => b.view?.me?.id === b.playerId), 8000, 'bots back');
    expect((await host().cmd('round.resume')).ok).toBe(true);
    for (let i = 0; i < 40 && host().view.current.status !== 'finished'; i++) {
      if (game().phase === 'reveal') await host().cmd('round.game', { cmd: 'advance' });
      else await waitFor(() => game().phase !== 'place' || host().view.current.status === 'finished', 6000, 'turn to end').catch(() => host().cmd('round.game', { cmd: 'advance' }));
    }
    expect(host().view.current.status).toBe('finished');
    const res = host().view.current.results;
    expect(Object.keys(res).sort()).toEqual(bots.map((b) => b.playerId).sort());
    expect(game().history).toHaveLength(4);
    expect(game().history[3].weight).toBe(2);
    await waitFor(() => bots.every((b) => bg(b)?.final), 3000, 'everyone sees the final');
    // the ranking stays with the host: each player gets only their own rank, the projector none
    for (const b of bots) {
      expect(Object.keys(bg(b).final).sort()).toEqual(['of', 'rank', 'total']);
      expect(bg(b).final.of).toBe(15);
    }
    expect('leaderboard' in screen.view.game).toBe(false);
    expect(bots.flatMap((b) => b.actionErrors.filter((e) => e.startsWith('bot crashed')))).toEqual([]);
    // standings now include Turf
    expect(host().view.standings.games.map((g: any) => g.gameId)).toContain('turf');
  });
});
