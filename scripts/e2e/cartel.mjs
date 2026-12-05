// Spread Cartel in real browsers: join through the UI, tutorial round (quote, chat, keyboard,
// reload mid-round), reveal, a scored Standard round, standings on the projector, then a server
// crash that comes back empty and a one-click restore from the host's browser backup.

export async function run(ctx) {
  const { step, shot } = ctx;
  const N = ctx.players;

  const screen = await ctx.openScreen();
  await screen.getByText('Open this on your laptop').waitFor();

  step(`${N} players join through the UI`);
  const players = await ctx.joinPlayers(N);
  await shot(screen, 'screen-1-lobby', false);
  await shot(players[0], 'player-1-lobby');

  step('host logs in and sets up the tutorial round');
  const host = await ctx.openHost();
  await host.getByText(`${N} online / ${N}`).waitFor();
  if (host.url().includes('key=')) throw new Error('host key was left in the URL');
  // several games have a "Tutorial (practice)" preset: click the one on the Spread Cartel card
  const cartelCard = host.locator('.panel .panel').filter({ hasText: 'Collude on wide spreads' });
  await cartelCard.getByRole('button', { name: 'Tutorial (practice)' }).click();
  await host.getByRole('button', { name: /Start round/ }).waitFor();
  await shot(host, 'host-1-draft');
  await host.getByRole('button', { name: /Start round/ }).click();

  step('players quote, chat, and see results');
  const quoteHeading = (p) => p.getByRole('heading', { name: 'Your quote' });
  await Promise.all(players.map((p) => quoteHeading(p).waitFor()));
  await Promise.all(players.map((p, i) => p.locator('.width-buttons button').nth(i % 3 === 0 ? 2 : 3).click()));
  await players[0].getByPlaceholder('Message your group').fill('Everyone hold 4? Undercutters get punished.');
  await players[0].getByRole('button', { name: 'Send' }).click();
  for (let k = 0; k < 3; k++) {
    await host.getByRole('button', { name: /Next period now/ }).click();
    await host.waitForTimeout(300);
  }
  await players[1].keyboard.press('2'); // keyboard shortcut
  await host.getByRole('button', { name: /Next period now/ }).click();
  await players[0].locator('table').getByText('4', { exact: true }).first().waitFor();
  await host.waitForTimeout(500);
  await shot(players[0], 'player-2-in-round');
  await shot(screen, 'screen-2-in-round', false);
  await shot(host, 'host-2-live');

  step('a player reloads mid-round and lands back in the game');
  await players[2].reload();
  await quoteHeading(players[2]).waitFor({ timeout: 10_000 });

  step('host ends the round; everyone sees the reveal');
  await host.getByRole('button', { name: /End round/ }).click();
  await players[0].getByText('The reveal').waitFor();
  await screen.getByText('Round results').waitFor();
  await host.waitForTimeout(400);
  await shot(players[0], 'player-3-reveal');
  await shot(screen, 'screen-3-reveal', false);

  step('a scored Standard round, then standings on the projector');
  await cartelCard.getByRole('button', { name: 'Round 1: Standard' }).click();
  await host.getByRole('button', { name: /Start round/ }).click();
  await Promise.all(players.map((p) => quoteHeading(p).waitFor()));
  await Promise.all(players.map((p, i) => p.locator('.width-buttons button').nth(1 + (i % 4)).click()));
  for (let k = 0; k < 2; k++) {
    await host.getByRole('button', { name: /Next period now/ }).click();
    await host.waitForTimeout(250);
  }
  await shot(players[3], 'player-4-standard');
  await host.getByRole('button', { name: /End round/ }).click();
  await host.getByRole('button', { name: 'Standings' }).click();
  await screen.getByText('Standings').first().waitFor();
  await screen.waitForTimeout(300);
  await shot(screen, 'screen-4-standings', false);
  await host.getByText('Rounds played').waitFor();
  await shot(host, 'host-3-after');

  if (ctx.managed) {
    step('crash: the server dies and comes back EMPTY (as on Render free tier); host restores from the browser backup');
    await host.waitForTimeout(11_000); // let the 10 s browser backup capture the latest round
    await ctx.crashAndRestartEmpty();
    await host.getByRole('button', { name: 'Restore backup' }).waitFor({ timeout: 20_000 });
    await shot(host, 'host-4-restore-banner');
    await host.getByRole('button', { name: 'Restore backup' }).click();
    await host.getByText(`${N} online / ${N}`).waitFor({ timeout: 15_000 });
    // players reconnect by themselves with their saved tokens, no clicks
    await Promise.all(players.map((p) => p.getByRole('button', { name: 'switch' }).waitFor({ timeout: 15_000 })));
    await screen.getByText('Standings').first().waitFor({ timeout: 10_000 });
    if ((await host.locator('text=Round 1: Standard').count()) < 1) throw new Error('restored rounds missing');
    ctx.endOutage();
    step('restore OK: all players back, standings intact');
  }
}
