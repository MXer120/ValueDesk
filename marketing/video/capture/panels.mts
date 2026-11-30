/**
 * Whole, fully built panels of the live data, one sharp picture each, for the floating walls ("build your
 * own desk", the copy cards). Nothing not built. From apps/web:
 *
 *   npx tsx ../../marketing/video/capture/panels.mts
 *
 * Writes ~/vd-video-deps/public/panels/<name>.jpg and index.json [{ name, set, w, h }].
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { DEPS, openDemo, settled } from './demoKit.mts';

const OUT = join(DEPS, 'public', 'panels');
mkdirSync(OUT, { recursive: true });
const ONLY = process.env.PANELS;
const index: Array<{ name: string; set: string; w: number; h: number }> = ONLY ? JSON.parse(readFileSync(join(OUT, 'index.json'), 'utf8')).filter((p: { set: string }) => p.set !== ONLY) : [];
const shot = async (set: string, name: string, l: Locator) => {
  try {
    await l.scrollIntoViewIfNeeded({ timeout: 4000 });
    const b = (await l.boundingBox())!;
    await l.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 90, timeout: 15000 });
    index.push({ name, set, w: Math.round(b.width), h: Math.round(b.height) });
    console.log(name, Math.round(b.width), Math.round(b.height));
  } catch (e) { console.log('FAILED', name, String((e as Error).message).split('\n')[0]); }
};
const quiet = (p: Page) => p.addStyleTag({ content: '.mn-note{display:none!important} #__film_cursor{display:none!important} .cpy-whale{display:none!important} .cpy-grid .cpy-card{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}' });
const WIDE = JSON.stringify({
  v: 13, layouts: { lg: [{ i: 'markets', x: 0, y: 0, w: 28, h: 6 }, { i: 'chart', x: 0, y: 6, w: 28, h: 84 }, { i: 'book', x: 28, y: 0, w: 10, h: 90 }, { i: 'exec', x: 38, y: 0, w: 10, h: 90 }] }, hidden: ['positions', 'account'], shown: [], locked: true, activeSlot: 'trade', seeded: ['trade', 'news'], lockV: 1,
  slots: [{ id: 'trade', name: 'Trade', icon: 'trade', layouts: { lg: [{ i: 'markets', x: 0, y: 0, w: 28, h: 6 }, { i: 'chart', x: 0, y: 6, w: 28, h: 84 }, { i: 'book', x: 28, y: 0, w: 10, h: 90 }, { i: 'exec', x: 38, y: 0, w: 10, h: 90 }] }, hidden: ['positions', 'account'], shown: [] }],
});

if (!ONLY || ONLY === 'kinds') { // the ticket of every order kind, in Practice, for the film's list
  const d = await openDemo('/trade');
  const { page } = d;
  await quiet(page);
  await page.waitForTimeout(4000);
  const t = page.getByRole('group', { name: 'Order entry' });
  const tab = () => t.getByRole('tablist', { name: 'Order type' }).getByRole('tab').last();
  const menu = page.locator('.oe-pop button, .menu-popup button');
  await tab().click();
  await page.waitForTimeout(500);
  await menu.filter({ hasText: /^\W*TWAP/ }).first().click();
  await page.waitForTimeout(600);
  await t.getByText('Advanced', { exact: false }).first().click();
  await page.waitForTimeout(600);
  const adv = page.locator('[role=dialog]').last();
  await adv.getByText('Runs on', { exact: true }).first().click();
  await page.waitForTimeout(300);
  await adv.getByText('This browser', { exact: true }).first().click();
  await page.waitForTimeout(200);
  await adv.getByRole('switch', { name: /Practice run/ }).click();
  await page.waitForTimeout(300);
  await adv.getByRole('button', { name: 'Done' }).click();
  await page.waitForTimeout(600);
  const last = await page.evaluate(() => { const m = document.body.innerText.match(/\$([\d,]{5,})/); return m ? Number(m[1]!.replace(/,/g, '')) : 75000; });
  const names = ['TWAP', 'Chase TWAP', 'VWAP', 'POV', 'Iceberg', 'Chase', 'Scale', 'DCA', 'Swarm', 'Conditional', 'Trailing stop', 'Fill fast', 'Bracket', 'Basket'];
  for (const n of names) {
    if (!(await menu.first().isVisible().catch(() => false))) { await tab().click(); await page.waitForTimeout(300); }
    await menu.filter({ hasText: new RegExp(`^\\W*${n}\\W*$`) }).first().click();
    await page.waitForTimeout(500);
    const amt = t.getByRole('textbox', { name: 'Amount', exact: true });
    if (await amt.isVisible().catch(() => false) && !(await amt.inputValue().catch(() => ''))) await amt.fill('0.5');
    // whatever else the form asks for, a sensible value, as a trader would have set it
    const visible = t.getByRole('textbox', { name: /Visible/ });
    if (await visible.isVisible().catch(() => false)) await visible.fill('0.05').catch(() => {});
    await page.mouse.move(600, 500);
    await page.waitForTimeout(700);
    // the film shows the ticket as a live trader sees it: no practice colouring, no leftover hint
    const left = await page.evaluate(() => {
      const root = document.querySelector('.panel.oe')!;
      root.classList.remove('oe--paper');
      const seen: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.children.length) continue;
        const txt = el.textContent ?? '';
        if (/\(paper\)/.test(txt)) el.textContent = txt.replace(' (paper)', '').replace(/\s+-\s+/, ' - ');
        if (/must be|cannot be|is required|Enter |needs |not set up|Practice|paper/i.test(txt)) { seen.push(txt.slice(0, 80)); if (!/^Start/.test(txt)) (el.closest('.oe-hint') as HTMLElement ?? el).style.display = 'none';
        if (/cannot be|must be/i.test(txt)) { const f = el.parentElement?.querySelector<HTMLElement>('[class*="is-err"],[aria-invalid="true"]'); if (f) f.removeAttribute('aria-invalid'); } }
      }
      return seen;
    });
    if (left.length) console.log(n, 'hid:', JSON.stringify(left));
    await shot('kinds', `kind-${n.toLowerCase().replace(/\W/g, '-')}`, page.locator('.panel.oe').first());
  }
  await d.close();
}

if (!ONLY) { // terminal panels and every view of the map
  const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
  const { page } = d;
  await quiet(page);
  await page.waitForTimeout(6000);
  const item = (re: RegExp) => page.locator('.react-grid-item').filter({ hasText: re }).first();
  await shot('desk', 'book', item(/Order Book/));
  await shot('desk', 'ticket', page.locator('.panel.oe').first());
  await shot('desk', 'chart-1m', page.locator('.kc-panel').first());
  await page.locator('.kc-toolbar').getByText('15m', { exact: true }).first().click().catch(() => {});
  await page.waitForTimeout(3500);
  await shot('desk', 'chart-15m', page.locator('.kc-panel').first());
  await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
  await page.waitForTimeout(3000);
  const lqm = page.locator('.lqm').first();
  const seg = (t: string) => page.locator('.lqm-seg button', { hasText: t }).click();
  await seg('Live');
  await page.waitForTimeout(6000);
  await shot('desk', 'map-live', lqm);
  await lqm.getByText('View', { exact: true }).first().click();
  await page.waitForTimeout(600);
  await page.getByText('Leverage', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  await shot('desk', 'map-live-leverage', lqm);
  await seg('Chart');
  await page.waitForTimeout(5000);
  await shot('desk', 'map-chart-leverage', lqm);
  await lqm.getByText('View', { exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.getByText('Side', { exact: true }).first().click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(2500);
  await shot('desk', 'map-chart', lqm);
  await seg('Historical');
  await page.waitForTimeout(1500);
  await lqm.getByText('15m', { exact: true }).first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(18000);
  await shot('desk', 'heat-viridis', lqm);
  for (const [label, name] of [['Red to yellow', 'heat-fire'], ['Blue to cyan', 'heat-ocean'], ['Green to lime', 'heat-emerald']] as const) {
    await lqm.getByText('View', { exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByRole('radio', { name: label }).click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(2500);
    await shot('desk', name, lqm);
  }
  await d.close();
}
if (!ONLY) { // explore
  const d = await openDemo('/explore', { trading: false });
  const { page } = d;
  await quiet(page);
  await page.waitForTimeout(7000);
  await shot('desk', 'market-heatmap', page.locator('[class*="mk-heat"]').first());
  await page.getByText('Funding', { exact: true }).first().click().catch(() => {});
  await page.waitForTimeout(5000);
  await page.getByText('Cohorts', { exact: true }).first().click();
  await page.waitForTimeout(7000);
  const cards = page.locator('.coh-card');
  for (const i of [0, 1, 5]) await shot('desk', `cohort-card-${i}`, cards.nth(i));
  await page.getByText(/Extremely Profitable/).first().dispatchEvent('click');
  await page.waitForTimeout(6000);
  await shot('desk', 'cohort-treemap', page.locator('.coh-tree-wrap').first());
  await page.getByText('Market map', { exact: true }).first().click().catch(() => {});
  await page.waitForTimeout(6000);
  await shot('desk', 'market-map', page.locator('.coh-tree-wrap').first());
  await d.close();
}
if (!ONLY || ONLY === 'copy') { // copy cards
  const d = await openDemo('/copy', { trading: false });
  const { page } = d;
  await quiet(page);
  await page.waitForTimeout(9000);
  const cards = page.locator('.cpy-grid .cpy-card');
  const n = await cards.count();
  // every card seen first, so each draws its chart; only cards with a drawn chart are used
  for (let i = 0; i < Math.min(n, 30); i++) { await cards.nth(i).scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(350); }
  await settled(page);
  await page.waitForTimeout(2000);
  let taken = 0;
  for (let i = 0; i < n && taken < 15; i++) {
    const c = cards.nth(i);
    await c.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(500);
    const drawn = await c.evaluate((el) => [...el.querySelectorAll('svg path')].some((p) => (p.getAttribute('d') ?? '').length > 120) || !!el.querySelector('canvas'));
    if (!drawn) continue;
    await shot('copy', `trader-${taken++}`, c);
  }
  await d.close();
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
console.log(index.length, 'panels');
process.exit(0);
