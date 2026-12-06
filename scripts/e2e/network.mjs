// Latency and joining on real networks: some players reach the server directly, some through a
// slow link (~150 ms each way) and some through a terrible one (~450 ms each way, ~1 s round trip),
// via small TCP proxies that delay every byte (WebSocket traffic included) and can cut a player off
// like a Wi-Fi drop. Checks: everyone can join and read the briefing; every laptop's clock agrees with
// the server's; a move made just before the bell still counts; a dropped player comes back with their
// state; a late joiner waits for the next round and then plays; one person on two devices sees the
// same thing on both; trading works on the terrible link.

import { createServer, connect } from 'node:net';
import { io } from 'socket.io-client';

/** A TCP proxy to the game server that delays each direction by `delay` ± `jitter` ms (order kept). */
async function makeLink(targetPort, delay, jitter) {
  const conns = new Set();
  let down = false;
  const server = createServer((client) => {
    if (down) return client.destroy();
    const upstream = connect(targetPort, '127.0.0.1');
    conns.add(client);
    conns.add(upstream);
    // one queue and one timer per direction, so bytes always arrive in order (like TCP)
    const pipe = (from, to) => {
      const queue = [];
      let timer = null;
      let last = 0;
      const flush = () => {
        timer = null;
        while (queue.length && queue[0].at <= Date.now()) {
          const { chunk } = queue.shift();
          if (!to.destroyed) to.write(chunk);
        }
        if (queue.length) timer = setTimeout(flush, queue[0].at - Date.now());
      };
      from.on('data', (chunk) => {
        last = Math.max(last, Date.now() + delay + Math.random() * jitter);
        queue.push({ at: last, chunk });
        if (!timer) timer = setTimeout(flush, last - Date.now());
      });
    };
    pipe(client, upstream);
    pipe(upstream, client);
    const kill = () => {
      client.destroy();
      upstream.destroy();
      conns.delete(client);
      conns.delete(upstream);
    };
    for (const s of [client, upstream]) {
      s.on('close', kill);
      s.on('error', kill);
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://localhost:${server.address().port}`,
    /** Cut every connection and refuse new ones for `ms`, like walking out of Wi-Fi range. */
    async outage(ms) {
      down = true;
      for (const c of conns) c.destroy();
      await new Promise((r) => setTimeout(r, ms));
      down = false;
    },
    close: () =>
      new Promise((r) => {
        for (const c of conns) c.destroy();
        server.close(r);
      }),
  };
}

/** A plain host connection from Node, to read exact deadlines and results. */
async function hostSocket(base, key) {
  const s = io(base, { transports: ['websocket'], forceNew: true });
  const h = { view: null, socket: s };
  s.on('view', (v) => (h.view = v));
  await new Promise((r) => s.once('connect', r));
  await new Promise((r) => s.emit('hello', { role: 'host', key }, r));
  h.cmd = (cmd, args) => new Promise((r) => s.emit('host', { cmd, args }, r));
  return h;
}

const waitUntil = async (fn, ms, what) => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
};

export async function run(ctx) {
  const { step, shot } = ctx;
  if (!ctx.managed) throw new Error('the network scenario needs its own server (no --url)');
  const port = Number(new URL(ctx.base).port);
  const links = [];
  const people = [
    { name: 'Alex K', link: 'direct' },
    { name: 'Priya S', link: 'direct' },
    { name: 'Jordan L', link: 'direct' },
    { name: 'Mei T', link: 'slow' },
    { name: 'Sam R', link: 'slow' },
    { name: 'Diego M', link: 'slow' },
    { name: 'Hannah W', link: 'awful' },
    { name: 'Omar F', link: 'awful' },
  ];

  step('8 players join: 3 direct, 3 on a slow link (~150 ms each way), 2 on a terrible one (~450 ms each way)');
  const host = await ctx.openHost();
  const hs = await hostSocket(ctx.base, ctx.key);
  for (const [i, p] of people.entries()) {
    let base = ctx.base;
    if (p.link !== 'direct') {
      p.proxy = await makeLink(port, p.link === 'slow' ? 150 : 450, p.link === 'slow' ? 40 : 100);
      links.push(p.proxy);
      base = p.proxy.url;
    }
    p.page = await ctx.newPage({ width: 1366, height: 820 }, `${p.link}-${p.name}`);
    const t0 = Date.now();
    await p.page.goto(base);
    await p.page
      .getByPlaceholder('e.g. Alex K')
      .waitFor({ timeout: 30_000 })
      .catch(async (e) => {
        await shot(p.page, `fail-join-${i}`);
        throw new Error(`${p.name} (${p.link}): the join form never appeared: ${e.message.split('\n')[0]}; page errors: ${ctx.errors.join(' | ')}`);
      });
    const err = await ctx.join(p.page, p.name, String(3000 + i));
    if (err) throw new Error(`${p.name} (${p.link}) could not join: ${err}`);
    p.joinMs = Date.now() - t0;
  }
  step('join times: ' + people.map((p) => `${p.name} ${p.link} ${(p.joinMs / 1000).toFixed(1)} s`).join(', '));
  await host.getByText('8 online / 8').waitFor();

  step('clock sync: every laptop agrees with the server');
  await new Promise((r) => setTimeout(r, 2500)); // let the NTP-style pings finish
  for (const p of people) {
    const q = await p.page.evaluate(() => window.cibClock());
    p.clock = q;
    // all browsers share this machine's clock, so the true offset is 0
    const limit = p.link === 'awful' ? 120 : p.link === 'slow' ? 60 : 30;
    if (Math.abs(q.offsetMs) > limit) throw new Error(`${p.name} (${p.link}) clock is off by ${q.offsetMs} ms (round trip ${q.rttMs} ms)`);
  }
  step('clock error: ' + people.map((p) => `${p.name} ${p.clock.offsetMs} ms (rtt ${p.clock.rttMs})`).join(', '));

  step('Turf: the briefing reaches everyone, all press "I\'ve read it" (even on the terrible link)');
  await hs.cmd('draft.new', { gameId: 'turf', presetId: 'round1' });
  await hs.cmd('draft.update', { settings: { firstTurnSeconds: 20, turnSeconds: 60, revealSeconds: 5 } });
  await host.getByRole('button', { name: /Start round/ }).click();
  for (const p of people) await p.page.getByRole('button', { name: "I've read it" }).click({ timeout: 15_000 });
  await host.getByText('8 of 8 players ready').waitFor({ timeout: 15_000 });
  await ctx.begin(host);
  const canvas = (pg) => pg.locator('.turf-map canvas').first();
  await Promise.all(people.map((p) => canvas(p.page).waitFor({ timeout: 15_000 })));

  step('every screen shows the same countdown');
  await new Promise((r) => setTimeout(r, 1200));
  const clocks = await Promise.all(people.map((p) => p.page.locator('.turf-clock').innerText()));
  const secs = clocks.map((t) => {
    const m = t.match(/(\d+):(\d+)/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  });
  if (Math.max(...secs) - Math.min(...secs) > 1) throw new Error(`countdowns disagree: ${clocks.join(' / ')}`);

  step('everyone places a store; two players wait for the last moment');
  const click = async (pg, fx, fy) => {
    const b = await canvas(pg).boundingBox();
    await canvas(pg).click({ position: { x: b.width * fx, y: b.height * fy } });
  };
  const late = [people[4], people[6]]; // Sam R (slow), Hannah W (terrible)
  for (const [i, p] of people.entries()) if (!late.includes(p)) await click(p.page, 0.1 + 0.11 * i, 0.3 + 0.07 * (i % 4));
  for (const p of people) if (!late.includes(p)) await p.page.getByText('Placed.').waitFor({ timeout: 10_000 });
  await waitUntil(() => hs.view?.game?.phaseEndsAt, 5000, 'deadline known');
  const deadline = hs.view.game.phaseEndsAt;
  const pidOf = (name) => hs.view.players.find((x) => x.name === name).id;
  // slow link: click 150 ms before the bell; terrible link: 700 ms before (it takes ~450 ms to arrive)
  const at = (ms) => new Promise((r) => setTimeout(r, Math.max(0, deadline - ms - Date.now())));
  await Promise.all([at(150).then(() => click(late[0].page, 0.85, 0.75)), at(700).then(() => click(late[1].page, 0.15, 0.85))]);
  await waitUntil(() => (hs.view?.game?.history?.length ?? 0) >= 1, 10_000, 'turn 1 scored');
  const t1 = hs.view.game.history[0];
  for (const p of late) {
    if (!t1.stores[pidOf(p.name)]) throw new Error(`${p.name}'s last-moment move (${p.link} link) did not count`);
  }
  step('last-moment moves counted on the slow link (sent 150 ms before the bell) and the terrible one (700 ms before)');
  await shot(people[6].page, 'awful-link-results');

  step('Wi-Fi drop: Sam R loses the connection for 6 s mid-turn, comes back with his store');
  await hs.cmd('round.game', { cmd: 'advance' }); // results -> turn 2
  await people[4].page.getByText('Turn 2 of 4').waitFor({ timeout: 10_000 });
  ctx.beginOutage();
  const drop = people[4].proxy.outage(6000);
  await people[4].page.getByText(/reconnecting|Connecting/).waitFor({ timeout: 5000 });
  await shot(people[4].page, 'wifi-drop');
  // a click while offline is refused with a clear message (the page still shows the last view)
  await click(people[4].page, 0.5, 0.5);
  await people[4].page.getByText(/offline for a moment/).waitFor({ timeout: 5000 });
  await drop;
  // back online by itself (the reconnecting banner goes away), with the same store
  await people[4].page.locator('.conn-banner').waitFor({ state: 'detached', timeout: 15_000 });
  await people[4].page.getByText('Staying where you were').waitFor({ timeout: 15_000 });
  ctx.endOutage();
  if (hs.view.game.phase !== 'place') throw new Error(`turn 2 should still be open (phase ${hs.view.game.phase})`);
  await click(people[4].page, 0.5, 0.5);
  await people[4].page
    .getByText('Moving to a new spot')
    .waitFor({ timeout: 10_000 })
    .catch(async (e) => {
      await shot(people[4].page, 'fail-after-drop');
      throw e;
    });

  step('one person on two devices: Mei T also on a phone; both show the same store');
  const phone = await ctx.newDevicePage('iPhone 13', 'phone-Mei');
  await phone.goto(ctx.base);
  if (await ctx.join(phone, 'Mei T', '3003')) throw new Error('Mei could not log in on her phone');
  await phone.locator('.turf-map canvas').first().waitFor();
  const pb = await phone.locator('.turf-map canvas').first().boundingBox();
  await phone.locator('.turf-map canvas').first().tap({ position: { x: pb.width * 0.6, y: pb.height * 0.2 } });
  await phone.getByText('Moving to a new spot').waitFor();
  await people[3].page.getByText('Moving to a new spot').waitFor({ timeout: 10_000 }); // her laptop, on the slow link
  // still 8 players: a second device is the same person, not a new player
  await host.getByText('8 online / 8').waitFor();

  step('a late joiner on the terrible link waits for the next round, then plays');
  const larryLink = await makeLink(port, 450, 100);
  links.push(larryLink);
  const larry = await ctx.newPage({ width: 1366, height: 820 }, 'awful-Larry');
  await larry.goto(larryLink.url);
  if (await ctx.join(larry, 'Late Larry', '4242')) throw new Error('late joiner could not join');
  await larry.getByText(/running without you/).waitFor({ timeout: 10_000 });
  await host.getByRole('button', { name: /End round/ }).click();
  await hs.cmd('draft.new', { gameId: 'throw', presetId: 'tutorial' });
  await host.getByText('9 players in').waitFor();
  await host.getByRole('button', { name: /Start round/ }).click();
  await larry.getByRole('button', { name: "I've read it" }).click({ timeout: 15_000 });
  await ctx.begin(host);
  await larry.locator('.throw-seat.mine').waitFor({ timeout: 15_000 });

  step('trading over the terrible link');
  const buy = larry.locator('.throw-seat:not(.mine)').first().getByRole('button', { name: /^Buy at \d+$/ });
  await buy.click({ timeout: 10_000 });
  await larry.locator('.throw-tape').getByText(/you bought/).waitFor({ timeout: 10_000 });
  await shot(larry, 'awful-link-trade');

  step('host reads every result; nobody was lost along the way');
  await host.getByRole('button', { name: /End round/ }).click();
  await waitUntil(() => hs.view?.current?.status === 'finished', 10_000, 'throw round finished');
  if (Object.keys(hs.view.current.results).length !== 9) throw new Error(`expected 9 players scored, got ${Object.keys(hs.view.current.results).length}`);
  const turfRound = hs.view.rounds.find((r) => r.gameId === 'turf');
  if (Object.keys(turfRound.results ?? {}).length !== 8) throw new Error('turf round should have scored all 8 players');
  hs.socket.disconnect();
  for (const l of links) await l.close();
}
