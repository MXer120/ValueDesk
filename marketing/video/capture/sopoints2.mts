/**
 * Takes for the NEW SoPoints page (Stage, live since v0.2.269-271, 2026-11-27), for the short launch film.
 * The page runs on localhost 5180 in its sample mode (localStorage vs.dev.sopoints.sample=on: a made-up signed-in
 * wallet, versions/points/sample.ts), so every wallet figure is DEMO. The estimate is the production server's real model
 * answering for those demo weeks (POST /api/vs/sopoints/estimate is a pure calculation, forwarded to www.valuedesk.so).
 * SoDEX's public feeds (week, boosted markets, squad steps) are its live answers.
 *
 * From marketing/video:
 *   VD_WEB=http://localhost:5180 npx tsx capture/sopoints2.mts look
 *   VD_WEB=http://localhost:5180 npx tsx capture/sopoints2.mts q-stage q-weeks q-every
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
import { OUT, dismissOnboarding, dismissSetup, glide, hold, jump, markOf, openDemo, record, settled, type Demo } from './demoKit.mts';

const LIVE = 'https://www.valuedesk.so';

async function estimate(ctx: BrowserContext): Promise<void> {
  await ctx.route((u) => u.pathname === '/api/vs/sopoints/estimate', async (route) => {
    const req = route.request();
    try {
      const r = await fetch(LIVE + '/api/vs/sopoints/estimate', { method: 'POST', headers: { 'content-type': 'application/json', origin: LIVE, referer: `${LIVE}/points` }, body: req.postData() ?? '{}' });
      const body = Buffer.from(await r.arrayBuffer());
      appendFileSync(join(OUT, 'sp2-est.jsonl'), JSON.stringify({ req: JSON.parse(req.postData() ?? '{}'), res: JSON.parse(body.toString()) }) + '\n');
      await route.fulfill({ status: r.status, contentType: 'application/json', body });
    } catch { await route.abort(); }
  });
  // The connected throwaway wallet has no SoDEX account: a demo invite code, as the first SoPoints film.
  await ctx.route((u) => u.hostname === 'alpha-biz.sodex.dev' && u.pathname === '/biz/referral/public/referralCode', (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify({ code: 0, msg: 'success', data: { referralCode: 'DESK7K' } }),
  }));
}

const STYLE = '[class*="devp"],.dev-switch,[class*="DevSwitch"],.ix-note{display:none!important}';

async function openPoints(): Promise<Demo> {
  const d = await openDemo('/trade', { trading: false, storage: { 'vs.dev.sopoints.sample': 'film' }, before: estimate });
  const { page } = d;
  // The rail's Connect wallet shows only after the desk loads (~10-25 s on 5180), so wait for it as demoKit's slowEnable.
  const rail = page.getByRole('complementary', { name: 'Tools' });
  await rail.getByRole('button', { name: 'Connect wallet' }).click({ timeout: 90_000 });
  await page.getByRole('dialog', { name: 'Connect' }).getByRole('button', { name: /MetaMask/ }).first().click({ timeout: 30_000 });
  await rail.getByRole('button', { name: /^Wallet / }).first().waitFor({ state: 'visible', timeout: 90_000 });
  await dismissOnboarding(page, 8_000).catch(() => {});
  await dismissSetup(page, 8_000).catch(() => {});
  await page.goto(page.url().replace(/\/trade.*$/, '/points'), { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: STYLE });
  await page.locator('.spx-st').first().waitFor({ state: 'visible', timeout: 60_000 });
  await settled(page, 4000);
  await page.waitForTimeout(2500);
  return d;
}

/** The app scrolls inside .appcontent: put `sel` `top` px under the viewport top. */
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
const rects = (page: Page, sels: Record<string, string>) => page.evaluate((m) => Object.fromEntries(Object.entries(m).map(([k, s]) => {
  const el = document.querySelector(s); if (!el) return [k, null];
  const b = el.getBoundingClientRect(); return [k, { x: b.x, y: b.y, width: b.width, height: b.height }];
})), sels);

/** Smooth scroll of the app's scroller by `dy` over `ms`. */
async function roll(page: Page, dy: number, ms: number) {
  const n = Math.round(ms / 16);
  for (let i = 0; i < n; i++) {
    const k = (i + 1) / n; const e = k * k * (3 - 2 * k); const p = i / n; const e0 = p * p * (3 - 2 * p);
    await page.evaluate((d) => { const sc = document.querySelector('.appcontent') as HTMLElement | null; if (sc) sc.scrollTop += d; }, dy * (e - e0));
    await page.waitForTimeout(16);
  }
}

