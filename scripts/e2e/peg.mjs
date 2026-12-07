// The Peg in real browsers: players join through the UI, the host starts a short Standard round via
// the settings form, the committee (found through the UI) edits one shared draft from two laptops and
// makes a statement, speculators attack, a speculator reloads mid-episode, the episode reveal shows on
// the projector and players' pages, then the round runs to final points. Also checks in the DOM that
// speculators and the projector never show θ during the episode.

export async function run(ctx) {
  const { step, shot } = ctx;
  const N = ctx.players;

  const screen = await ctx.openScreen();
  await screen.getByText('Open this on your laptop').waitFor();

  step(`${N} players join through the UI`);
  const players = await ctx.joinPlayers(N);

  step('host sets up a short Standard round of The Peg');
  const host = await ctx.openHost();
  await host.getByText(`${N} online / ${N}`).waitFor();
  // scope to The Peg's card: other games reuse preset names like "Standard" or "Expert"
  await host.locator('.panel .panel').filter({ hasText: 'The Peg' }).getByRole('button', { name: 'Standard', exact: true }).click();
  await host.getByRole('button', { name: /Start round/ }).waitFor();
  await host.getByText(/All settings/).click();
  const setNum = async (label, value) => {
    const input = host.getByLabel(label);
    await input.fill(String(value));
    await input.press('Enter');
    await host.waitForTimeout(150);
  };
  await setNum('Max episodes', 2);
  await setNum('Rounds per episode', 2);
  await setNum('Policy phase', 60);
  await setNum('Attack phase', 60);
  await setNum('Result display', 4);
  await setNum('End-of-episode reveal', 6);
  await host.getByText('Committee A · 3').or(host.getByText('Committee A · 4')).first().waitFor();
  await shot(host, 'host-1-draft');
  await host.getByRole('button', { name: /Start round/ }).click();
  await players[0].getByRole('button', { name: "I've read it" }).waitFor();
  await ctx.shot(players[0], 'player-0-briefing');
  await ctx.begin(host);

  step('everyone lands in the right console');
  const committeeConsole = (p) => p.locator('.peg-committee');
  const signalCard = (p) => p.locator('.peg-signal');
  await Promise.all(players.map((p) => committeeConsole(p).or(signalCard(p)).first().waitFor()));
  const committee = [];
  const specs = [];
  for (const p of players) ((await committeeConsole(p).count()) > 0 ? committee : specs).push(p);
  if (committee.length < 3 || committee.length > 4) throw new Error(`expected a committee of 3-4, got ${committee.length}`);
  step(`committee of ${committee.length}, ${specs.length} speculators`);
  const thetaText = (await committee[0].locator('.peg-committee .peg-signal-value').innerText()).trim(); // "θ = 0.47"
  if (!/^θ = \d\.\d\d$/.test(thetaText)) throw new Error(`unexpected θ text: ${thetaText}`);

  const assertHidden = async () => {
    for (const p of [...specs.slice(0, 4), screen]) {
      const text = await p.locator('body').innerText();
      if (text.includes('θ = ')) throw new Error('θ visible on a speculator/projector page during the episode');
      if ((await p.locator('.peg-committee').count()) > 0) throw new Error('committee console on a speculator page');
    }
  };
  await assertHidden();

  step('two committee members edit the same draft; a third locks it in');
  await committee[0].getByRole('button', { name: '14%', exact: true }).click();
  await committee[1].getByRole('button', { name: '±0.10', exact: true }).click();
  await committee[1].getByRole('button', { name: '0.05', exact: true }).click();
  await committee[2].locator('.peg-rate', { hasText: '14%' }).waitFor();
  await committee[2].locator('.peg-edits').getByText('statement: ±0.10').waitFor();
  await shot(committee[2], 'committee-1-draft');
  await assertHidden();
  await committee[2].getByRole('button', { name: /Lock in policy/ }).click();

  step('speculators see the policy and attack');
  await Promise.all(specs.map((p) => p.getByText('rate 14% this round').waitFor()));
  await Promise.all(specs.map((p) => p.locator('.peg-statement.issued').first().waitFor()));
  await Promise.all(specs.map((p, i) => p.locator('.peg-attack-buttons button').nth(i % 5).click()));
  await specs[4].locator('.peg-attack-buttons button.sel').waitFor();
  await host.waitForTimeout(300);
  await shot(specs[1], 'speculator-1-attack');
  await shot(screen, 'screen-1-attack', false);
  await assertHidden();

  step('a speculator reloads mid-episode and keeps their signal and attack');
  const before = await specs[3].locator('.peg-signal-value').innerText();
  await specs[3].reload();
  await signalCard(specs[3]).waitFor({ timeout: 10_000 });
  if ((await specs[3].locator('.peg-signal-value').innerText()) !== before) throw new Error('signal changed after reload');
  await specs[3].locator('.peg-attack-buttons button').nth(3).locator('xpath=self::*[contains(@class,"sel")]').waitFor();

  step('host ends the attack window; round 2; then the episode reveal');
  await host.getByRole('button', { name: /Next phase now/ }).click(); // resolve round 1
  await screen.locator('.peg-bars text', { hasText: '%' }).first().waitFor();
  await host.waitForTimeout(300);
  await host.getByRole('button', { name: /Next phase now/ }).click(); // result -> round 2 policy (or reveal if broken)
  await host.waitForTimeout(300);
  for (let i = 0; i < 6; i++) {
    if ((await screen.getByText('The true strength was').count()) > 0) break;
    await host.getByRole('button', { name: /Next phase now/ }).click();
    await host.waitForTimeout(400);
  }
  await screen.getByText('The true strength was').waitFor();
  await specs[0].getByText('The true strength was').waitFor();
  const revealed = (await screen.locator('.peg-reveal-theta').innerText()).trim();
  if (revealed !== thetaText) throw new Error(`projector revealed ${revealed}, committee saw ${thetaText}`);
  await host.waitForTimeout(400);
  await shot(screen, 'screen-2-reveal', false);
  await shot(specs[0], 'speculator-2-reveal');

  step('episode 2 with a new committee, then the end of the round (results private to each player)');
  await host.getByRole('button', { name: /Next phase now/ }).click(); // reveal -> episode 2
  await Promise.all(players.map((p) => p.getByText('Episode 2/2').waitFor()));
  const committee2 = [];
  for (const p of players) if ((await committeeConsole(p).count()) > 0) committee2.push(p);
  if (committee2.some((p) => committee.includes(p))) throw new Error('a committee member served twice');
  await shot(committee2[0], 'committee-2-console');
  await shot(host, 'host-2-live');
  for (let i = 0; i < 12; i++) {
    if ((await screen.getByText('Round over').count()) > 0) break;
    await host.getByRole('button', { name: /Next phase now/ }).click();
    await host.waitForTimeout(350);
  }
  await screen.getByText('Round over').first().waitFor();
  await players[0].getByText('Round over').first().waitFor();
  await players[0].getByText(/You finished #\d+ of \d+/).waitFor();
  // nobody else's result on a player's page or the projector
  for (const p of [screen, players[0]]) if ((await p.locator('table', { hasText: 'Speculating' }).count()) > 0) throw new Error('a full results table is visible to players');
  await host.waitForTimeout(400);
  await shot(screen, 'screen-3-final', false);
  await shot(players[0], 'player-3-final');
  await host.getByText('Rounds played').waitFor();
  await shot(host, 'host-3-after');
}
