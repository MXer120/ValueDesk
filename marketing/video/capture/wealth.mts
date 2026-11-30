/**
 * Takes for the Wealth page launch film (2026-11-28): /wealth with its indexes, one index's page, and the builder
 * ("Create your own", early access). Localhost 5180 runs the unshipped Wealth work (worktree mystifying-bhabha-19a264).
 * A throwaway wallet is connected; the beta list is answered "listed" here so the builder opens (DEMO), nothing is
 * signed or sent. Fund prices and histories are SoDEX's live answers.
 *
 * From marketing/video:
 *   VD_WEB=http://localhost:5180 npx tsx capture/wealth.mts look
 *   VD_WEB=http://localhost:5180 npx tsx capture/wealth.mts q-wl-board q-wl-index q-wl-build
 */
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
import { OUT, dismissOnboarding, dismissSetup, glide, hold, jump, markOf, openDemo, record, settled, type Demo } from './demoKit.mts';

/** Recorded SLOW times slower and played back at speed: the screencast keeps every frame, so the hand never stutters. */
const S = 3;
const STYLE = '[class*="devp"],.dev-switch,[class*="DevSwitch"],.ix-note,.wv-switch,.mn-note{display:none!important}';

async function listed(ctx: BrowserContext): Promise<void> {
  await ctx.route((u) => u.pathname === '/api/vs/beta/listed', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, listed: true, bots: true }) }));
}

async function openWealth(path = '/wealth', beta = true): Promise<Demo> {
  const d = await openDemo('/trade', { trading: false, before: beta ? listed : undefined });
  const { page } = d;
  const rail = page.getByRole('complementary', { name: 'Tools' });
  await rail.getByRole('button', { name: 'Connect wallet' }).click({ timeout: 90_000 });
  await page.getByRole('dialog', { name: 'Connect' }).getByRole('button', { name: /MetaMask/ }).first().click({ timeout: 30_000 });
  await rail.getByRole('button', { name: /^Wallet / }).first().waitFor({ state: 'visible', timeout: 90_000 });
  await dismissOnboarding(page, 8_000).catch(() => {});
  await dismissSetup(page, 8_000).catch(() => {});
  await page.goto(page.url().replace(/\/trade.*$/, path), { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: STYLE });
  await settled(page, 4000).catch(() => {});
  await page.waitForTimeout(3000);
  return d;
}

async function scrollTo(page: Page, sel: string, top = 80) {
  await page.evaluate(([s, t]) => {
    const el = document.querySelector(s as string);
    const sc = document.querySelector('.appcontent') as HTMLElement | null;
    if (!el || !sc) return;
    sc.scrollTop += el.getBoundingClientRect().top - (t as number);
  }, [sel, top] as const);
  await page.waitForTimeout(900);
}
const rect = (page: Page, sel: string) => page.evaluate((s) => {
  const el = document.querySelector(s); if (!el) return null;
  const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height };
}, sel);
async function roll(page: Page, dy: number, ms: number) {
  const n = Math.round(ms / 16);
  for (let i = 0; i < n; i++) {
    const k = (i + 1) / n; const e = k * k * (3 - 2 * k); const p = i / n; const e0 = p * p * (3 - 2 * p);
    await page.evaluate((d) => { const sc = document.querySelector('.appcontent') as HTMLElement | null; if (sc) sc.scrollTop += d; }, dy * (e - e0));
    await page.waitForTimeout(16);
  }
}
async function full(page: Page, name: string) {
  const h = await page.evaluate(() => (document.querySelector('.appcontent') as HTMLElement | null)?.scrollHeight ?? 2000);
  await page.setViewportSize({ width: 1920, height: Math.min(h + 60, 6000) });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: join(OUT, name) });
  await page.setViewportSize({ width: 1920, height: 1080 });
}

