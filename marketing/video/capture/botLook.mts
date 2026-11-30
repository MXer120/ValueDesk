/**
 * A look at one bot's page with a made-up running bot (DEMO: the executor's answers are faked here, nothing is signed
 * or sent): checks the "SoPoints from this bot" card under Your cost here. From apps/web:
 *   VD_WEB=http://localhost:5180 npx tsx ../../marketing/video/capture/botLook.mts
 */
import { join } from 'node:path';
import { OUT, dismissOnboarding, dismissSetup, openDemo, settled } from './demoKit.mts';

const LIVE = 'https://www.valuedesk.so';
const d = await openDemo('/trade', { trading: false });
const { page, ctx } = d;
const owner = ((d as unknown as { wallet: { address: string } }).wallet.address).toLowerCase();
const now = Date.now();
const px = 91_000;
const bot = {
  algo: {
    id: 'demo1', owner, accountId: 987654, mode: 'hosted', spec: { kind: 'mm', bot: true, strategy: 'maker', symbol: 'BTC-USD', engine: 'perps', paper: false, label: null }, status: 'running', statusReason: null,
    createdAt: now - 3 * 86_400_000, updatedAt: now, startedAt: now - 3 * 86_400_000, endedAt: null, parentId: null, consent: null, seed: 1, filled: 10, filledValue: 1_260_000, makerQty: 9, fees: 25, arrival: px, k: {},
    book: { buyQty: 7, buyValue: 630_000, sellQty: 7, sellValue: 630_000, makerValue: 1_200_000, takerValue: 60_000, tradeFees: 25, builderFees: 13, fills: 2400, series: [] },
  },
  target: null, progress: 0, avgPrice: null, vsArrivalBps: null, vsMarketVwapBps: null, marketVwap: null, nextAt: null, endsAt: null, working: 'quoting', triggerPrice: null, conditions: null, exits: [], legs: [],
  bot: { volume: 1_260_000, inventory: 0.01, inventoryUsd: 910, grossPnl: -130, netPnl: -168, tradeFees: 25, builderFees: 13, makerShare: 0.95, costPerMillion: 133, fills: 2400, mark: px, orders: [], closing: false, takers: { t1002: 700_000, t23342: 300_000, other: 260_000 } },
};
const json = (b: unknown) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(b) });
await ctx.route((u) => u.pathname === '/api/vs/sopoints/estimate', async (route) => {
  const r = await fetch(LIVE + '/api/vs/sopoints/estimate', { method: 'POST', headers: { 'content-type': 'application/json', origin: LIVE, referer: `${LIVE}/points` }, body: route.request().postData() ?? '{}' });
  const body = await r.text();
  console.log('estimate', route.request().postData(), body.slice(0, 300));
  await route.fulfill({ status: r.status, contentType: 'application/json', body });
});
await ctx.route((u) => (u.pathname.startsWith('/api/copy/v1/') || u.pathname.startsWith('/api/copy-vip/v1/')) || u.pathname === '/api/beta/me', (route) => {
  const p = new URL(route.request().url()).pathname;
  if (p === '/api/beta/me') return route.fulfill(json({ channel: 'beta', wallet: owner, listed: true }));
  if (p === '/api/copy/v1/info') return route.fulfill(json({ executorId: 'fake', kind: 'hosted', version: '0', network: 'mainnet', location: 'here', open: true, owner: null, builder: null, termsVersion: 'x', viewerCountry: 'DE', keyTtlDaysMax: 180, keyName: 'fake', algos: { maxPerOwner: 500 }, bots: { fee: 5 }, features: ['bots'] }));
  if (p === '/api/copy/v1/algos/demo1') return route.fulfill(json({ algo: bot }));
  if (p === '/api/copy/v1/algos') return route.fulfill(json({ algos: [bot] }));
  if (p === '/api/copy/v1/me') return route.fulfill(json({ owner, terms: null, policy: { region: 'eea', allowed: true, maxLeverage: 2, reason: null, country: 'DE', mismatch: false }, key: null, copies: [] }));
  return route.fulfill(json({ notices: [], entries: [], events: [] }));
});
const rail = page.getByRole('complementary', { name: 'Tools' });
await rail.getByRole('button', { name: 'Connect wallet' }).click({ timeout: 90_000 });
await page.getByRole('dialog', { name: 'Connect' }).getByRole('button', { name: /MetaMask/ }).first().click({ timeout: 30_000 });
await rail.getByRole('button', { name: /^Wallet / }).first().waitFor({ state: 'visible', timeout: 90_000 });
await dismissOnboarding(page, 8_000).catch(() => {});
await dismissSetup(page, 8_000).catch(() => {});
await page.evaluate((o) => { const g = JSON.stringify({ token: 'demo', expiresAt: Date.now() + 86_400_000 }); for (const b of ['/api/copy/v1', '/api/copy/v1#fake']) localStorage.setItem(`vd.copy.session:${b}:${o}`, g); }, owner);
await page.goto(page.url().replace(/\/trade.*$/, '/bots/demo1'), { waitUntil: 'domcontentloaded' });
await page.locator('.bots-pts').first().waitFor({ state: 'visible', timeout: 60_000 }).catch(() => console.log('no .bots-pts'));
await settled(page, 3000).catch(() => {});
await page.waitForTimeout(4000);
await page.screenshot({ path: join(OUT, 'bot-look.png') });
await page.evaluate(() => { const el = document.querySelector('.bots-pts'); const sc = document.querySelector('.appcontent') as HTMLElement | null; if (el && sc) sc.scrollTop += el.getBoundingClientRect().top - 700; });
await page.waitForTimeout(1500);
await page.screenshot({ path: join(OUT, 'bot-look-side.png') });
await d.close();
