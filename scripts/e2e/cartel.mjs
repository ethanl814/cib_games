// Spread Cartel in real browsers: join through the UI, tutorial round (quote, chat, keyboard,
// reload mid-round), reveal, a scored Standard round, private standings, then a server
// crash that comes back empty and is restored automatically from the host's browser backup.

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

  step('the round opens on its rules: players read, press ready, the host begins');
  await players[0].getByRole('button', { name: "I've read it" }).waitFor();
  await players[0].getByText('You make a market').or(players[0].getByText('dealers in one stock')).first().waitFor();
  await players[0].getByText(/You're in .*Group|You’re in .*Group/).or(players[0].locator('.briefing-you')).first().waitFor();
  await screen.locator('.screen-briefing').waitFor();
  await shot(players[0], 'player-1b-briefing');
  await shot(screen, 'screen-1b-briefing', false);
  // a move before the start is impossible: the quote buttons aren't even there yet
  if (await players[0].locator('.width-buttons button').count()) throw new Error('quote buttons visible during the briefing');
  for (const p of players.slice(0, Math.ceil(N / 2))) await p.getByRole('button', { name: "I've read it" }).click();
  await players[0].getByText("You're ready").waitFor();
  await host.getByText(`${Math.ceil(N / 2)} of ${N} players ready`).waitFor();
  await shot(host, 'host-1b-briefing');
  await ctx.begin(host);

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

  step('a scored Standard round; standings stay private to the host');
  await cartelCard.getByRole('button', { name: 'Round 1: Standard' }).click();
  await host.getByRole('button', { name: /Start round/ }).click();
  await ctx.begin(host);
  await Promise.all(players.map((p) => quoteHeading(p).waitFor()));
  await Promise.all(players.map((p, i) => p.locator('.width-buttons button').nth(1 + (i % 4)).click()));
  for (let k = 0; k < 2; k++) {
    await host.getByRole('button', { name: /Next period now/ }).click();
    await host.waitForTimeout(250);
  }
  await shot(players[3], 'player-4-standard');
  await host.getByRole('button', { name: /End round/ }).click();
  await host.getByText('Rounds played').waitFor();
  await host.getByText('private: only on this page').waitFor();
  if ((await host.getByRole('button', { name: 'Standings', exact: true }).count()) > 0) throw new Error('projector standings button should be gone');
  // the projector offers only the game or the join screen
  await host.getByRole('button', { name: 'Join screen' }).click();
  await screen.getByText('Open this on your laptop').waitFor();
  await host.getByRole('button', { name: 'Game', exact: true }).click();
  await screen.getByText('Round results').waitFor();
  // a player's lobby shows their own per-round results, never an overall ranking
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
  await shot(lobby, 'player-5-lobby-private');
  await shot(screen, 'screen-4-after-round', false);
  await shot(host, 'host-3-after');

  if (ctx.managed) {
    step('crash: the server dies and comes back EMPTY (as on Render free tier); the host page restores it automatically');
    await host.waitForTimeout(11_000); // let the 10 s browser backup capture the latest round
    await ctx.crashAndRestartEmpty();
    await host.getByText('restored automatically').waitFor({ timeout: 25_000 });
    await shot(host, 'host-4-auto-restored');
    // N players plus the late joiner from the privacy check, all back without touching anything
    await host.getByText(`${N + 1} online / ${N + 1}`).waitFor({ timeout: 15_000 });
    await Promise.all(players.map((p) => p.getByRole('button', { name: 'Switch' }).waitFor({ timeout: 15_000 })));
    await screen.getByText('Round results').waitFor({ timeout: 10_000 });
    if ((await host.locator('text=Round 1: Standard').count()) < 1) throw new Error('restored rounds missing');
    ctx.endOutage();
    step('restore OK: all players back, standings intact');
  }
}
