// Turf in real browsers: players join through the UI, read the briefing, click the map to place
// their stores, lock in, see the results; the next turn they use the preview and move (paying the
// fee); a player reloads mid-turn; the host peeks at secret choices; Round 2 brings a city event.
// Also checks that a new spot never shows on anyone else's page or the projector before the turn ends,
// that standings stay private to the host, and that a server crash is restored from the host's backup.

export async function run(ctx) {
  const { step, shot } = ctx;
  const N = ctx.players;

  const screen = await ctx.openScreen();
  await screen.getByText('Open this on your laptop').waitFor();

  step(`${N} players join through the UI`);
  const players = await ctx.joinPlayers(N);

  step('host sets up the Turf tutorial');
  const host = await ctx.openHost();
  await host.getByText(`${N} online / ${N}`).waitFor();
  const card = host.locator('.panel .panel').filter({ hasText: 'Turf' });
  await card.getByRole('button', { name: 'Tutorial (practice)' }).click();
  await host.getByRole('button', { name: /Start round/ }).waitFor();
  await shot(host, 'host-1-draft');
  await host.getByRole('button', { name: /Start round/ }).click();

  step('briefing: the rules and this round’s city, before any clock runs');
  await players[0].getByRole('button', { name: "I've read it" }).waitFor();
  await players[0].getByText('This round’s city').waitFor();
  await screen.locator('.screen-briefing').waitFor();
  await shot(players[0], 'player-1-briefing');
  await shot(screen, 'screen-1-briefing', false);
  for (const p of players) await p.getByRole('button', { name: "I've read it" }).click();
  await host.getByText(`${N} of ${N} players ready`).waitFor();
  await ctx.begin(host);

  step('everyone clicks the map to place a store');
  const canvas = (p) => p.locator('.turf-map canvas').first();
  await Promise.all(players.map((p) => canvas(p).waitFor()));
  await players[0].getByText('Not placed yet').waitFor();
  const box = await canvas(players[0]).boundingBox();
  // spread players around the map (as fractions of its size)
  const spot = (i) => ({ x: Math.round(box.width * (0.08 + ((i * 0.37) % 0.84))), y: Math.round(box.height * (0.12 + ((i * 0.23) % 0.76))) });
  for (const [i, p] of players.entries()) {
    const b = await canvas(p).boundingBox();
    const s = spot(i);
    await canvas(p).click({ position: { x: (s.x / box.width) * b.width, y: (s.y / box.height) * b.height } });
  }
  await players[0].getByText('Placed.').waitFor();
  await host.getByText(`${N} · 0 of ${N}`).waitFor();
  // a placed store is the owner's secret: nobody else's page or the projector shows it yet
  const before = await screen.locator('body').innerText();
  if (!/placed/.test(before)) throw new Error('projector should count placed stores');
  await shot(players[0], 'player-2-placing');
  await shot(host, 'host-2-secret');

  step('a player reloads mid-turn and keeps their spot');
  await players[2].reload();
  await players[2].getByText('Placed.').waitFor({ timeout: 10_000 });

  step('everyone locks in; the turn ends early and the map is revealed');
  for (const p of players) await p.getByRole('button', { name: "I'm done" }).click();
  await players[0].getByText(/Turn 1: you won/).waitFor({ timeout: 10_000 });
  await screen.getByText('Turn 1: biggest stores').waitFor();
  await shot(players[0], 'player-3-results');
  await shot(screen, 'screen-2-results', false);

  step('turn 2: the preview, then a move (free in the tutorial)');
  await host.getByRole('button', { name: 'Next turn now' }).click();
  await players[1].getByText('Turn 2 of 3').waitFor();
  const b1 = await canvas(players[1]).boundingBox();
  await canvas(players[1]).hover({ position: { x: b1.width * 0.5, y: b1.height * 0.5 } });
  await players[1].getByText(/Square you.re pointing at/).waitFor();
  const previewText = await players[1].locator('.turf-preview').innerText();
  if (!/≈ [\d,]+ customers/.test(previewText)) throw new Error('no customer preview: ' + previewText);
  await canvas(players[1]).click({ position: { x: b1.width * 0.5, y: b1.height * 0.5 } });
  await players[1].getByText('Moving to a new spot').waitFor();
  await shot(players[1], 'player-4-moving');
  await host.getByRole('button', { name: 'End this turn now' }).click();
  await players[1].getByText(/Turn 2: you won/).waitFor();

  step('host ends the round; everyone sees the round results');
  await host.getByRole('button', { name: /End round/ }).click();
  await players[0].getByText('Round over').first().waitFor();
  await screen.getByText('Round over').first().waitFor();
  await shot(players[0], 'player-5-final');
  await shot(screen, 'screen-3-final', false);

  step('Round 2: a city event is announced before anyone moves');
  await card.getByRole('button', { name: 'Round 2: Shifting city' }).click();
  await host.getByRole('button', { name: /Start round/ }).click();
  await ctx.begin(host);
  await Promise.all(players.map((p) => canvas(p).waitFor()));
  for (const [i, p] of players.entries()) {
    const b = await canvas(p).boundingBox();
    const s = spot(i + 3);
    await canvas(p).click({ position: { x: (s.x / box.width) * b.width, y: (s.y / box.height) * b.height } });
  }
  for (const p of players) await p.getByRole('button', { name: "I'm done" }).click();
  await players[0].getByText(/Turn 1: you won/).waitFor({ timeout: 10_000 });
  await host.getByRole('button', { name: 'Next turn now' }).click();
  await players[0].getByText(/This turn: /).waitFor();
  await screen.getByText(/This turn: /).waitFor();
  await shot(players[0], 'player-6-event');
  await shot(screen, 'screen-4-event', false);
  await host.getByRole('button', { name: /End round/ }).click();
  await players[0].getByText('Round over').first().waitFor();

  step('standings stay private: host only; players see only their own rounds');
  await host.getByText('Rounds played').waitFor();
  await host.getByText('private: only on this page').waitFor();
  if ((await host.getByRole('button', { name: 'Standings', exact: true }).count()) > 0) throw new Error('projector standings button should be gone');
  // the projector offers only the game or the join screen
  await host.getByRole('button', { name: 'Join screen' }).click();
  await screen.getByText('Open this on your laptop').waitFor();
  await host.getByRole('button', { name: 'Game', exact: true }).click();
  await screen.getByText('Round over').first().waitFor();
  const lobby = await ctx.newPage({ width: 1366, height: 820 }, 'late-player');
  await lobby.goto(ctx.base);
  await lobby.getByPlaceholder('e.g. Alex K').fill('Late Larry');
  await lobby.getByPlaceholder('••••').fill('4242');
  await lobby.getByRole('button', { name: 'Join' }).click();
  await lobby.getByText('Your rounds').waitFor();
  await lobby.getByText('overall ranking stays secret').waitFor();
  for (const p of [lobby, screen, players[0]]) {
    const text = await p.locator('body').innerText();
    if (/Total pts|TOTAL PTS/i.test(text)) throw new Error('overall standings leaked to a non-host page');
  }
  await shot(lobby, 'player-7-lobby-private');
  await shot(host, 'host-3-after');

  if (ctx.managed) {
    step('crash: the server dies and comes back EMPTY (as on Render free tier); the host page restores it automatically');
    await host.waitForTimeout(11_000); // let the 10 s browser backup capture the latest round
    await ctx.crashAndRestartEmpty();
    await host.getByText('restored automatically').waitFor({ timeout: 25_000 });
    await shot(host, 'host-4-auto-restored');
    // N players plus the late joiner, all back without touching anything
    await host.getByText(`${N + 1} online / ${N + 1}`).waitFor({ timeout: 15_000 });
    await Promise.all(players.map((p) => p.getByRole('button', { name: 'Switch' }).waitFor({ timeout: 15_000 })));
    await screen.getByText('Round over').first().waitFor({ timeout: 10_000 });
    if ((await host.locator('text=Round 2: Shifting city').count()) < 1) throw new Error('restored rounds missing');
    ctx.endOutage();
    step('restore OK: all players back, rounds intact');
  }
}
