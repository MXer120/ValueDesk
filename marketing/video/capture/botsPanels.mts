/**
 * Bots panels for the bots post images (feat/bots web): New bot wizard steps 1-3 (main panel each) and the bot card
 * beside it at step 3 (Oracle maker on BTC with its cost estimate). From apps/web:
 *   VD_WEB=http://localhost:5180 npx tsx ../../marketing/video/capture/botsPanels.mts
 * Writes ~/vd-video-deps/public/panels/bots-{type,markets-pick,presets,card,conditions}.jpg.
 */
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { DEPS } from './demoKit.mts';
import { acceptWelcome } from '../../../apps/web/e2e/ui/harness';

const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WEB = process.env.VD_WEB || 'http://localhost:5180';
const OUT = process.env.OUT || join(DEPS, 'public', 'panels');
const b = await chromium.launch({ executablePath: CHROME });
const p = await b.newPage({ viewport: { width: 1500, height: 1300 }, deviceScaleFactor: 2, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC' });
await p.addInitScript(() => { localStorage.setItem('vs.numberFormat', 'comma-dot'); localStorage.setItem('vs.setup.done', '1'); localStorage.setItem('vd.consent.analytics.v1', JSON.stringify({ declinedAt: 1 })); });
await p.goto(WEB + '/bots/new', { waitUntil: 'domcontentloaded', timeout: 90_000 });
await acceptWelcome(p);
await p.waitForTimeout(6000);
const shoot = async (sel: string, name: string) => {
  await p.mouse.move(2, 2);
  const el = p.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  await p.waitForTimeout(600);
  await el.screenshot({ path: join(OUT, `bots-${name}.jpg`), type: 'jpeg', quality: 92 });
  const bb = await el.boundingBox();
  console.log(name, bb && [Math.round(bb.width), Math.round(bb.height)]);
};
const main = '.bots-wizard__main > :not(.bots-wsteps)';
await shoot(main, 'type');
for (const name of ['markets-pick', 'presets']) {
  await p.getByRole('button', { name: /^Next/ }).first().click();
  await p.waitForTimeout(5000);
  await shoot(main, name);
}
await shoot('.bots-sidecard', 'card');
// Explore's Market conditions panel (who took makers' quotes, volatility, all markets, 24h)
await p.goto(WEB + '/bots/explore', { waitUntil: 'domcontentloaded', timeout: 90_000 });
await p.waitForTimeout(10000);
await shoot('.bots-regime', 'conditions');
await b.close();