const SHOTS: Record<string, () => Promise<void>> = {
  async look() {
    const d = await openPoints();
    const { page } = d;
    const h = await page.evaluate(() => (document.querySelector('.appcontent') as HTMLElement | null)?.scrollHeight ?? 2000);
    await page.setViewportSize({ width: 1920, height: Math.min(h + 60, 9000) });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(OUT, 'sp2-look.png') });
    console.log(JSON.stringify(await rects(page, { stage: '.spx-st', live: '.spx-live', panel: '.spx-panel', earn: '.spx-earn', boosted: '[aria-label="Boosted markets"]', every: '[aria-label="Every week"]' })));
    await d.close();
  },

  /** The week table, Detailed, as a still (to check the page). */
  async detail() {
    const d = await openPoints();
    const { page } = d;
    await page.getByRole('radio', { name: 'Detailed' }).or(page.getByRole('button', { name: 'Detailed', exact: true })).first().click();
    await scrollTo(page, '[aria-label="Every week"]', 40);
    await page.screenshot({ path: join(OUT, 'sp2-detail.png') });
    await d.close();
  },

  /** The live estimate in detail: the range, then Adjust opens the plan and futures volume is dragged up. */
  async 'q-live'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-st', 30);
    const live = (await rect(page, '.spx-live'))!;
    const adj = page.getByRole('button', { name: 'Adjust' });
    await jump(page, { x: live.x + live.width * 0.5, y: live.y + live.height + 60 });
    await record(d, 'q-live', 1, async () => {
      await hold(page, 500);
      await glide(page, { x: live.x + live.width * 0.35, y: live.y + live.height * 0.3 }, 1100);
      await glide(page, { x: live.x + live.width * 0.72, y: live.y + live.height * 0.3 }, 1100);
      const b = (await adj.boundingBox())!;
      await glide(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, 900);
      markOf(d, 'adjust');
      await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up();
      await page.waitForTimeout(700);
      const sl = page.getByRole('slider', { name: /^Futures volume this week/ });
      const r = (await sl.boundingBox())!;
      const v = Number(await sl.inputValue()); const mx = Number(await sl.getAttribute('max'));
      const x0 = r.x + 8 + (r.width - 16) * (v / mx);
      await glide(page, { x: x0, y: r.y + r.height / 2 }, 800);
      markOf(d, 'drag');
      await page.mouse.down();
      await glide(page, { x: x0 + (r.width - 16) * 0.16, y: r.y + r.height / 2 }, 1600);
      await page.mouse.up();
      await hold(page, 1800);
    }, { live, stage: (await rect(page, '.spx-st'))! });
    await d.close();
  },

  /** Your weeks, Weekly with the projection switched on, hover over the projected weeks. */
  /** The week's activity, estimated in points by itself (owner 2026-11-28: no planning, "the current week's activity gets
   * automatically estimated in points"): the activity row, then the figure and its range. No Adjust. */
  async 'q-auto'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-st', 30);
    const live = (await rect(page, '.spx-live'))!;
    const src = (await rect(page, '.spx-live__src'))!;
    const n = (await rect(page, '.spx-live__n'))!;
    await jump(page, { x: live.x + live.width * 0.5, y: live.y + live.height + 60 });
    await record(d, 'q-auto', 1, async () => {
      await hold(page, 600);
      await glide(page, { x: src.x + 20, y: src.y + src.height / 2 }, 1000);
      await glide(page, { x: src.x + src.width - 10, y: src.y + src.height / 2 }, 2200);
      await glide(page, { x: n.x + n.width + 40, y: n.y + n.height / 2 }, 1200);
      await hold(page, 2600);
    }, { live, src, n, stage: (await rect(page, '.spx-st'))! });
    await d.close();
  },
  /** Weekly, projection on, as a still (to check the take against the page). */
  async 'proj-look'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-panel', 120);
    await page.getByRole('radio', { name: 'Weekly' }).or(page.getByRole('button', { name: 'Weekly', exact: true })).first().click();
    await page.waitForTimeout(800);
    await page.locator('.spx-proj').first().click();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(2500);
    await page.locator('.spx-panel').first().screenshot({ path: join(OUT, 'sp2-proj-look.png') });
    await d.close();
  },
  async 'q-weekly'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-panel', 120);
    await page.getByRole('radio', { name: 'Weekly' }).or(page.getByRole('button', { name: 'Weekly', exact: true })).first().click();
    await page.waitForTimeout(800);
    const p = (await rect(page, '.spx-panel'))!;
    const sw = page.locator('.spx-proj').first();
    await jump(page, { x: p.x + p.width * 0.5, y: p.y + p.height + 40 });
    await record(d, 'q-weekly', 1, async () => {
      await hold(page, 500);
      const b = (await sw.boundingBox())!;
      await glide(page, { x: b.x + 18, y: b.y + b.height / 2 }, 900);
      markOf(d, 'proj');
      await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up();
      await hold(page, 700);
      await glide(page, { x: p.x + p.width * 0.55, y: p.y + p.height * 0.6 }, 700);
      await glide(page, { x: p.x + p.width * 0.95, y: p.y + p.height * 0.55 }, 2400);
      await hold(page, 900);
    }, { panel: p });
    await d.close();
  },

  /** Your weeks, Total with the projection on: the climb runs past Diamond. */
  /** Weekly, the projection switched on and held clean (no tooltip over its ranges), then Total in the same take, so the
   * film melts the two views with nothing else moving (owner 2026-11-28: the projection "looks different than ui"). */
  async 'q-proj'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-panel', 120);
    await page.getByRole('radio', { name: 'Weekly' }).or(page.getByRole('button', { name: 'Weekly', exact: true })).first().click();
    await page.waitForTimeout(800);
    const p = (await rect(page, '.spx-panel'))!;
    const sw = page.locator('.spx-proj').first();
    const tot = page.getByRole('radio', { name: 'Total' }).or(page.getByRole('button', { name: 'Total', exact: true })).first();
    await jump(page, { x: p.x + p.width * 0.75, y: p.y - 30 });
    await record(d, 'q-proj', 1, async () => {
      await hold(page, 500);
      const b = (await sw.boundingBox())!;
      await glide(page, { x: b.x + 18, y: b.y + b.height / 2 }, 900);
      markOf(d, 'proj');
      await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up();
      await glide(page, { x: b.x + 18, y: p.y - 40 }, 500);
      await hold(page, 2400);
      const t = (await tot.boundingBox())!;
      await glide(page, { x: t.x + t.width / 2, y: t.y + t.height / 2 }, 900);
      markOf(d, 'total');
      await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up();
      await hold(page, 600);
      await glide(page, { x: p.x + p.width * 0.97, y: p.y + p.height * 0.45 }, 2600);
      await hold(page, 1200);
    }, { panel: p });
    await d.close();
  },
  async 'q-total'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-panel', 120);
    await page.locator('.spx-proj input, .spx-proj [role="switch"]').first().click().catch(async () => page.locator('.spx-proj').first().click());
    await page.waitForTimeout(900);
    const p = (await rect(page, '.spx-panel'))!;
    await jump(page, { x: p.x + p.width * 0.4, y: p.y + p.height * 0.75 });
    await record(d, 'q-total', 1, async () => {
      await hold(page, 400);
      await glide(page, { x: p.x + p.width * 0.97, y: p.y + p.height * 0.45 }, 3200);
      await hold(page, 1200);
    }, { panel: p });
    await d.close();
  },

  /** Earn more's rows, both pages, as text for the film's own scene. */
  async levers() {
    const d = await openPoints();
    const { page } = d;
    const read = () => page.evaluate(() => [...document.querySelectorAll('.spx-levers li')].map((li) => (li as HTMLElement).innerText.split('\n').map((x) => x.trim()).filter(Boolean)));
    const a = await read();
    await page.locator('.spx-earn').getByRole('button', { name: /next/i }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    const b = await read();
    writeFileSync(join(OUT, 'sp2-levers.json'), JSON.stringify([...a, ...b], null, 1));
    console.log(JSON.stringify([...a, ...b]));
    await d.close();
  },

  /** The stage: tier card, season card, this week; the pointer tilts across the cards. */
  async 'q-stage'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-st', 40);
    const r = await rects(page, { stage: '.spx-st', live: '.spx-live' });
    const s = r.stage!;
    await jump(page, { x: s.x + s.width * 0.15, y: s.y + s.height * 0.75 });
    await record(d, 'q-stage', 1, async () => {
      await hold(page, 600);
      await glide(page, { x: s.x + s.width * 0.5, y: s.y + s.height * 0.45 }, 2200);
      await glide(page, { x: s.x + s.width * 0.82, y: s.y + s.height * 0.5 }, 2200);
      await hold(page, 1200);
    }, r);
    await d.close();
  },

  /** Your weeks: the climb through the tiers, then the hover walks the weeks. */
  async 'q-weeks'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-panel', 60);
    const p = (await rect(page, '.spx-panel'))!;
    await jump(page, { x: p.x + p.width * 0.2, y: p.y + p.height + 40 });
    await record(d, 'q-weeks', 1, async () => {
      await hold(page, 500);
      await glide(page, { x: p.x + p.width * 0.2, y: p.y + p.height * 0.55 }, 900);
      markOf(d, 'sweep');
      await glide(page, { x: p.x + p.width * 0.85, y: p.y + p.height * 0.5 }, 4200);
      await hold(page, 1000);
    }, { panel: p });
    await d.close();
  },

  /** Earn more, boosted markets, then every week, scrolled. */
  async 'q-every'() {
    const d = await openPoints();
    const { page } = d;
    await scrollTo(page, '.spx-earn', 80);
    await jump(page, { x: 1500, y: 950 });
    await record(d, 'q-every', 1, async () => {
      await hold(page, 800);
      await roll(page, 900, 3800);
      await hold(page, 1200);
    }, await rects(page, { earn: '.spx-earn' }));
    await d.close();
  },
};

const want = process.argv.slice(2);
for (const s of want.length ? want : ['look']) {
  if (!SHOTS[s]) throw new Error(`no take ${s}: ${Object.keys(SHOTS).join(', ')}`);
  await SHOTS[s]!();
}
writeFileSync(join(OUT, 'sopoints2-last.txt'), want.join(' '));
