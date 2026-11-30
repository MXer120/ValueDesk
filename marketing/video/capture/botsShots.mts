/**
 * Full-page looks at the Bots pages (feat/bots web), to pick panels for bots post images. From apps/web:
 *   VD_WEB=http://localhost:5181 OUT=<dir> npx tsx ../../marketing/video/capture/botsShots.mts
 */
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { acceptWelcome } from '../../../apps/web/e2e/ui/harness';

const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WEB = process.env.VD_WEB || 'http://localhost:5180';
const OUT = process.env.OUT!;
const b = await chromium.launch({ executablePath: CHROME });
const p = await b.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'dark' });
await p.addInitScript(() => { localStorage.setItem('vs.numberFormat', 'comma-dot'); localStorage.setItem('vs.setup.done', '1'); localStorage.setItem('vd.consent.analytics.v1', JSON.stringify({ declinedAt: 1 })); });
let first = true;
for (const path of (process.env.PAGES || '/bots,/bots/new,/bots/explore,/bots/savings').split(',')) {
  await p.goto(WEB + path, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  if (first) { await acceptWelcome(p); first = false; }
  await p.waitForTimeout(9000);
  await p.mouse.move(2, 2);
  await p.screenshot({ path: join(OUT, path.replace(/\//g, '_') + '.jpg'), type: 'jpeg', quality: 80, fullPage: true });
  console.log(path);
}
await b.close();
