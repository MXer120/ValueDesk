/**
 * The Bots section (components/bots/*, bots/routes.ts): the sidebar's Bots group, what Overview shows before a
 * wallet, the executor setup (sign-in, the copy terms with ValueDesk's own first), and a practice market maker
 * from New bot to its own page - start, change settings, the market gate, pause, resume, stop, delete - each one
 * wallet signature ('algo'), nothing else signed; then Explore (every market's estimate, a market's detail, Start
 * bot there) and Savings.
 *
 * Against the dev web the ValueDesk executor is the local one (127.0.0.1:8799): every bot here is a practice
 * run against SoDEX's live book, and nothing reaches SoDEX. Practice bots are off unless the dev web runs with
 * VITE_PRACTICE_BOTS=1 and the dev executor with EXECUTOR_PRACTICE_BOTS=1 (both off in every deployed build).
 * Screenshots of each state land in
 * e2e/ui/.out/bots-*.png (with @phone on a phone) for the design review.
 *
 * The section is in dev builds, the beta channel and VITE_BOTS=1 builds (BOTS_ON): run this against the bots dev
 * web (--web http://localhost:5186, the bots worktree, launch config bots-wt-web). Against a build without it the
 * tab is "coming soon", which the first test checks; the others have nothing to do.
 */
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { PHONE, connectWallet, uiSuite, until } from './harness';
import { toast } from './ticket';
import type { TestWallet } from './wallet';

const h = uiSuite(import.meta.filename);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '.out');
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `bots-${name}${PHONE ? '@phone' : ''}.png`), fullPage: true });

/**
 * Bots > Set up: the bot setup sheet (no executor to pick, no sign-in step of its own) - the terms, worded for
 * bots, whose "Sign and accept" signs in to the executor as well; nothing of the copy setup shows.
 */
