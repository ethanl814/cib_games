// Throw in real browsers: join through the UI, host edits a setting and starts the tutorial, players
// cross orders through the order-entry UI so real trades happen, owners press Hit/Stand, a player
// reloads mid-hand, a DOM check that nobody's page shows another seat's secret dice, the settlement
// reveal on players and projector, then a scored Block 2 round with an owner shorting their own seat.

export async function run(ctx) {
  const { step, shot } = ctx;
  const N = ctx.players;

  const screen = await ctx.openScreen();
  step(`${N} players join through the UI`);
  const players = await ctx.joinPlayers(N);

  step('host picks the Throw tutorial and edits a setting in the form');
  const host = await ctx.openHost();
  await host.getByText(`${N} online / ${N}`).waitFor();
  const throwCard = host.locator('.panel .panel').filter({ hasText: 'The dice game' });
  await throwCard.getByRole('button', { name: 'Tutorial (practice)' }).click();
  await host.getByText('Next round: Throw').waitFor();
  await host.getByText(/All settings/).click();
  const opening = host.locator('label.field', { hasText: 'Opening trade (s)' }).locator('input');
  await opening.fill('75');
  await opening.press('Enter');
  await host.waitForFunction(() => {
    const el = [...document.querySelectorAll('label.field')].find((l) => l.textContent?.includes('Opening trade (s)'));
    return el?.querySelector('input')?.value === '75';
  });
  await shot(host, 'host-1-draft');
  await host.getByRole('button', { name: /Start round/ }).click();
  await players[0].getByRole('button', { name: "I've read it" }).waitFor();
  await ctx.shot(players[0], 'player-0-briefing');
  await ctx.begin(host);

  step('everyone lands at a table');
  await Promise.all(players.map((p) => p.locator('.throw-seat.mine').waitFor()));
  const info = await Promise.all(
    players.map(async (p) => {
      const head = await p.locator('.throw-head').innerText();
      const table = /Table (\w+)/.exec(head)?.[1];
      const mySeat = Number(await p.locator('.throw-seat.mine').getAttribute('data-seat'));
      return { p, table, mySeat };
    }),
  );
  const byTable = {};
  for (const x of info) (byTable[x.table] ??= []).push(x);
  if (Object.keys(byTable).length !== Math.ceil(N / 5)) throw new Error(`expected ${Math.ceil(N / 5)} tables, got ${Object.keys(byTable).length}`);
  await shot(screen, 'screen-1-trading', false);

  step('players cross orders through the UI: real trades print');
  const [A, B, C] = byTable.A;
  // a seat neither A nor B owns
  const seat = [0, 1, 2, 3, 4].find((s) => s !== A.mySeat && s !== B.mySeat);
  const col = (who, s) => who.p.locator(`.throw-seat[data-seat="${s}"]`);
  // size 5 on both sides (more than the house's 3) guarantees A and B meet whatever the house quotes
  await col(A, seat).getByLabel(`Seat ${seat + 1} price`).fill('55');
  await col(A, seat).getByLabel(`Seat ${seat + 1} quantity`).fill('5');
  await col(A, seat).getByRole('button', { name: 'Bid' }).click();
  await col(B, seat).getByLabel(`Seat ${seat + 1} price`).fill('55');
  await col(B, seat).getByLabel(`Seat ${seat + 1} quantity`).fill('5');
  await col(B, seat).getByRole('button', { name: 'Offer' }).click();
  await A.p.locator('.throw-tape').getByText(/you bought/).first().waitFor();
  await B.p.locator('.throw-tape').getByText(/you sold/).first().waitFor();
  // C lifts the best offer on another seat with the quick button
  const seat2 = [0, 1, 2, 3, 4].find((s) => s !== C.mySeat && s !== seat);
  const buyBtn = col(C, seat2).getByRole('button', { name: /^Buy at \d+$/ });
  if (await buyBtn.isEnabled()) {
    await buyBtn.click();
    await C.p.locator('.throw-tape').getByText(/you bought/).first().waitFor();
  }
  // more quick trades from everyone so books and tapes are busy
  await Promise.all(
    info.map(async (x, i) => {
      const s = (x.mySeat + 1 + (i % 4)) % 5;
      const btn = col(x, s).getByRole('button', { name: i % 2 ? /^Sell at \d+$/ : /^Buy at \d+$/ });
      if (await btn.isEnabled()) await btn.click();
    }),
  );
  await players[0].waitForTimeout(400);
  await shot(players[0], 'player-1-trading', false);

  step('owners can’t short their own seat in the tutorial (UI disables it)');
  const ownSell = col(A, A.mySeat).getByRole('button', { name: /^Sell/ });
  if (await ownSell.isEnabled()) throw new Error('own-seat sell should be disabled when ownShortLimit is 0');

  step('DOM privacy: every player sees their own two secret dice and nobody else’s');
  for (const x of info) {
    const mine = await x.p.locator('.throw-seat.mine .die.secret').count();
    if (mine !== 2) throw new Error(`player should see their own 2 secret dice, saw ${mine}`);
    const leaked = await x.p.locator('.throw-seat:not(.mine) .die.secret').count();
    if (leaked) throw new Error(`player at table ${x.table} sees another seat's secret dice`);
    const backs = await x.p.locator('.throw-seat:not(.mine) .die.hidden').count();
    if (backs !== 8) throw new Error(`expected 8 face-down secret dice on the other 4 seats, saw ${backs}`);
  }
  if (await screen.locator('.die.secret').count()) throw new Error('the projector shows secret dice before the reveal');

  step('decide: owners press Roll or Stop');
  await host.getByRole('button', { name: /Next phase now/ }).click();
  await Promise.all(players.map((p) => p.locator('.throw-decide').waitFor()));
  let pressed = 0;
  for (const [i, x] of info.entries()) {
    const roll = x.p.getByRole('button', { name: 'ROLL', exact: true });
    if (await roll.count()) {
      await x.p.getByText(/Rolling busts you on a \d/).waitFor();
      await x.p.getByRole('button', { name: i % 2 ? 'STOP' : 'ROLL', exact: true }).click();
      await x.p.getByText(/You chose (ROLL|STOP)/).waitFor();
      pressed++;
    }
  }
  if (pressed === 0) throw new Error('no owner was able to decide');
  await shot(players[0], 'player-2-decide', false);

  step('a player reloads mid-hand and lands back at the table');
  await players[3].reload();
  await players[3].locator('.throw-seat.mine').waitFor({ timeout: 10_000 });

  step('advance to the reveal');
  for (let k = 0; k < 10; k++) {
    if (await players[0].locator('.throw-reveal').count()) break;
    await host.getByRole('button', { name: /Next phase now/ }).click();
    await host.waitForTimeout(250);
  }
  await players[0].locator('.throw-reveal').waitFor();
  await screen.locator('.throw-screen-seat.winner').first().waitFor();
  if (await players[0].locator('.throw-seat:not(.mine) .die.hidden').count()) throw new Error('dice still face down after the reveal');
  await host.waitForTimeout(300);
  await shot(players[0], 'player-3-reveal', false);
  await shot(screen, 'screen-2-reveal', false);
  await shot(host, 'host-2-live');

  step('finish the tutorial');
  for (let k = 0; k < 20; k++) {
    if (await host.getByText('Start a round').count()) break;
    const btn = host.getByRole('button', { name: /Next phase now/ });
    if (await btn.count()) await btn.click();
    await host.waitForTimeout(200);
  }
  await screen.getByText('Round over').first().waitFor();
  await players[0].getByText(/you finished #\d+ of \d+ in this round/).waitFor();
  await players[0].getByText('Round over').first().waitFor();
  await shot(screen, 'screen-3-leaderboard', false);

  step('Block 2: an owner shorts their own seat through the UI');
  await host.locator('.panel .panel').filter({ hasText: 'The dice game' }).getByRole('button', { name: 'Block 2: Throwing allowed' }).click();
  await host.getByRole('button', { name: /Start round/ }).click();
  await ctx.begin(host);
  await Promise.all(players.map((p) => p.getByText(/Hand 1\/2/).first().waitFor()));
  const owner = info[0];
  const ownCol = owner.p.locator('.throw-seat.mine');
  const ownSeat = Number(await ownCol.getAttribute('data-seat'));
  await ownCol.getByLabel(`Seat ${ownSeat + 1} price`).fill('30');
  await ownCol.getByRole('button', { name: 'Offer' }).click();
  await owner.p.waitForTimeout(300);
  const err = await owner.p.locator('.banner.bad').count();
  if (err) throw new Error('own-seat offer was rejected in Block 2: ' + (await owner.p.locator('.banner.bad').innerText()));
  await shot(owner.p, 'player-4-block2', false);

  step('the owner sells their own seat into the bid, then sinks it by stopping at once (a throw)');
  const sellOwn = ownCol.getByRole('button', { name: /^Sell at \d+$/ });
  if (await sellOwn.isEnabled()) await sellOwn.click();
  await owner.p.waitForTimeout(300);
  const ownPosText = await ownCol.locator('.throw-ladder .mid').innerText();
  for (let k = 0; k < 12; k++) {
    if (await owner.p.locator('.throw-reveal').count()) break;
    const stop = owner.p.getByRole('button', { name: 'STOP', exact: true });
    if (await stop.count()) await stop.click();
    await host.getByRole('button', { name: /Next phase now/ }).click();
    await host.waitForTimeout(250);
  }
  await owner.p.locator('.throw-reveal').waitFor();
  const revealSeat = owner.p.locator('.throw-reveal-seat').nth(ownSeat);
  const revealText = await revealSeat.innerText();
  const total = Number((revealText.match(/→ (\d+)/) ?? [])[1]);
  const won = (await revealSeat.getAttribute('class')).includes('winner');
  const shortBy = Number((ownPosText.match(/you hold -(\d+)/) ?? [])[1] ?? 0);
  const short = shortBy > 0;
  // stopped at once on its starting total, below the house line, and lost; and short by more than
  // bonus/100 = 3 contracts (only then does throwing pay, so only then is it flagged)
  if (shortBy > 3 && !won && total < 14) {
    // the projector must flag it unmistakably
    await screen.locator('.throw-badge', { hasText: 'THROWN?' }).first().waitFor();
    await owner.p.locator('.throw-badge', { hasText: 'THROWN?' }).first().waitFor();
    await screen.waitForTimeout(200);
    await shot(screen, 'screen-5-thrown', false);
    step('THROWN? badge shown on the projector and the player reveal');
  } else {
    if (short && !won && total < 14 && (await revealSeat.locator('.throw-badge').count())) throw new Error('a short too small to profit from throwing was flagged');
    step(`no flaggable throw this time (short ${shortBy}, total ${total}, won ${won})`);
  }
  for (let k = 0; k < 30; k++) {
    if (await host.getByText('Start a round').count()) break;
    const btn = host.getByRole('button', { name: /Next phase now/ });
    if (await btn.count()) await btn.click();
    await host.waitForTimeout(150);
  }
  await host.getByText('Rounds played').waitFor();
  const scored = await host.locator('text=Throw: Block 2').count();
  if (!scored) throw new Error('Block 2 round missing from history');
  await shot(screen, 'screen-4-after-round', false);
  await shot(host, 'host-3-after');
}
