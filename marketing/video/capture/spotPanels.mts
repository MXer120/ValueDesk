/**
 * Spot bots post panels (2026-11-19), from production (read only, no wallet): New bot -> Markets with Spot picked,
 * then the preset step, plus the side card. VD_WEB=https://www.valuedesk.so npx tsx ../../marketing/video/capture/spotPanels.mts
 */
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { DEPS } from './demoKit.mts';
import { acceptWelcome } from '../../../apps/web/e2e/ui/harness';

const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WEB = process.env.VD_WEB || 'https://www.valuedesk.so';
const OUT = join(DEPS, 'public', 'panels');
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
  await p.waitForTimeout(800);
  await el.screenshot({ path: join(OUT, `spot-${name}.jpg`), type: 'jpeg', quality: 92 });
  const bb = await el.boundingBox();
  console.log(name, bb && [Math.round(bb.width), Math.round(bb.height)]);
};
const main = '.bots-wizard__main > :not(.bots-wsteps)';
await p.getByRole('button', { name: /^Next/ }).first().click();
await p.waitForTimeout(4000);
await p.getByRole('radio', { name: 'Spot' }).or(p.getByRole('button', { name: 'Spot', exact: true })).first().click();
await p.waitForTimeout(5000);
await shoot(main, 'markets');
await shoot('.bots-sidecard', 'card');
await p.screenshot({ path: join(OUT, 'spot-page.jpg'), type: 'jpeg', quality: 85 });
await p.getByRole('button', { name: /^Next/ }).first().click();
await p.waitForTimeout(5000);
await shoot(main, 'presets');
await shoot('.bots-sidecard', 'card2');
await b.close();