const SHOTS: Record<string, () => Promise<void>> = {
  async look() {
    const d = await openWealth('/wealth');
    const { page } = d;
    await full(page, 'wl-home.png');
    console.log('board', JSON.stringify(await rect(page, '.wp-board')));
    await page.goto(page.url().replace(/\/wealth.*$/, '/wealth/index/tech'), { waitUntil: 'domcontentloaded' });
    await page.addStyleTag({ content: STYLE });
    await settled(page, 3000).catch(() => {}); await page.waitForTimeout(3000);
    await full(page, 'wl-index.png');
    await page.goto(page.url().replace(/\/wealth.*$/, '/wealth/index/new'), { waitUntil: 'domcontentloaded' });
    await page.addStyleTag({ content: STYLE });
    await settled(page, 3000).catch(() => {}); await page.waitForTimeout(3000);
    await full(page, 'wl-new.png');
    await d.close();
  },

  /** The Indexes board on /wealth: the cards, the cursor over them, resting on Create your own. */
  async 'q-wl-board'() {
    const d = await openWealth('/wealth');
    const { page } = d;
    await scrollTo(page, '.wp-board', 70);
    const b = (await rect(page, '.wp-board'))!;
    const cards = await page.evaluate(() => [...document.querySelectorAll('.wp-board .wp-grid > *')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
    await jump(page, { x: b.x + b.width * 0.5, y: b.y + b.height + 80 });
    await record(d, 'q-wl-board', S, async () => {
      await hold(page, 500);
      for (const c of cards.slice(0, 4)) await glide(page, { x: c.x + c.width * 0.5, y: c.y + c.height * 0.62 }, 750);
      const cr = cards[cards.length - 1]!;
      await glide(page, { x: cr.x + cr.width * 0.5, y: cr.y + cr.height * 0.4 }, 900);
      await hold(page, 700);
      markOf(d, 'create');
      await page.mouse.down(); await hold(page, 90); await page.mouse.up();
      await hold(page, 400);
    }, { board: b, ...Object.fromEntries(cards.map((c, i) => [`c${i}`, c])) });
    await d.close();
  },

  /** One index's page: its whole history, the range switched to All, the cursor along the line. */
  async 'q-wl-index'() {
    const d = await openWealth('/wealth/index/tech');
    const { page } = d;
    await page.locator('.wp-main canvas, .wp-main svg path').first().waitFor({ timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(5000);
    await scrollTo(page, '.wp-hero', 60);
    const hero = (await rect(page, '.wp-hero'))!;
    const main = (await rect(page, '.wp-main'))!;
    const chart = (await rect(page, '.wp-main__l .wp-sec'))!;
    const cons = (await rect(page, '.wp-main__l .wp-sec:nth-child(2)'))!;
    console.log('cons', JSON.stringify(cons));
    await jump(page, { x: chart.x + chart.width * 0.1, y: chart.y + chart.height + 60 });
    await record(d, 'q-wl-index', S, async () => {
      await hold(page, 500);
      await glide(page, { x: chart.x + chart.width * 0.08, y: chart.y + chart.height * 0.55 }, 900);
      await glide(page, { x: chart.x + chart.width * 0.9, y: chart.y + chart.height * 0.5 }, 2600);
      await glide(page, { x: cons.x + cons.width * 0.45, y: cons.y + cons.height * 0.45 }, 900);
      markOf(d, 'cons');
      for (const k of [0.62, 0.8, 0.62]) await glide(page, { x: cons.x + cons.width * 0.45, y: cons.y + cons.height * k }, 650);
      await hold(page, 700);
    }, { hero, main, chart, cons });
    await d.close();
  },

  /** The builder: a name typed, three funds picked, the preview drawing the index's history. */
  async 'q-wl-build'() {
    const d = await openWealth('/wealth/index/new');
    const { page } = d;
    await page.locator('.wp-pick__row').first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(2000);
    // Warm the funds' histories so the preview draws at once in the take (owner: no loading in the film).
    const pick = (n: string) => page.locator('.wp-pick__row', { hasText: n }).first().click();
    for (const n of ['US Semis 25', 'US Tech 100', 'US Cash Yield']) await pick(n);
    await page.locator('.wp-preview svg path').first().waitFor({ timeout: 60_000 }).catch(() => console.log('no preview line'));
    await page.waitForTimeout(3000);
    for (const n of ['US Semis 25', 'US Tech 100', 'US Cash Yield']) await pick(n);
    await page.waitForTimeout(1000);
    await scrollTo(page, '.wp-main', 70);
    const main = (await rect(page, '.wp-main'))!;
    const nameBox = page.locator('#wp-name');
    await jump(page, { x: main.x + main.width * 0.3, y: main.y + 400 });
    await record(d, 'q-wl-build', S, async () => {
      await hold(page, 400);
      const nb = (await nameBox.boundingBox())!;
      await glide(page, { x: nb.x + 60, y: nb.y + nb.height / 2 }, 700);
      await page.mouse.down(); await page.mouse.up();
      for (const ch of 'Chips and cash') { await page.keyboard.type(ch); await hold(page, 70); }
      markOf(d, 'named');
      await hold(page, 300);
      await roll(page, 330, 900 * S);
      for (const n of ['US Semis 25', 'US Tech 100', 'US Cash Yield']) {
        const r = page.locator('.wp-pick__row', { hasText: n }).first();
        const bb = (await r.boundingBox())!;
        await glide(page, { x: bb.x + bb.width - 26, y: bb.y + bb.height / 2 }, 650);
        await page.mouse.down(); await hold(page, 80); await page.mouse.up();
        await hold(page, 350);
      }
      markOf(d, 'picked');
      await hold(page, 2600);
    }, { main });
    await page.screenshot({ path: join(OUT, 'wl-build-end.png') });
    await d.close();
  },
};

for (const name of process.argv.slice(2)) {
  const f = SHOTS[name];
  if (!f) throw new Error(`no shot ${name}: ${Object.keys(SHOTS).join(' ')}`);
  console.log('shot', name);
  await f();
}
void glide; void hold; void jump; void markOf; void record; void roll; void scrollTo;
