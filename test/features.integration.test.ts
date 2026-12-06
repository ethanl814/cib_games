// Chat privacy, latency grace + clock sync, host practice bots, and auto-restore support.
import { io } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Bot } from '../scripts/botlib.js';
import { sleep, waitFor } from '../scripts/botlib.js';
import { joinBots, startTestEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
let bots: Bot[] = [];

beforeAll(async () => {
  env = await startTestEnv({ tickMs: 50 });
  bots = await joinBots(env.server.url, 6, { strategy: 'idle' });
});

afterAll(async () => {
  for (const b of bots) b.disconnect();
  await env?.close();
});

const chatOf = (b: Bot) => (b.view as any).chat;

describe('chat', () => {
  it('room messages reach everyone; private messages only the two people (and the host)', async () => {
    const [a, b, c] = bots;
    expect((await a.emit('chat', { to: 'room', text: 'hello room' })).ok).toBe(true);
    await sleep(700); // chat rate limit
    expect((await a.emit('chat', { to: b.playerId, text: 'just between us' })).ok).toBe(true);
    await waitFor(() => bots.every((x) => chatOf(x)?.room.some((m: any) => m.text === 'hello room')), 3000, 'room message everywhere');
    await waitFor(() => chatOf(b).threads.some((t: any) => t.messages.some((m: any) => m.text === 'just between us')), 3000, 'dm delivered');
    expect(chatOf(a).threads[0].withId).toBe(b.playerId);
    for (const x of [c, ...bots.slice(3)]) expect(JSON.stringify(x.view)).not.toContain('just between us');
    // the host sees everything
    expect(JSON.stringify(env.host.view.chat)).toContain('just between us');
    expect(env.host.view.chat.dms[0].a === a.name || env.host.view.chat.dms[0].b === a.name).toBe(true);
  });

  it('enforces length, rate and the host switches', async () => {
    const [a, b] = bots;
    await sleep(600);
    expect((await a.emit('chat', { to: 'room', text: '   ' })).ok).toBe(false);
    await a.emit('chat', { to: 'room', text: 'x'.repeat(1000) });
    await waitFor(() => chatOf(a).room.some((m: any) => m.text.length === 300), 3000, 'trimmed to 300');
    expect((await a.emit('chat', { to: 'room', text: 'too fast' })).error).toMatch(/slow/i);
    await env.host.cmd('chat.settings', { dms: false });
    await sleep(600);
    expect((await a.emit('chat', { to: b.playerId, text: 'secret' })).ok).toBe(false);
    expect((await a.emit('chat', { to: 'room', text: 'room still works' })).ok).toBe(true);
    await env.host.cmd('chat.settings', { enabled: false });
    await sleep(600);
    expect((await a.emit('chat', { to: 'room', text: 'off' })).ok).toBe(false);
    await env.host.cmd('chat.settings', { enabled: true, dms: true });
    expect((await env.host.cmd('chat.announce', { text: 'Round 2 in one minute' })).ok).toBe(true);
    await waitFor(() => bots.every((x) => chatOf(x)?.room.some((m: any) => m.announce && m.text === 'Round 2 in one minute')), 3000, 'announcement');
  });

  it('keeps chat across a server restart', async () => {
    await env.restart();
    await waitFor(() => bots.every((b) => b.view?.me?.id === b.playerId), 10000, 'bots back');
    expect(chatOf(bots[0]).room.some((m: any) => m.text === 'hello room')).toBe(true);
    expect(chatOf(bots[1]).threads.some((t: any) => t.messages.some((m: any) => m.text === 'just between us'))).toBe(true);
  });
});

describe('timing', () => {
  it('answers clock-sync pings with the server time', async () => {
    const s = io(env.server.url, { transports: ['websocket'], forceNew: true });
    await new Promise<void>((r) => s.once('connect', () => r()));
    const t0 = Date.now();
    const t = await new Promise<number>((r) => s.emit('time', null, (x: number) => r(x)));
    const t1 = Date.now();
    expect(t).toBeGreaterThanOrEqual(t0 - 5);
    expect(t).toBeLessThanOrEqual(t1 + 5);
    s.disconnect();
  });

  it('counts an action that arrives just after the visible deadline (latency grace)', async () => {
    await env.host.cmd('draft.new', { gameId: 'cartel', presetId: 'standard' });
    await env.host.cmd('draft.update', { settings: { periodSeconds: 3, minPeriods: 3, maxPeriods: 3 } });
    await env.host.cmd('round.start', { begin: true });
    // first period runs 3 s + 5 s bonus; aim for ~120 ms after the deadline players see
    const deadline = (env.host.view.game as any).periodEndsAt as number;
    const target = bots[0];
    await waitFor(() => Date.now() >= deadline + 120, 15000, 'just past the deadline');
    const res = await target.action({ type: 'quote', width: 7 });
    expect(res.ok).toBe(true);
    await waitFor(() => (env.host.view.game as any).resolved >= 1, 5000, 'period 1 resolved');
    const p1 = (env.host.view.game as any).groups.flatMap((g: any) => g.periods).find((p: any) => p.period === 1 && p.widths[target.playerId!] !== undefined);
    expect(p1.widths[target.playerId!]).toBe(7);
    await env.host.cmd('round.abort');
  });
});

describe('practice bots from the host page', () => {
  it('adds bots that play, then removes them', async () => {
    const before = env.host.view.players.length;
    const res = await env.host.emit('bots', { cmd: 'add', n: 5 });
    expect(res.ok).toBe(true);
    await waitFor(() => env.host.view.players.filter((p: any) => p.bot).length === 5, 10000, 'five bots listed');
    expect(env.host.view.players.length).toBe(before + 5);
    // bots play a quick Throw round alongside the test players
    await env.host.cmd('draft.new', { gameId: 'throw', presetId: 'tutorial' });
    await env.host.cmd('draft.update', { settings: { hands: 1 } });
    expect((await env.host.cmd('round.start', { begin: true })).ok).toBe(true);
    for (let i = 0; i < 40 && env.host.view.current.status !== 'finished'; i++) {
      await sleep(120);
      await env.host.cmd('round.game', { cmd: 'advance' });
    }
    expect(env.host.view.current.status).toBe('finished');
    const botIds = env.host.view.players.filter((p: any) => p.bot).map((p: any) => p.id);
    for (const id of botIds) expect(env.host.view.current.results[id]).toBeDefined();
    // removing is refused during a live round, fine between rounds
    expect((await env.host.emit('bots', { cmd: 'remove' })).ok).toBe(true);
    await waitFor(() => env.host.view.players.filter((p: any) => p.bot).length === 0, 5000, 'bots gone');
    expect(env.host.view.players.length).toBe(before);
    // a non-host can't add bots
    expect((await bots[0].emit('bots', { cmd: 'add', n: 3 })).ok).toBe(false);
  });

  it('reports an empty event as fresh-from-boot only until something is loaded, and a reset as a reset', async () => {
    expect(env.host.view.emptyReason).toBeNull(); // not empty
    expect((await env.host.cmd('event.reset', { confirm: 'RESET' })).ok).toBe(true);
    expect(env.host.view.isEmpty).toBe(true);
    expect(env.host.view.emptyReason).toBe('reset');
  });
});

describe('briefing before a round', () => {
  it('holds the clock, refuses moves, tracks who has read the rules, and starts on Begin play', async () => {
    const host = env.host;
    await host.cmd('event.reset', { confirm: 'RESET' });
    const fresh = await joinBots(env.server.url, 4, { prefix: 'Reader', strategy: 'idle' });
    expect((await host.cmd('draft.new', { gameId: 'cartel', presetId: 'standard' })).ok).toBe(true);
    expect((await host.cmd('round.start')).ok).toBe(true);
    expect(host.view.current.status).toBe('briefing');
    // the game exists (players get their group for the briefing) but its clock is held
    await waitFor(() => fresh.every((b) => b.view?.round?.status === 'briefing' && (b.view?.game as any)?.group), 5000, 'briefing reaches players');
    expect((host.view.game as any).periodEndsAt).toBeNull();
    // moves are refused until the host begins; skipping ahead is refused too
    const refused = await fresh[0].emit('action', { roundId: host.view.current.id, action: { type: 'quote', width: 3 } });
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(/host says go/i);
    expect((await host.cmd('round.game', { cmd: 'advance' })).ok).toBe(false);
    // bots press "I've read it"
    await waitFor(() => host.view.current.ready.length === 4, 5000, 'all ready');
    expect(fresh.every((b) => b.view!.ready)).toBe(true);
    await sleep(2000); // reading time must not eat into the round
    const before = Date.now();
    expect((await host.cmd('round.begin')).ok).toBe(true);
    expect(host.view.current.status).toBe('running');
    const endsAt = (host.view.game as any).periodEndsAt as number;
    // the first period gets its full length from Begin (15 s + 5 s first-period bonus)
    expect(endsAt - before).toBeGreaterThan(19_000);
    expect((await fresh[0].action({ type: 'quote', width: 3 })).ok).toBe(true);
    await host.cmd('round.abort');
    for (const b of fresh) b.disconnect();
  });

  it('cancels instead of scoring when a round is ended during its briefing', async () => {
    const host = env.host;
    await host.cmd('draft.new', { gameId: 'peg', presetId: 'tutorial' });
    await host.cmd('round.start');
    expect(host.view.current.status).toBe('briefing');
    expect((await host.cmd('round.finish')).ok).toBe(true);
    expect(host.view.current.status).toBe('aborted');
    expect(host.view.current.results).toBeNull();
  });
});
