/**
 * The Bots page (components/bots/*): what it shows before a wallet, the executor setup it walks through
 * (the copy terms with ValueDesk's own first - the one signature that signs in too), and a practice volume
 * maker from preset to stop and delete - each start, pause, edit and stop one wallet signature ('algo'),
 * nothing else signed.
 *
 * Against the dev web the ValueDesk executor is the local one (127.0.0.1:8799): every bot here is a practice
 * run against SoDEX's live book, and nothing reaches SoDEX. Screenshots of each state land in
 * e2e/ui/.out/bots-*.png (with @phone on a phone) for the design review.
 *
 * The page is built into the beta channel only (owner, 2026-11-02): run this against the beta dev web
 * (`--web http://localhost:5181`, VITE_CHANNEL=beta). Against the main build the tab is "coming soon", and that is
 * what the first test checks there; the second has nothing to do.
 */
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { PHONE, connectWallet, dismissOnboarding, dismissSetup, uiSuite, until } from './harness';
import { toast } from './ticket';
import type { TestWallet } from './wallet';

const h = uiSuite(import.meta.filename);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '.out');
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `bots-${name}${PHONE ? '@phone' : ''}.png`), fullPage: true });

/**
 * Connect and end up on the Bots page. A first connect's "Getting started" flow can finish itself (and land on
 * Trade) after the wallet is in: skip it and click the page's nav link instead of trusting where connect left us.
 */
async function connectForBots(page: Page): Promise<void> {
  await connectWallet(page, { settle: false });
  await dismissOnboarding(page, 10_000);
  await dismissSetup(page);
  await page.getByRole('link', { name: 'Bots', exact: true }).first().click();
  await page.getByRole('heading', { name: 'Bots', exact: true }).waitFor();
}

/**
 * Bots > Set up: the bot setup sheet (no executor to pick, no sign-in step of its own) - the terms, worded for
 * bots, whose "Sign and accept" signs in to the executor as well; nothing of the copy setup shows.
 */
