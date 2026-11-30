/**
 * Panels for the X headers that panels.mts does not make: a counter-trade card, the bots' market table, the trade
 * flow panel (cut from the t-move take). From apps/web, with a web that has the bots pages (bots-wt-web on 5180):
 *
 *   VD_WEB=http://localhost:5180 npx tsx ../../marketing/video/capture/bannerPanels.mts
 *
 * Writes ~/vd-video-deps/public/panels/{counter-0,bots-markets,flow}.jpg.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { DEPS, openDemo, settled } from './demoKit.mts';
import { acceptWelcome } from '../../../apps/web/e2e/ui/harness';

const OUT = join(DEPS, 'public', 'panels');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WEB = process.env.VD_WEB || 'http://localhost:5180';

const ONLY = process.env.PANELS;
// a counter-trade card: the copy page's Counter category, a card whose chart has drawn
if (!ONLY || ONLY === 'counter') {
  const d = await openDemo('/copy', { trading: false });
  const { page } = d;
  await page.waitForTimeout(8000);
  await page.locator('.cpy-cat--counter').first().click();
  await settled(page);
  await page.waitForTimeout(4000);
  const cards = page.locator('.cpy-grid .cpy-card');
  const n = await cards.count();
  let done = false;
  for (let i = 0; i < n && !done; i++) {
    const c = cards.nth(i);
    await c.scrollIntoViewIfNeeded().catch(() => {});
    await page.waitForTimeout(700);
    const ok = await c.evaluate((el) => [...el.querySelectorAll('svg path')].some((p) => (p.getAttribute('d') ?? '').length > 120) || !!el.querySelector('canvas'));
    if (!ok) continue;
    await page.mouse.move(5, 5);
    await c.screenshot({ path: join(OUT, 'counter-0.jpg'), type: 'jpeg', quality: 92 });
    done = true;
  }
  console.log('counter card', done ? 'ok' : 'NONE', n);
  await d.close();
}

// the bots' market table (example data; the page's own demo switch is outside the card)
if (!ONLY || ONLY === 'bots') {
  const b = await chromium.launch({ executablePath: CHROME });
  const p = await b.newPage({ viewport: { width: 1500, height: 1100 }, deviceScaleFactor: 2, colorScheme: 'dark' });
  await p.addInitScript(() => { localStorage.setItem('vs.numberFormat', 'comma-dot'); localStorage.setItem('vs.setup.done', '1'); localStorage.setItem('vd.consent.analytics.v1', JSON.stringify({ declinedAt: 1 })); });
  await p.goto(WEB + '/bots/explore', { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await acceptWelcome(p);
  await p.waitForTimeout(9000);
  await p.mouse.move(2, 2);
  const kpis = p.locator('.bots-kpis').first();
  await kpis.screenshot({ path: join(OUT, 'bots-kpis.jpg'), type: 'jpeg', quality: 92 });
  const card = p.locator('.bots-listcard').first();
  const box = (await card.boundingBox())!;
  await p.screenshot({ path: join(OUT, 'bots-markets.jpg'), type: 'jpeg', quality: 92, clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 560) } });
  console.log('bots markets', Math.round(box.width), Math.min(box.height, 560));
  await b.close();
}

// the trade flow panel, from the film's t-move take: loaded, the pointer still on the chart (before it glides over at 5.4 s of 11.5)
if (!ONLY || ONLY === 'flow') {
  const dir = join(DEPS, 'takes', 't-move');
  const files = readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
  const f = files[Math.round(files.length * (4.3 / 11.5))]!;
  const b = await chromium.launch({ executablePath: CHROME });
  const p = await b.newPage();
  await p.goto('file:///' + join(dir, f).replace(/\\/g, '/'));
  const size = await p.evaluate(() => { const i = document.querySelector('img')!; return [i.naturalWidth, i.naturalHeight]; });
  const k = size[0]! / 1920;
  await p.setViewportSize({ width: size[0]!, height: size[1]! });
  await p.addStyleTag({ content: 'body{margin:0} img{display:block}' });
  await p.screenshot({ path: join(OUT, 'flow.jpg'), type: 'jpeg', quality: 92, clip: { x: 1456 * k, y: 230 * k, width: 462 * k, height: 840 * k } });
  console.log('flow from', f, size);
  await b.close();
}

// the normal liquidation heatmap on the chart (not by leverage), from the film's t-heat100 take: its first frame,
// where the pointer is still up on the timeframes, cut to the chart's recent part with the price axis
if (!ONLY || ONLY === 'heat') {
  const src = join(DEPS, 'takes', 't-heat100', 'f00001.jpg');
  const b = await chromium.launch({ executablePath: CHROME });
  const p = await b.newPage();
  await p.goto('file:///' + src.replace(/\\/g, '/'));
  const size = await p.evaluate(() => { const i = document.querySelector('img')!; return [i.naturalWidth, i.naturalHeight]; });
  const k = size[0]! / 1920;
  await p.setViewportSize({ width: size[0]!, height: size[1]! });
  await p.addStyleTag({ content: 'body{margin:0} img{display:block}' });
  await p.screenshot({ path: join(OUT, 'heat-chart.jpg'), type: 'jpeg', quality: 92, clip: { x: 800 * k, y: 184 * k, width: 1116 * k, height: 884 * k } });
  console.log('heat chart', size);
  await b.close();
}
