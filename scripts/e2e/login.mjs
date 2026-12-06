// Logins in real browsers: one identity per person all night, whatever happens to their laptop.
// Second device, wrong PIN, name typed differently, cleared storage, host PIN reset, switching
// player, two tabs, phones (iPhone and Android emulation) joining and playing, a late joiner, and
// the sidebar's rules and chat (including private-message privacy).

async function playersOnHost(host) {
  const t = await host.locator('h2', { hasText: 'Players' }).innerText();
  const m = t.match(/(\d+) online \/ (\d+)/);
  return m ? { online: Number(m[1]), total: Number(m[2]) } : null;
}

async function expectPlayers(host, total, what) {
  for (let i = 0; i < 50; i++) {
    const p = await playersOnHost(host);
    if (p && p.total === total) return;
    await host.waitForTimeout(100);
  }
  throw new Error(`${what}: expected ${total} players on the host page, saw ${JSON.stringify(await playersOnHost(host))}`);
}

export async function run(ctx) {
  const { step, shot } = ctx;
  const host = await ctx.openHost();
  await ctx.openScreen();
  const laptop = { width: 1366, height: 820 };

  step('join on laptop A');
  const A = await ctx.newPage(laptop, 'laptopA');
  await A.goto(ctx.base);
  await shot(A, 'login-1-join-form', false);
  if (await ctx.join(A, 'Alex K', '1234')) throw new Error('Alex could not join');
  await expectPlayers(host, 1, 'after Alex joined');

  step('the same person on laptop B with the same name + PIN is the same player');
  const B = await ctx.newPage(laptop, 'laptopB');
  await B.goto(ctx.base);
  if (await ctx.join(B, 'Alex K', '1234')) throw new Error('Alex could not log in on a second laptop');
  await expectPlayers(host, 1, 'second device');

  step('someone else trying that name with another PIN is refused');
  const C = await ctx.newPage(laptop, 'laptopC');
  await C.goto(ctx.base);
  const err = await ctx.join(C, 'alex k', '9999');
  if (!err || !/taken/i.test(err)) throw new Error(`expected a "name taken" error, got ${err}`);
  await shot(C, 'login-2-wrong-pin', false);
  if (await ctx.join(C, 'Priya S', '2222')) throw new Error('Priya could not join');
  await expectPlayers(host, 2, 'Priya joined');

  step('the name typed with different case and spacing finds the same player');
  const D = await ctx.newPage(laptop, 'laptopD');
  await D.goto(ctx.base);
  if (await ctx.join(D, '  ALEX   k ', '1234')) throw new Error('name variation was refused');
  await expectPlayers(host, 2, 'name variation');

  step('cleared browser data: log back in with name + PIN, same player');
  await A.evaluate(() => localStorage.clear());
  await A.reload();
  if (await ctx.join(A, 'Alex K', '1234')) throw new Error('Alex could not log back in');
  await expectPlayers(host, 2, 'after clearing storage');

  step('two tabs in the same browser are the same player, no join needed');
  const A2 = await A.context().newPage();
  await A2.goto(ctx.base);
  await A2.getByRole('button', { name: 'Switch' }).waitFor();
  if (!(await A2.locator('.topbar').innerText()).includes('Alex K')) throw new Error('second tab is not Alex');
  await A2.close();

  step('host resets a forgotten PIN: the old one stops working, the new one works');
  await host.locator('.players-list .p', { hasText: 'Priya S' }).locator('summary').click();
  ctx.answerNextPrompt('5555');
  await host.getByRole('button', { name: 'Reset PIN' }).click();
  await host.waitForTimeout(300);
  const E = await ctx.newPage(laptop, 'laptopE');
  await E.goto(ctx.base);
  if (!(await ctx.join(E, 'Priya S', '2222'))) throw new Error('the old PIN still worked after a reset');
  if (await ctx.join(E, 'Priya S', '5555')) throw new Error('the new PIN did not work');
  // Priya's original laptop stays logged in through the reset
  await C.reload();
  await C.getByRole('button', { name: 'Switch' }).waitFor();
  await expectPlayers(host, 2, 'after PIN reset');

  step('"Switch" on a shared laptop lets a different person join');
  await B.getByRole('button', { name: 'Switch' }).click();
  if (await ctx.join(B, 'Jordan L', '3333')) throw new Error('Jordan could not join on the shared laptop');
  await expectPlayers(host, 3, 'Jordan joined');
  if (!(await A.locator('.topbar').innerText()).includes('Alex K')) throw new Error('Alex lost his login when Jordan switched');

  step('phones join and play: iPhone and Android');
  const iphone = await ctx.newDevicePage('iPhone 13', 'iphone');
  await iphone.goto(ctx.base);
  if (await ctx.join(iphone, 'Mei T', '4444')) throw new Error('iPhone join failed');
  await shot(iphone, 'login-3-iphone-lobby');
  const more = [];
  for (const [i, name] of ['Sam R', 'Diego M'].entries()) {
    const p = await ctx.newPage(laptop, `extra${i}`);
    await p.goto(ctx.base);
    if (await ctx.join(p, name, String(6000 + i))) throw new Error(`${name} could not join`);
    more.push(p);
  }
  await expectPlayers(host, 6, 'six players');
  await host.locator('.ros-step').first().getByRole('button', { name: 'Set up' }).click();
  await host.getByRole('button', { name: /Start round/ }).click();
  // the briefing must read well on a phone too
  await iphone.getByRole('button', { name: "I've read it" }).waitFor();
  await shot(iphone, 'login-3b-iphone-briefing');
  const wideBrief = await ctx.overflow(iphone);
  if (wideBrief.length) throw new Error('iPhone briefing scrolls sideways because of:\n  ' + wideBrief.join('\n  '));
  await iphone.getByRole('button', { name: "I've read it" }).tap();
  await iphone.getByText("You're ready").waitFor();
  await ctx.begin(host);
  await iphone.locator('.throw-seat.mine').waitFor();
  // trade from the phone: take an offer on someone else's seat
  await iphone.locator('.throw-seat:not(.mine)').first().getByRole('button', { name: /^Buy at \d+$/ }).tap();
  await iphone.waitForTimeout(300);
  await shot(iphone, 'login-4-iphone-in-round');
  const wide = await ctx.overflow(iphone);
  if (wide.length) throw new Error('iPhone page scrolls sideways because of:\n  ' + wide.join('\n  '));
  await iphone.reload();
  await iphone.locator('.throw-seat.mine').waitFor({ timeout: 10_000 });

  step('an Android phone joining mid-round waits for the next one; the host adds them');
  const pixel = await ctx.newDevicePage('Pixel 7', 'pixel');
  await pixel.goto(ctx.base);
  if (await ctx.join(pixel, 'Tara N', '7777')) throw new Error('Android join failed');
  await pixel.getByText(/running without you/).waitFor();
  await host.getByRole('button', { name: /End round/ }).click();
  await host.locator('.ros-step').nth(1).getByRole('button', { name: 'Set up' }).click();
  await host.getByText('7 players in').waitFor();
  await host.getByRole('button', { name: /Start round/ }).click();
  await ctx.begin(host);
  await pixel.locator('.throw-seat.mine').waitFor();
  await shot(pixel, 'login-5-android-in-round');

  step('sidebar: rules during the game; chat to everyone and privately');
  await A.getByRole('button', { name: 'Rules', exact: true }).click();
  await A.locator('.sidebar').getByText('Throw').first().waitFor();
  await A.locator('.sidebar').getByText(/two secret dice/).first().waitFor();
  await A.locator('.sidebar').getByText('Your login is your name and PIN').waitFor();
  await shot(A, 'login-6-sidebar-rules', false);
  await A.locator('.sidebar').getByRole('button', { name: /^Chat/ }).click();
  await A.locator('.compose input').fill('Anyone selling Seat 3?');
  await A.locator('.compose').getByRole('button', { name: 'Send' }).click();
  // Jordan (laptop B) messages Alex privately
  await B.getByRole('button', { name: /^Chat/ }).click();
  await B.locator('select.new-dm').selectOption({ label: 'Alex K' });
  await A.waitForTimeout(600);
  await B.locator('.compose input').fill('psst: my seat is weak, sell it');
  await B.locator('.compose').getByRole('button', { name: 'Send' }).click();
  await A.locator('.sidebar .channel', { hasText: 'Jordan L' }).click();
  await A.getByText('psst: my seat is weak, sell it').waitFor();
  await shot(A, 'login-7-sidebar-chat', false);
  // Priya sees the room message but not the private one
  await C.getByRole('button', { name: /^Chat/ }).click();
  await C.getByText('Anyone selling Seat 3?').waitFor();
  if ((await C.locator('body').innerText()).includes('psst')) throw new Error('a private message leaked to a third player');
  // the host can read it
  await host.getByText('Chat', { exact: true }).first().click();
  await host.getByText(/Alex K and Jordan L|Jordan L and Alex K/).first().waitFor();

  step('phones in Turf and The Peg');
  await host.getByRole('button', { name: /End round/ }).click();
  for (const [idx, name, ready] of [
    [4, 'turf', (pg) => pg.locator('.turf-map canvas').first()],
    [7, 'peg', (pg) => pg.getByText(/signal|committee/i).first()],
  ]) {
    await host.locator('.ros-step').nth(idx).getByRole('button', { name: /Set up|Again/ }).click();
    await host.getByRole('button', { name: /Start round/ }).click();
    for (const [label, ph] of [['iphone', iphone], ['android', pixel]]) {
      await ph.getByRole('button', { name: "I've read it" }).waitFor({ timeout: 10_000 });
      await shot(ph, `login-9-${label}-${name}-briefing`);
      const wide = await ctx.overflow(ph);
      if (wide.length) throw new Error(`${label} briefing scrolls sideways in ${name}:\n  ` + wide.join('\n  '));
    }
    await ctx.begin(host);
    for (const [label, ph] of [['iphone', iphone], ['android', pixel]]) {
      await ready(ph).waitFor({ timeout: 10_000 });
      if (name === 'turf') {
        // place a store with a tap on the map
        const c = ph.locator('.turf-map canvas').first();
        const b = await c.boundingBox();
        await c.tap({ position: { x: b.width * (label === 'iphone' ? 0.3 : 0.7), y: b.height * 0.5 } });
        await ph.getByText('Placed.').waitFor();
      }
      await ph.waitForTimeout(400);
      await shot(ph, `login-9-${label}-${name}`);
      const wide = await ctx.overflow(ph);
      if (wide.length) throw new Error(`${label} scrolls sideways in ${name}:\n  ` + wide.join('\n  '));
    }
    await host.getByRole('button', { name: /End round/ }).click();
    await host.waitForTimeout(300);
  }

  step('everyone still has exactly one identity');
  await expectPlayers(host, 7, 'end of login checks');
  await shot(host, 'login-8-host', true);
}