async function setUp(page: Page, wallet: TestWallet): Promise<void> {
  await page.getByRole('button', { name: 'Set up', exact: true }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Bot setup' });
  await sheet.waitFor({ state: 'visible' });
  await page.waitForTimeout(400);
  await shot(page, 'setup-sheet');
  for (const copyWords of [/Sign in to the ValueDesk executor/, /copy trading terms/, /One signature shows it/, /Pick where the copier runs/]) {
    assert.equal(await sheet.getByText(copyWords).count(), 0, `no copy setup wording: ${copyWords}`);
  }
  const step = (t: string) => sheet.getByRole('listitem').filter({ hasText: t });
  const mark = wallet.mark();
  await step('Accept the terms').getByRole('button', { name: 'Review', exact: true }).click();
  await sheet.getByRole('checkbox', { name: /^I am 18 or older/ }).check();
  await sheet.getByRole('button', { name: 'Sign and accept', exact: true }).click();
  const site = page.getByRole('dialog', { name: 'Sign the terms to continue' });
  await site.waitFor({ state: 'visible' });
  await site.getByRole('checkbox', { name: /^I confirm that/ }).check();
  await site.getByRole('button', { name: 'Only necessary', exact: true }).click();
  await toast(page, 'Terms accepted.').waitFor({ state: 'visible', timeout: 30_000 });
  await sheet.getByText('Ready to run bots').waitFor({ state: 'visible', timeout: 20_000 });
  // The terms signature signs in too (the executor's answer carries the session): no 'copy-sign-in'.
  assert.deepEqual(wallet.since(mark).filter((r) => r.outcome === 'signed').map((r) => r.kind), ['site-terms', 'copy-terms']);
  await sheet.locator('.cs-actions').getByRole('button', { name: 'Close', exact: true }).click();
  await sheet.waitFor({ state: 'hidden' });
}

// The main build: Bots is a "coming soon" name in the nav and no page (router.ts SOON_TABS); /bots lands on Trade.
const comingSoon = async (page: Page) => {
  await page.locator('.navlinks').first().waitFor();
  return (await page.locator('.navlink--soon').count()) > 0;
};

h.test('before a wallet: the two strategies (no DCA bot), what each costs, and Connect', async ({ page }) => {
  if (await comingSoon(page)) {
    // The main build: "Bots" and a "Coming soon" pill in the nav, no link, and /bots went to the default page.
    const soon = page.locator('.navlink--soon');
    assert.ok(await soon.getByText('Coming soon', { exact: true }).isVisible());
    assert.equal(await page.locator('.navlinks a[href="/bots"]').count(), 0, 'no link to a page that is not there');
    await page.waitForURL((u) => u.pathname !== '/bots');
    assert.equal(await page.getByRole('heading', { name: 'Bots', exact: true }).count(), 0, 'no Bots page on the main site');
    await shot(page, 'soon');
    return;
  }
  await page.getByRole('heading', { name: 'Bots', exact: true }).waitFor();
  for (const name of ['Volume maker', 'Grid']) assert.ok(await page.getByRole('button', { name: new RegExp(name) }).first().isVisible(), name);
  assert.equal(await page.getByText('DCA bot').count(), 0, 'a DCA is an algo order, not a bot');
  assert.ok(await page.getByText('$1,30').first().isVisible(), 'cost per $10k: 1.2 bp maker + 0.1 bp');
  assert.ok(await page.getByRole('button', { name: 'Connect wallet' }).first().isVisible());
  await shot(page, 'no-wallet');
}, { path: '/bots' });

h.test('a practice volume maker: set up, preset, start, its window, pause, edit, stop, delete - one signature each', async ({ page, wallet }) => {
  if (await comingSoon(page)) return; // the main build: the page is on the beta only
  await connectForBots(page);
  await shot(page, 'setup-needed');
  await setUp(page, wallet);

  // Empty: the strategies; pick the volume maker.
  await page.getByText('Pick a strategy. Each starts as a practice run').waitFor({ state: 'visible', timeout: 20_000 });
  await shot(page, 'empty');
  await page.getByRole('button', { name: /Volume maker/ }).first().click();
  const form = page.getByRole('dialog', { name: 'New volume maker' });
  await form.waitFor({ state: 'visible' });
  assert.ok(await form.getByRole('button', { name: /^Balanced/ }).getAttribute('aria-pressed').then((x) => x === 'true'), 'Balanced by default');
  await form.getByRole('button', { name: 'Steady', exact: true }).click();
  assert.ok(await form.getByRole('switch', { name: 'Practice' }).isChecked(), 'every bot starts as practice');
  // One total, per $10k: the maker fee plus the 0.1 bp bot fee, less one tick a round trip at the touch.
  await until(page, async () => { const t = (await form.locator('.bots-cost').textContent()) ?? ''; return /Cost per \$10k/.test(t) && /\$1,\d\d/.test(t) && /Min balance/.test(t); }, 'the cost per $10k');
  await shot(page, 'form');
  let mark = wallet.mark();
  await form.getByRole('button', { name: 'Start practice bot', exact: true }).click();
  await form.waitFor({ state: 'hidden', timeout: 30_000 });
  assert.deepEqual(wallet.since(mark).filter((r) => r.outcome === 'signed').map((r) => r.kind), ['algo'], 'one signature to start');

  // Its window opens on the overview.
  const sheet = page.getByRole('dialog', { name: /^Volume maker BTC$/ });
  await sheet.waitFor({ state: 'visible' });
  await until(page, async () => (await sheet.locator('.bots-state, .algo-st__status').first().textContent())?.includes('Running') ?? false, 'it runs', 30_000);
  await page.waitForTimeout(8_000);
  await shot(page, 'sheet');
  await sheet.getByRole('button', { name: 'Activity', exact: true }).click();
  await sheet.locator('.bots-log li').first().waitFor({ state: 'visible', timeout: 20_000 });
  await shot(page, 'activity');
  await sheet.getByRole('button', { name: 'Overview', exact: true }).click();

  mark = wallet.mark();
  await sheet.getByRole('button', { name: 'Pause', exact: true }).click();
  await sheet.getByRole('button', { name: 'Resume', exact: true }).waitFor({ state: 'visible', timeout: 20_000 });
  await sheet.getByRole('button', { name: 'Resume', exact: true }).click();
  await sheet.getByRole('button', { name: 'Pause', exact: true }).waitFor({ state: 'visible', timeout: 20_000 });
  assert.deepEqual(wallet.since(mark).filter((r) => r.outcome === 'signed').map((r) => r.kind), ['algo', 'algo']);
  await sheet.getByRole('button', { name: 'Close', exact: true }).first().click();
  await sheet.waitFor({ state: 'hidden' });

  // The list.
  const row = page.getByRole('row', { name: /Volume maker BTC/ });
  await row.waitFor({ state: 'visible' });
  await shot(page, 'list');

  // A row's controls: in the row on a wide screen; on a phone the row opens its window, which has them.
  const win = page.getByRole('dialog', { name: /^Volume maker BTC$/ });
  const control = async (name: string) => {
    if (!PHONE) return row.getByRole('button', { name, exact: true }).click();
    if (!(await win.isVisible())) {
      await row.click();
      await win.waitFor({ state: 'visible' });
    }
    await win.getByRole('button', { name, exact: true }).click();
  };
  const closeWin = async () => {
    if (await win.isVisible()) {
      await win.getByRole('button', { name: 'Close', exact: true }).first().click();
      await win.waitFor({ state: 'hidden' });
    }
  };
  const state = async () => (await row.locator('.bots-state').textContent()) ?? '';

  // Edit: a new order size, saved as one signature.
  await control('Edit');
  const edit = page.getByRole('dialog', { name: 'Edit volume maker' });
  await edit.waitFor({ state: 'visible' });
  await shot(page, 'edit');
  const each = edit.getByRole('textbox', { name: 'Each side' });
  await each.fill('25');
  mark = wallet.mark();
  await edit.getByRole('button', { name: 'Save changes', exact: true }).click();
  await edit.waitFor({ state: 'hidden', timeout: 30_000 });
  assert.deepEqual(wallet.since(mark).filter((r) => r.outcome === 'signed').map((r) => r.kind), ['algo']);
  await closeWin();

  // Stop (what it holds is closed first: a second stop ends it at once), then delete.
  await control('Stop');
  await page.getByRole('dialog', { name: /^Stop Volume maker BTC\?/ }).getByRole('button', { name: 'Stop bot', exact: true }).click();
  await closeWin();
  await until(page, async () => ['Stopped', 'Closing'].includes(await state()), 'stopped or closing', 30_000);
  if ((await state()) === 'Closing') {
    await control('Stop now');
    await page.getByRole('dialog', { name: /^Stop / }).getByRole('button', { name: 'Stop bot', exact: true }).click();
    await closeWin();
    await until(page, async () => (await state()) === 'Stopped', 'stopped at once', 30_000);
  }
  await shot(page, 'stopped');
  await control('Delete');
  await page.getByRole('dialog', { name: /^Delete / }).getByRole('button', { name: 'Delete', exact: true }).click();
  await row.waitFor({ state: 'hidden', timeout: 20_000 });
}, { path: '/bots', timeout: 240_000 });

h.test('the Binance-led maker: the third strategy, its form with the two Binance distances and what it costs', async ({ page, wallet }) => {
  if (await comingSoon(page)) return; // the main build: the page is on the beta only
  await connectForBots(page);
  // Not set up yet, a card pick opens the setup sheet instead of the form: finish it (one signature), then the form opens.
  await setUp(page, wallet);
  for (const name of ['Volume maker', 'Grid']) assert.ok(await page.getByRole('button', { name: new RegExp(name) }).first().isVisible(), name);
  // The Binance-led maker sits under Advanced now.
  await page.locator('.bots-advanced summary').first().click();
  assert.ok(await page.getByRole('button', { name: /Binance-led maker/ }).first().isVisible(), 'Binance-led maker');
  await shot(page, 'strategies');
  await page.getByRole('button', { name: /Binance-led maker/ }).first().click();
  const form = page.getByRole('dialog', { name: 'New binance-led maker' });
  await form.waitFor({ state: 'visible' });
  for (const row of ['Pull distance', 'Distance from Binance', 'Inventory cap', 'Loss limit']) assert.ok(await form.getByText(row, { exact: true }).first().isVisible(), row);
  assert.equal(await form.getByText('Distance from the mid', { exact: true }).count(), 0, 'its distance is from Binance, not the mid');
  assert.match((await form.locator('.bots-summary').textContent()) ?? '', /0\.5 bp from Binance/);
  await until(page, async () => /\$1,\d\d/.test((await form.locator('.bots-cost').textContent()) ?? ''), 'the cost per $10k');
  await page.waitForTimeout(600);
  await shot(page, 'lead-form');
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await form.waitFor({ state: 'hidden' });
});