async function setUp(page: Page, wallet: TestWallet): Promise<void> {
  const mark = wallet.mark();
  // A new wallet (nothing on record, owner 2026-11-22 "make that shorter"): no sign-in first - the setup's one terms
  // signature accepts ValueDesk's terms and the bot terms together and approves the day key, which then signs the sign-in.
  assert.equal(await page.locator('.bots-setupcard').getByRole('button', { name: 'Sign in', exact: true }).count(), 0, 'a new wallet is not asked to sign in first');
  await page.getByRole('button', { name: 'Set up', exact: true }).first().waitFor({ state: 'visible', timeout: 30_000 });
  await page.getByText(/[1-3] free wallet signatures?, no transaction/).first().waitFor({ state: 'visible', timeout: 10_000 });
  await page.getByRole('button', { name: 'Set up', exact: true }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Bot setup' });
  await sheet.waitFor({ state: 'visible' });
  await page.waitForTimeout(400);
  await shot(page, 'setup-sheet');
  for (const copyWords of [/Sign in to the ValueDesk executor/, /copy trading terms/, /One signature shows it/, /Pick where the copier runs/]) {
    assert.equal(await sheet.getByText(copyWords).count(), 0, `no copy setup wording: ${copyWords}`);
  }
  const step = (t: string) => sheet.getByRole('listitem').filter({ hasText: t });
  // Slim (owner 2026-11-23): the form is open at once, the statements are one list under ONE tick, and one button at
  // the bottom asks for every signature still missing (terms, then fee and key for real orders).
  const cont = step('Accept the terms').getByRole('button', { name: /^Continue$/ });
  if (await cont.count()) await cont.click();
  const tick = sheet.getByRole('checkbox', { name: 'I confirm every statement above' });
  await tick.waitFor({ state: 'visible', timeout: 30_000 });
  assert.equal(await sheet.getByRole('checkbox').count(), 1, 'one tick for every statement');
  for (const s of [/^I agree to the Terms of use/, /^I am 18 or older/, /^I am at least 18/, /^I chose every bot/]) await sheet.getByText(s).first().waitFor({ state: 'visible' });
  assert.equal(await sheet.getByText(/EU and EEA/).count(), 0, 'no copy leverage note in the bot setup');
  const accept = sheet.locator('.cs-actions').getByRole('button', { name: /^(Accept and set up · \d signatures?|Sign and accept the terms)$/ });
  await accept.waitFor({ state: 'visible', timeout: 10_000 });
  assert.ok(await accept.isDisabled(), 'accept waits for the tick');
  const real = /Accept and set up/.test((await accept.textContent()) ?? '');
  if (real) assert.match((await accept.textContent()) ?? '', /· 3 signatures/, 'a new wallet: three signatures in all');
  await tick.check();
  await until(page, () => accept.isEnabled(), 'ticked: accept is on');
  await shot(page, 'setup-terms');
  await accept.click();
  // Signed in by the day key the terms approved (the revoke line shows once signed in).
  await sheet.getByRole('button', { name: 'Revoke every day key' }).waitFor({ state: 'visible', timeout: 30_000 });
  assert.equal(await page.getByRole('dialog', { name: 'Sign the terms to continue' }).count(), 0, 'no separate site terms popup');
  await until(page, async () => !(await sheet.locator('.cs-actions .fx-spin, .cs-actions [aria-busy="true"]').count()), 'the chain settled', 60_000);
  const kinds = wallet.since(mark).filter((r) => r.outcome === 'signed').map((r) => r.kind);
  // The first signature is the terms (both) with the day key; the sign-in was signed by the day key, no popup.
  assert.equal(kinds[0], 'copy-terms');
  assert.ok(!(['copy-sign-in', 'site-terms', 'day-key', 'copy-key'] as const).some((k) => kinds.includes(k)), `no sign-in or site terms popup: ${kinds.join(',')}`);
  await shot(page, 'setup-after-terms');
  if (!real) {
    await sheet.getByText('Ready to run bots').waitFor({ state: 'visible', timeout: 20_000 });
  }
  await sheet.locator('.cs-actions').getByRole('button', { name: /^(Close|Cancel)$/ }).click();
  await sheet.waitFor({ state: 'hidden' });
}

// A build without the section: Bots is a "coming soon" name in the nav and no page (router.ts SOON_TABS).
const comingSoon = async (page: Page) => {
  // On a phone the navbar's strip is hidden and the tab bar carries the pages (PhoneTabBar.tsx): it is in the tree either way.
  await page.locator('.navlinks').first().waitFor({ state: 'attached' });
  // Bots is coming soon only when the nav has no link to it (a beta pill on the link is not that).
  return (await page.locator('.navlinks a[href="/bots"], .ptabs a[href="/bots"]').count()) === 0;
};
const pages = (page: Page) => page.getByRole('navigation', { name: 'Bots pages' });
const go = async (page: Page, name: 'Overview' | 'New bot' | 'Explore' | 'Savings', heading: string) => {
  const btn = pages(page).getByRole('button', { name, exact: true });
  // The dev indexer's progress toasts can cover the bar for minutes on a phone (a dev-only storm; they dismiss
  // themselves in seconds against a caught-up indexer): let clicks through them.
  await page.addStyleTag({ content: '.toasts, .toasts * { pointer-events: none !important; }' }).catch(() => {});
  await btn.click({ timeout: 60_000 });
  await page.getByRole('heading', { name: heading, exact: true }).waitFor();
};
const signedKinds = (wallet: TestWallet, mark: number) => wallet.since(mark).filter((r) => r.outcome === 'signed').map((r) => r.kind);
const headState = async (page: Page) => (await page.locator('.bots-head .bots-state').first().textContent()) ?? '';

h.test('before a wallet: the sidebar Bots group, Overview, latency, Explore and New bot read without one', async ({ page }) => {
  if (await comingSoon(page)) {
    assert.equal(await page.locator('.navlinks a[href="/bots"], .ptabs a[href="/bots"]').count(), 0, 'no link to a page that is not there');
    await shot(page, 'soon');
    return;
  }
  await page.getByRole('heading', { name: 'Bots', exact: true }).waitFor();
  assert.ok(await page.getByRole('button', { name: 'Connect wallet' }).first().isVisible());
  for (const name of ['Market maker', 'Grid']) assert.ok(await page.locator('.bots-strat__name', { hasText: name }).first().isVisible(), name);
  assert.equal(await page.getByText('Volume maker', { exact: true }).count(), 0, 'the volume maker is no longer offered');
  // The latency card: the chart or its empty state, never an error.
  await page.locator('.bots-latcard').waitFor();
  await until(page, async () => (await page.locator('.bots-lat__chart svg, .bots-lat__well').count()) > 0, 'latency drawn or empty', 20_000);
  // Before a wallet: no figures at all, only the wallet's own once it is set up.
  assert.ok(await page.locator('.bots-latcard').getByText(/see how fast your orders reach SoDEX/).isVisible(), 'own bots only');
  assert.equal(await page.locator('.bots-lat__chart svg').count(), 0, 'nobody else\u2019s latency before a wallet');
  await shot(page, 'no-wallet');
  // The rail carries no Bots group any more (owner 2026-11-28: "remove the icons of bots in the sidebar").
  assert.equal(await page.locator('aside.side').getByRole('group', { name: 'Bots' }).count(), 0, 'no Bots group in the rail');
  await go(page, 'Explore', 'Explore');
  await page.locator('.bots-xtable tbody tr').first().waitFor({ timeout: 20_000 });
  await shot(page, 'explore');
  await page.getByRole('radio', { name: 'Any activity', exact: true }).click();
  const rows = await page.locator('.bots-xtable tbody tr.bots-row').count();
  assert.ok(rows >= 5, `markets listed: ${rows}`);
  await page.getByRole('searchbox', { name: 'Search markets' }).fill('ETH');
  const eth = page.locator('.bots-xtable tbody tr.bots-row', { hasText: 'ETH' }).first();
  await eth.click();
  await page.locator('.bots-xd').getByText('Weekdays', { exact: true }).waitFor();
  await shot(page, 'explore-eth');
  await eth.getByRole('button', { name: 'Configure a bot on ETH', exact: true }).click();
  await page.getByRole('heading', { name: 'New bot', exact: true }).waitFor();
  await page.waitForURL((u) => u.pathname === '/bots/new' && u.searchParams.get('market') === 'ETH-USD');
  await until(page, async () => /\$\d/.test((await page.locator('.bots-rc__v').first().textContent()) ?? ''), 'the estimate per $1M', 20_000);
  // From the preset (Explore picked the market): Settings in its three parts, then Review.
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: /^Next/ }).click();
  await page.getByText('Connect your wallet to start a bot.').first().waitFor();
  await shot(page, 'new-no-wallet');
  await go(page, 'Savings', 'Savings');
  assert.ok(await page.getByText('No wallet connected').isVisible());
}, { path: '/bots', timeout: 120_000 });

