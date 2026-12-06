// The whole night through the host's run-of-show panel, in real browsers: 15 players join, the
// host sets up every step with one click, starts it, fast-forwards it with the game's "Next ... now"
// button, and shows the join screen between games. Checks the projector follows each round, that
// the final standings combine all three games, and that they stay private to the host.

const GAME_TITLES = { throw: 'Throw', turf: 'Turf', peg: 'The Peg' };

export async function run(ctx) {
  const { step, shot } = ctx;
  const N = ctx.players;

  const screen = await ctx.openScreen();
  const players = await ctx.joinPlayers(N);
  const host = await ctx.openHost();
  await host.getByText(`${N} online / ${N}`).waitFor();
  await host.getByText("Tonight's plan").or(host.getByText('Tonight’s plan')).first().waitFor();
  await shot(host, 'host-0-plan');

  const steps = host.locator('.ros-step');
  const total = await steps.count();
  if (total < 9) throw new Error(`expected the 9-step run of show, saw ${total}`);

  let lastGame = null;
  for (let i = 0; i < total; i++) {
    const row = steps.nth(i);
    const title = (await row.locator('b').first().innerText()).trim();
    const gameName = title.split(' · ')[0];
    if (!(await row.evaluate((el) => el.classList.contains('next')))) throw new Error(`step ${i + 1} (${title}) should be marked next`);
    step(`step ${i + 1}/${total}: ${title}`);

    // between games: the join screen on the projector (standings are host-only)
    if (lastGame && lastGame !== gameName) {
      await host.getByRole('button', { name: 'Join screen' }).click();
      await screen.getByText('Open this on your laptop').waitFor();
    }

    await row.getByRole('button', { name: 'Set up' }).click();
    await host.getByRole('button', { name: /Start round/ }).click();
    await ctx.begin(host);
    await host.getByRole('button', { name: /Pause/ }).waitFor();

    // the projector switched back to the game by itself
    await screen.getByText(gameName).first().waitFor({ timeout: 10_000 });
    // a few players act through their own UI, the rest play defaults
    if (gameName === GAME_TITLES.turf) {
      // five players put their stores down by clicking the map
      await Promise.all(
        players.slice(0, 5).map(async (p, k) => {
          const c = p.locator('.turf-map canvas').first();
          await c.waitFor();
          const b = await c.boundingBox();
          await c.click({ position: { x: b.width * (0.15 + 0.17 * k), y: b.height * (0.3 + 0.1 * (k % 3)) } });
        }),
      );
      if (title.includes('Round 1')) {
        await shot(players[0], 'player-turf');
        await shot(host, 'host-1-live-turf');
      }
    } else if (gameName === GAME_TITLES.peg) {
      await players[0].getByText(GAME_TITLES.peg).first().waitFor();
    } else {
      await players[0].getByText('Throw').first().waitFor();
      if (i === 0) {
        await shot(players[0], 'player-throw');
        await shot(host, 'host-1-live-throw');
      }
    }

    // fast-forward until the round ends
    for (let k = 0; k < 400; k++) {
      const skip = host.getByRole('button', { name: /^(Next (phase|turn) now|End this turn now|Finish now)$/ });
      if ((await host.getByRole('button', { name: /Pause|Resume/ }).count()) === 0) break;
      if (await skip.count()) await skip.first().click().catch(() => {});
      await host.waitForTimeout(90);
    }
    if ((await host.getByRole('button', { name: /Pause|Resume/ }).count()) > 0) throw new Error(`${title} did not finish`);
    if (await row.evaluate((el) => !el.classList.contains('done'))) {
      await host.waitForTimeout(300);
      if (await row.evaluate((el) => !el.classList.contains('done'))) throw new Error(`${title} not ticked off`);
    }
    if (title.includes('Throw') && title.includes('Block 2')) await shot(screen, 'screen-throw-reveal', false);
    if (title.includes('Peg') && !title.includes('Tutorial')) await shot(screen, 'screen-peg-final', false);
    lastGame = gameName;
  }

  step('final standings: on the host page only');
  for (const name of Object.values(GAME_TITLES)) {
    await host.getByRole('columnheader', { name: new RegExp(name) }).first().waitFor();
  }
  await host.getByText('private: only on this page').waitFor();
  for (const p of [screen, players[0], players[7]]) {
    const text = await p.locator('body').innerText();
    if (/Total pts/i.test(text)) throw new Error('overall standings leaked to a non-host page');
  }
  await players[3].getByText('Your rounds').waitFor();
  const myRows = await players[3].locator('.my-rounds tbody tr').count();
  if (myRows !== total) throw new Error(`player should see ${total} round results, saw ${myRows}`);
  const plan = await host.locator('.ros summary').innerText();
  if (!plan.includes(`${total}/${total} done`)) throw new Error(`run of show not complete: ${plan}`);
  await shot(screen, 'screen-final', false);
  await shot(host, 'host-2-end-of-night');
  await shot(players[3], 'player-end-of-night');
}
