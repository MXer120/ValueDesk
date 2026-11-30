/**
 * The film's micro data: real figures, read from the live site's own screen once, at capture time, and
 * kept with the footage. Never typed by hand. Writes footage/tape.json.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(HERE, '..', '..', '..', 'apps', 'web', 'package.json'));
const { chromium } = require('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-US', timezoneId: 'UTC' });
await ctx.addInitScript(() => {
  localStorage.setItem('vd.site.terms.look', JSON.stringify('2026-10-28'));
  localStorage.setItem('vd.consent.analytics.v1', JSON.stringify({ allowed: false, at: 1 }));
  localStorage.setItem('vs.setup.done', '1');
  localStorage.setItem('vs.numberFormat', 'comma-dot');
});
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: 2_000_000, uploadThroughput: 1_000_000 });
await page.goto('https://www.valuedesk.so/trade', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(9000);
const text = await page.evaluate(() => document.body.innerText);
const tabs = [...text.matchAll(/([A-Z]{2,5}-USD)\s*\n\s*\$([\d,.]+)/g)].slice(0, 4).map((m) => [m[1], `$${m[2]}`]);
const grab = (label) => { const m = text.match(new RegExp(`${label}\\s*\\n?\\s*([$+\\-]?[\\d,.]+[A-Za-z%]*)`)); return m ? m[1] : null; };
const stats = [['Open interest', grab('Open Interest')], ['24h volume', grab('24h Volume')], ['Mark price', grab('Mark Price')]].filter(([, v]) => v);
await page.goto('https://www.valuedesk.so/copy', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);
const copy = await page.evaluate(() => document.body.innerText);
const traders = copy.match(/([\d,]+)\s+traders/);
const tape = [...tabs, ...stats, ...(traders ? [['Traders', traders[1]]] : [])];
const out = join(homedir(), 'vd-video-deps', 'takes', 'tape.json');
writeFileSync(out, JSON.stringify(tape));
console.log(new Date().toISOString(), JSON.stringify(tape));
await browser.close();
process.exit(0);