h.test('a practice market maker: set up, New bot with the gate, its page, settings, pause, stop, delete - the wallet signs once a day', async ({ page, wallet }) => {
  if (await comingSoon(page)) return;
  // The live stream (owner 2026-11-09: push, not poll): opened once signed in, and it carries frames.
  const streams: number[] = [];
  page.on('response', (r) => { if (r.url().includes('/algos/stream')) streams.push(r.status()); });
  await connectWallet(page);
  await page.getByRole('heading', { name: 'Bots', exact: true }).waitFor();
  await shot(page, 'setup-needed');
  await setUp(page, wallet);

  // New bot, five steps: bot type (market maker), markets (BTC), preset (the oracle maker, costs on BTC), Settings in
  // three parts (size, quoting, the volatility gate on in Safeguards), then Review and Start.
  await go(page, 'New bot', 'New bot');
  assert.equal(await page.getByRole('radio', { name: 'Market maker', exact: true }).getAttribute('aria-checked'), 'true');
  await shot(page, 'new-0');
  const next = page.getByRole('button', { name: /^Next/ });
  await next.click();
  await page.getByRole('table', { name: 'Markets' }).waitFor({ timeout: 20_000 });
  await page.getByRole('searchbox', { name: 'Search a market' }).fill('BTC');
  // BTC is picked already (the default market): it stays the one market.
  assert.equal(await page.getByRole('checkbox', { name: 'BTC-USD', exact: true }).first().getAttribute('aria-checked'), 'true');
  await shot(page, 'new-2');
  await next.click();
  assert.equal(await page.getByRole('radio', { name: 'Oracle maker', exact: true }).getAttribute('aria-checked'), 'true');
  // Two presets up front (owner 2026-12: the cheapest two, the picked one always shown even when pricier), the rest a tap away.
  const upFront = page.locator('.bots-strows > .bots-rrow');
  const upFrontN = await upFront.count();
  assert.ok(upFrontN >= 2 && upFrontN <= 3, `the cheapest two up front (${upFrontN} shown)`);
  assert.ok((await upFront.first().textContent())?.includes('on BTC'), 'the presets cost the picked market');
  // For someone who reads only the cost: the best bot is on top and no bot beside it shows a lower cost.
  const costs = await upFront.evaluateAll((els) => els.map((e) => ({ best: e.classList.contains('is-best'), v: ((t) => (t.startsWith('+') ? -1 : 1) * Number(t.replace(/[^0-9.]/g, '')))(e.querySelector('.bots-strow__n b')?.textContent ?? '') })));
  if (costs.some((c) => c.best)) {
    assert.ok(costs[0]!.best, 'the best bot comes first');
    assert.ok(costs.every((c) => Number.isNaN(c.v) || c.v >= costs[0]!.v), `no cheaper bot beside the best: ${JSON.stringify(costs)}`);
  }
  // Every row carries the two decision numbers: the least balance it starts on and the cost per $10k.
  for (const t of await upFront.allTextContents()) {
    assert.match(t, /Min balance \$\d/, `min balance on the row: ${t.slice(0, 80)}`);
    assert.match(t, /(cost|earned) per \$10k traded/, `cost per $10k on the row: ${t.slice(0, 80)}`);
  }
  await shot(page, 'new-1');
  // The rest of the tested setups open under "More presets".
  await page.locator('.bots-rmore summary').click();
  assert.ok((await page.locator('.bots-rrow').count()) >= 5, 'the rest under More presets');
  await next.click();
  await page.getByText('Order size', { exact: true }).first().waitFor();
  // Real orders are open to every wallet (2026-11-29): practice is one switch, off by default.
  const practice = page.getByRole('switch', { name: 'Practice' });
  assert.ok(await practice.isEnabled(), 'real orders are open: practice is a choice, not a must');
  assert.equal(await practice.getAttribute('aria-checked'), 'false', 'real by default');
  await practice.click();
  await until(page, async () => (await practice.getAttribute('aria-checked')) === 'true', 'practice on');
  await next.click();
  await page.getByRole('button', { name: /Advanced settings/ }).waitFor();
  assert.ok(await page.getByText('Follow the oracle', { exact: true }).isVisible(), 'quoting reads the oracle');
  await next.click();
  const before = (await page.locator('.bots-rc__v').textContent()) ?? '';
  const gate = page.getByRole('switch', { name: 'Volatility gate' });
  await gate.click();
  await until(page, async () => (await gate.getAttribute('aria-checked')) === 'true', 'gate on');
  // The gate is a line of the estimate now (read on this market's calm minutes).
  await until(page, async () => (await page.locator('.bots-rc__line', { hasText: 'Volatility gate' }).count()) === 1, 'the gate in the estimate');
  assert.ok(before.length > 0);
  // Trading hours: the hourly-move chart, a session preset, and the mode said plainly.
  await page.getByRole('switch', { name: 'Trading hours' }).click();
  await page.getByRole('img', { name: /How much the price moves at each hour/ }).waitFor();
  assert.ok(await page.getByText('Skip set hours', { exact: true }).isVisible());
  await until(page, async () => (await page.locator('.bots-rc__line', { hasText: 'Pause hours' }).count()) === 1, 'the hours in the estimate');
  await shot(page, 'new-3');
  await page.getByRole('switch', { name: 'Trading hours' }).click();
  await next.click();
  await until(page, async () => (await page.locator('.bots-rc__guard.is-on', { hasText: 'Volatility gate' }).count()) === 1, 'the receipt shows the gate on');
  await shot(page, 'new');
  let mark = wallet.mark();
  await page.getByRole('button', { name: 'Start practice bot', exact: true }).click();
  // Start asks first, with what starts.
  await page.getByRole('dialog', { name: /^Start / }).getByRole('button', { name: 'Start practice bot', exact: true }).click();
  await page.waitForURL((u) => /^\/bots\/[^/]+$/.test(u.pathname) && !['/bots/new', '/bots/explore', '/bots/savings'].includes(u.pathname), { timeout: 30_000 });
  assert.deepEqual(signedKinds(wallet, mark), [], 'no wallet signature to start: the day key signs it');
  const first = new URL(page.url()).pathname.split('/')[2]!;

  // Its page: running, the gate in its line, its own latency card.
  await until(page, async () => (await headState(page)).includes('Running'), 'it runs', 30_000);
  assert.ok(await page.locator('.bots-head').getByText(/market gate/).first().isVisible(), 'its safeguards in the header');
  assert.ok(await page.locator('.bots-latcard').first().isVisible(), 'the bot has its latency card');
  await page.waitForTimeout(6_000);
  await shot(page, 'bot');
  await until(page, () => streams.includes(200), 'the bots page holds the live stream open');
  // The Watchdog is on the bot's page and says how it is.
  await page.locator('.bots-watchdog').first().waitFor({ state: 'visible' });

  // Settings: the Settings tab is the form itself; a size and the gate change on the running bot (Save, one signature,
  // nothing restarts); a market or quoting change would restart it.
  await page.locator('.bots-head').getByRole('button', { name: 'Edit settings', exact: true }).click();
  const sp = page.locator('.bots-settingspage');
  await sp.waitFor();
  await sp.getByRole('textbox', { name: 'Order size', exact: true }).fill('15');
  // The settings page shows every section at once as cards since 2026-11-10; an older layout had a side menu.
  if (await sp.locator('.bots-stg__nav').count()) await sp.locator('.bots-stg__nav').getByRole('button', { name: /Safeguards/ }).click();
  assert.equal(await sp.getByRole('switch', { name: 'Volatility gate' }).getAttribute('aria-checked'), 'true', 'it shows what runs: the gate on');
  await sp.getByRole('switch', { name: 'Volatility gate' }).click();
  // The size, the holding that follows it, and the gate.
  await until(page, async () => /[2-9] changes/.test((await page.locator('.bots-restartbar').textContent()) ?? ''), 'the changes counted');
  await page.waitForTimeout(400);
  await shot(page, 'restart');
  mark = wallet.mark();
  await page.locator('.bots-restartbar').getByRole('button', { name: 'Save', exact: true }).click();
  await until(page, async () => /saved|apply at once/i.test((await page.locator('body').textContent()) ?? '') || (await page.locator('.bots-restartbar.is-dirty').count()) === 0, 'saved', 30_000);
  assert.deepEqual(signedKinds(wallet, mark), [], 'no wallet signature to save: the day key signs it');
  const id = first;
  assert.equal(new URL(page.url()).pathname, `/bots/${first}`, 'the same bot: nothing restarted');
  await until(page, async () => (await page.locator('.bots-head').getByText(/market gate/).count()) === 0, 'the gate is off', 30_000);
  await until(page, async () => (await headState(page)).includes('Running'), 'it still runs', 30_000);

  // Pause and resume.
  const head = page.locator('.bots-head');
  mark = wallet.mark();
  await head.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('dialog', { name: /^Pause / }).getByRole('button', { name: 'Pause bot', exact: true }).click();
  await head.getByRole('button', { name: 'Resume', exact: true }).waitFor({ state: 'visible', timeout: 20_000 });
  await head.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('dialog', { name: /^Resume / }).getByRole('button', { name: 'Resume bot', exact: true }).click();
  await head.getByRole('button', { name: 'Pause', exact: true }).waitFor({ state: 'visible', timeout: 20_000 });
  assert.deepEqual(signedKinds(wallet, mark), [], 'pause and resume: the day key signs them');
  await page.getByRole('tab', { name: 'Activity', exact: true }).click();
  await page.locator('.bots-flog__row').first().waitFor({ state: 'visible', timeout: 20_000 });
  // A line opens to what is known of it.
  await page.locator('.bots-flog__line').first().click();
  await page.locator('.bots-flog__more').first().waitFor({ state: 'visible' });
  await shot(page, 'activity');

  // The overview lists it; search finds it and misses well.
  await go(page, 'Overview', 'Bots');
  const row = page.locator('.bots-row.is-running').filter({ hasText: 'BTC' }).first();
  await row.waitFor({ state: 'visible' });
  await page.getByRole('searchbox', { name: 'Search bots' }).fill('zzz');
  await page.getByText('No bot matches').waitFor();
  await page.getByRole('searchbox', { name: 'Search bots' }).fill('BTC');
  await row.waitFor({ state: 'visible' });
  await shot(page, 'overview');

  // Stop from its page (what it holds is closed: a second stop ends it at once), then delete.
  await row.click();
  await page.waitForURL((u) => u.pathname === `/bots/${id}`);
  // One Stop button; its three ways in a menu (hover or press).
  await head.getByRole('button', { name: /^Stop$/ }).click();
  const ways = page.getByRole('menu', { name: 'Stop' });
  for (const w of ['Clean stop', 'Instant stop', 'Stop and keep position']) await ways.getByRole('menuitem', { name: new RegExp(w) }).waitFor({ state: 'visible' });
  await shot(page, 'stop-menu');
  await ways.getByRole('menuitem', { name: /Clean stop/ }).click();
  await until(page, async () => /Stopped|Closing/.test(await headState(page)), 'stopped or closing', 30_000);
  if (/Closing/.test(await headState(page))) {
    await head.getByRole('button', { name: 'Stop now', exact: true }).click();
    await page.getByRole('dialog', { name: /^Stop closing / }).getByRole('button', { name: 'Stop now', exact: true }).click();
    await until(page, async () => /Stopped/.test(await headState(page)), 'stopped at once', 30_000);
  }
  await shot(page, 'stopped');
  await head.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog', { name: /^Delete / }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/bots', { timeout: 20_000 });
  await page.getByRole('heading', { name: 'Bots', exact: true }).waitFor();

  // Savings, with a wallet: what a bot order pays (SoDEX, ValueDesk bots with VIP, staking) and the bots' cards.
  await go(page, 'Savings', 'Savings');
  for (const t of ['Your fees', 'SoDEX', 'ValueDesk bots', 'VIP', 'Staking', 'Your bots']) await page.getByText(t, { exact: true }).first().waitFor();
  await shot(page, 'savings');

  // A new tab of this browser (owner 2026-11-08: no re-signing): the sign-in is kept, nothing is signed.
  mark = wallet.mark();
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await go(page, 'Overview', 'Bots');
  // Signed in: the Fleet panel counts the wallet's bots (its one bot was deleted: no list, the strategies show).
  await page.locator('.bots-kpis').getByText(/\d+ running/).first().waitFor({ state: 'visible', timeout: 30_000 });
  assert.deepEqual(signedKinds(wallet, mark), [], 'a new tab signs nothing');
  await until(page, async () => (await page.getByText('Start here', { exact: true }).count()) === 0, 'no setup card', 15_000);

  // A new browser for the same wallet (nothing kept here): one sign-in signature, the terms are not asked again.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('vd.copy.terms:') || k.startsWith('vd.copy.session:')) localStorage.removeItem(k);
    sessionStorage.clear();
  });
  await page.reload();
  await go(page, 'Overview', 'Bots');
  const signIn = page.locator('.bots-setupcard').filter({ hasText: 'Sign in to your bots' });
  await signIn.waitFor({ state: 'visible', timeout: 30_000 });
  assert.equal(await page.getByText('Accept the terms', { exact: false }).count(), 0, 'signed out is a sign-in, not the terms');
  mark = wallet.mark();
  await signIn.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Signed in: the Fleet panel counts the wallet's bots (its one bot was deleted: no list, the strategies show).
  await page.locator('.bots-kpis').getByText(/\d+ running/).first().waitFor({ state: 'visible', timeout: 30_000 });
  await until(page, async () => (await page.locator('.bots-setupcard').count()) === 0, 'the card goes once signed in', 30_000);
  assert.deepEqual(signedKinds(wallet, mark), [], 'returning wallet the same day: the day key signs the sign-in, no terms signature');
  assert.equal(await page.getByRole('checkbox', { name: /^I am at least 18/ }).count(), 0, 'no terms form');
}, { path: '/bots', timeout: 300_000 });

h.test('VIP: a practice bot moves to the VIP executor with no extra signature (the day key), full screen, in under 20 seconds, and runs on', async ({ page, wallet }) => {
  if (await comingSoon(page)) return;
  await connectWallet(page);
  await page.getByRole('heading', { name: 'Bots', exact: true }).waitFor();
  await setUp(page, wallet);
  await go(page, 'New bot', 'New bot');
  const next = page.getByRole('button', { name: /^Next/ });
  for (let i = 0; i < 3; i++) await next.click();
  // Practice on the Size part (real orders are open to this wallet: without it the margin gate holds Next).
  await page.getByText('Order size', { exact: true }).first().waitFor();
  await page.getByRole('switch', { name: 'Practice' }).click();
  for (let i = 0; i < 3; i++) await next.click();
  await page.getByRole('button', { name: 'Start practice bot', exact: true }).click();
  await page.getByRole('dialog', { name: /^Start / }).getByRole('button', { name: 'Start practice bot', exact: true }).click();
  await page.waitForURL((u) => /^\/bots\/[^/]+$/.test(u.pathname) && !['/bots/new', '/bots/explore', '/bots/savings'].includes(u.pathname), { timeout: 30_000 });
  const id = new URL(page.url()).pathname.split('/')[2]!;
  await until(page, async () => (await headState(page)).includes('Running'), 'it runs', 30_000);
  const botUrl = page.url();

  // Portfolio shows the same margin panel (copy trading, bots, free), on the kept sign-in: nothing is signed.
  const before = wallet.mark();
  await page.goto(new URL('/portfolio', page.url()).toString());
  const margin = page.locator('.pf-margin');
  await margin.waitFor({ state: 'visible', timeout: 30_000 });
  await margin.getByText('Detailed', { exact: true }).click();
  await margin.locator('.mg-line').waitFor({ state: 'visible' });
  await shot(page, 'portfolio-margin');
  assert.deepEqual(signedKinds(wallet, before), [], 'Portfolio reads the margin without a signature');
  await page.goto(botUrl);
  await until(page, async () => (await headState(page)).includes('Running'), 'back on the bot', 30_000);

  await go(page, 'Savings', 'Savings');
  const panel = page.locator('.bots-vip');
  await panel.getByRole('button', { name: 'Move to VIP', exact: true }).waitFor({ state: 'visible', timeout: 20_000 });
  await shot(page, 'vip-panel');
  const mark = wallet.mark();
  await panel.getByRole('button', { name: 'Move to VIP', exact: true }).click();
  await page.getByRole('dialog', { name: /Move your bots to the VIP servers/ }).getByRole('button', { name: 'Move to VIP', exact: true }).click();
  const scene = page.locator('.bots-vipmove');
  await scene.waitFor({ state: 'visible' });
  await page.waitForTimeout(700);
  await shot(page, 'vip-moving');
  await page.locator('.bots-vipmove.is-done').waitFor({ state: 'visible', timeout: 20_000 });
  const secs = Number((await scene.locator('.bots-vipmove__clock b').textContent())?.replace(/[^0-9.]/g, ''));
  assert.ok(secs > 0 && secs < 20, `moved in ${secs} s`);
  await page.waitForTimeout(1_200);
  await shot(page, 'vip-done');
  assert.equal(wallet.since(mark).filter((r) => r.outcome === 'signed').length, 0, 'no wallet signature: the day key signs the move');
  await scene.getByRole('button', { name: 'Done', exact: true }).click();
  await panel.getByText('VIP servers', { exact: true }).waitFor({ state: 'visible', timeout: 20_000 });

  // The same bot, same id, running on the VIP executor.
  await page.goto(new URL(`/bots/${id}`, page.url()).toString());
  await until(page, async () => (await headState(page)).includes('Running'), 'it runs on VIP', 30_000);
  await shot(page, 'vip-bot');
}, { path: '/bots', timeout: 300_000 });
