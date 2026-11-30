/**
 * SoPoints launch takes (owner 2026-11-16): the /points page of feat/bots with a demo SoDEX account.
 * The week schedule (names, start, end, payout, users per week) is SoDEX's real one; the wallet's
 * volumes, points, ranks and squad are DEMO figures that follow the fitted rule (points =
 * (own + referral) x (1 + squad %)). The public feeds (week, boosted markets, squad steps, venue volume)
 * are SoDEX's live answers. Nothing is signed for real: the sign-in relay and personal_sign are answered
 * in this browser, and the page's week log (POST) never leaves it (demoKit answers every non-GET).
 *
 * From apps/web (main checkout), with the feat/bots web on 5180:
 *   VD_WEB=http://localhost:5180 npx tsx ../../marketing/video/capture/sopoints.mts look
 *   VD_WEB=http://localhost:5180 npx tsx ../../marketing/video/capture/sopoints.mts p-signin p-week ...
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
import { OUT, glide, hold, jump, markOf, openDemo, press, record, settled, connectWallet, type Demo } from './demoKit.mts';

const BIZ = 'alpha-biz.sodex.dev';
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const ok = (data: unknown) => ({ status: 200, contentType: 'application/json', headers: H, body: JSON.stringify({ code: 0, msg: 'success', data }) });

/* SoDEX's Layer 1 schedule: [weekNo, start, end, payout, users]. Week 11 is live. */
const L1: Array<[number, number, number, number, number]> = [
  [1, 1788264000, 1788868799, 1789128000, 216827], [2, 1788868800, 1789473599, 1789732800, 218568], [3, 1789473600, 1790078399, 1790337600, 220100],
  [4, 1790078400, 1790683199, 1790942400, 221297], [5, 1790683200, 1791287999, 1791547200, 222313], [6, 1791288000, 1791892799, 1792152000, 223051],
  [7, 1791892800, 1792497599, 1792756800, 223848], [8, 1792497600, 1793102399, 1793361600, 224491], [9, 1793102400, 1793707199, 1793966400, 225271],
  [10, 1793707200, 1794311999, 1794571200, 225876], [11, 1794312000, 1794916799, 1795176000, 0],
];
/* Demo wallet, week by week: [futures $, spot $, OI $, account $, squad %, points, referral points, rank]. */
const MINE: Array<[number, number, number, number, number, number, number, number]> = [
  [182_400, 0, 1_420, 6_210, 10, 412, 0, 4_210], [264_100, 3_120, 2_080, 7_840, 10, 528, 12, 3_360], [341_300, 0, 2_610, 9_420, 15, 694, 26, 2_480],
  [298_700, 8_440, 2_230, 11_120, 15, 611, 31, 2_890], [452_200, 12_050, 3_380, 13_640, 20, 842, 48, 1_940], [517_600, 9_810, 3_910, 16_230, 20, 913, 63, 1_720],
  [486_300, 21_400, 4_120, 18_410, 25, 948, 77, 1_610], [603_900, 17_250, 4_640, 20_820, 25, 1_086, 92, 1_290], [688_400, 24_300, 5_210, 22_930, 25, 1_174, 104, 1_150],
  [742_100, 31_200, 5_820, 25_040, 30, 1_302, 121, 980], [318_600, 11_900, 5_640, 25_310, 30, 0, 0, 0],
];
const pct = (rank: number, users: number) => {
  const p = (rank / users) * 100;
  return `Top ${p < 1 ? p.toFixed(2) : p.toFixed(1)}%`;
};
const layer1 = () => L1.map(([no, s, e, d, users], i) => {
  const [fut, spot, oi, acct, bonus, points, ref, rank] = MINE[i]!;
  const live = no === 11;
  return {
    weekNo: no, weekName: `Week ${no}`, status: live ? 'LIVE' : 'COMPLETED', weekStartTime: s, weekEndTime: e, distributionTime: d, isLive: live,
    spotVolume: spot, futuresVolume: fut,
    futuresVolumeWeightDetails: no >= 9 ? [{ marketType: 'FUTURES', symbol: 'SOL-USD', coefficient: '1.2', rawVolumeU: String(Math.round(fut * 0.14)), weightedVolumeU: String(Math.round(fut * 0.14 * 1.2)) }] : [],
    vaultHolding: 0, wealthTvl: no >= 6 ? 250 : 0, oi, accountValue: acct,
    teamWeekVolume: Math.round(fut * 3.1), teamWindowVolume: Math.round(fut * 11.4), totalBonusPct: bonus,
    points, referralPoints: ref, pointsStatus: live ? 'TBD' : 'CONFIRMED', rank, totalUser: users, rankPercentile: live ? '' : pct(rank, users),
  };
});
/* Season 1 (v1 list, newest first): SoDEX's weeks; the demo wallet starts in week 12. */
const S1_WEEKS: Array<[string, number, number, number]> = [
  ['Week 26', 1784937600, 1785542399, 213361], ['Week 25', 1784332800, 1784937599, 213170], ['Week 24', 1783728000, 1784332799, 212921],
  ['Week 23', 1783123200, 1783727999, 212717], ['Week 22', 1782518400, 1783123199, 212387], ['Week 21', 1781913600, 1782518399, 211952],
  ['Week 20', 1781308800, 1781913599, 0], ['Week 19', 1780704000, 1781308799, 0], ['Week 18', 1780099200, 1780703999, 0], ['Week 17', 1779494400, 1780099199, 0],
  ['Week 16', 1778889600, 1779494399, 0], ['Week 15', 1778284800, 1778889599, 0], ['Week 14', 1777680000, 1778284799, 0], ['Week 13', 1777075200, 1777679999, 0],
  ['Week 12', 1776470400, 1777075199, 0], ['Week 11', 1775865600, 1776470399, 0], ['Week 10', 1775260800, 1775865599, 0], ['Week 9', 1774656000, 1775260799, 0],
  ['Week 8', 1774051200, 1774655999, 0], ['Week 7', 1773446400, 1774051199, 0], ['Week 6', 1772841600, 1773446399, 0], ['Week 5', 1772236800, 1772841599, 0],
  ['Week 4', 1771632000, 1772236799, 0], ['Week 3', 1771027200, 1771631999, 0], ['Week 2', 1770422400, 1771027199, 0], ['Week 1', 1769817600, 1770422399, 0],
  ['Closed Alpha', 1759708800, 1769817599, 0],
];
const S1_PTS: Record<string, [number, number]> = { // points, futures volume
  'Week 12': [96, 41_000], 'Week 13': [148, 72_000], 'Week 14': [171, 88_000], 'Week 15': [133, 61_000], 'Week 16': [204, 112_000], 'Week 17': [238, 131_000],
  'Week 18': [262, 149_000], 'Week 19': [219, 118_000], 'Week 20': [287, 167_000], 'Week 21': [311, 184_000], 'Week 22': [344, 206_000], 'Week 23': [326, 193_000],
  'Week 24': [362, 221_000], 'Week 25': [389, 238_000], 'Week 26': [486, 312_000],
};
const season1 = () => S1_WEEKS.map(([name, s, e, users]) => {
  const [points, fut] = S1_PTS[name] ?? [0, 0];
  const rank = points ? Math.round(52_000 / Math.pow(points, 0.62)) * 10 : 0;
  return { weekName: name, weekLabel: name, weekStartTime: s, weekEndTime: e, distributionTime: e + 259_201, spotVolume: Math.round(fut * 0.04), futuresVolume: fut,
    vaultHolding: 0, vaultHoldingsAvgHour: 0, oi: fut ? Math.round(fut / 140) : 0, accountValue: fut ? 3_000 + fut / 60 : 0, points, referralPoints: 0,
    pointsStatus: 'CONFIRMED', isLive: false, rank, totalUser: users };
});
const S1_TOTAL = Object.values(S1_PTS).reduce((a, [p]) => a + p, 0);
const L1_TOTAL = MINE.reduce((a, r) => a + r[5], 0);
const summary = () => ({
  totalPoints: S1_TOTAL + L1_TOTAL, basePoints: Math.round((S1_TOTAL + L1_TOTAL) * 0.8), boostPoints: Math.round((S1_TOTAL + L1_TOTAL) * 0.16),
  referralPoints: MINE.reduce((a, r) => a + r[6], 0), currentTier: 'Diamond', nextTier: 'Epic', nextTierPoints: 50_000, rank: 1_412, totalUser: 225_876,
});
const bonus = () => ({ eligible: true, teamMemberCount: 7, activeTeamCount: 4, isEarlyBird: false, windowRounds: 4, uplineTeamVolume: '2410000', downlineTeamVolume: '1180000', asOfTsMs: Date.now() });

/** The demo account's SoDEX answers and a sign-in that is answered here. */
export async function demoPoints(ctx: BrowserContext): Promise<void> {
  await ctx.route((u) => u.hostname === BIZ && u.pathname.startsWith('/biz/sopoints/'), async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: H, body: '' });
    const p = new URL(req.url()).pathname;
    if (p === '/biz/sopoints/v2/summary') return route.fulfill(ok(summary()));
    if (p === '/biz/sopoints/v2/week/list') return route.fulfill(ok(layer1()));
    if (p === '/biz/sopoints/v2/team/bonus') return route.fulfill(ok(bonus()));
    if (p === '/biz/sopoints/week/list') return route.fulfill(ok(season1()));
    return route.fallback();
  });
  // A demo invite code: the throwaway wallet has no SoDEX account, so the season card would say "Trade on SoDEX first".
  await ctx.route((u) => u.hostname === BIZ && u.pathname === '/biz/referral/public/referralCode', (route) => route.fulfill(ok({ referralCode: 'DESK7K' })));
  await ctx.route((u) => u.pathname.startsWith('/api/vs/sodex-auth/'), async (route) => {
    const p = new URL(route.request().url()).pathname;
    const body = p.endsWith('/nonce') ? { ok: true, message: 'Sign in to SoDEX' } : { ok: true, accessToken: 'demo-token' };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  // personal_sign answered with a placeholder: the relay above is local, so nothing checks it.
  await ctx.addInitScript(() => {
    const wrap = (p: { request?: (a: { method: string; params?: unknown[] }) => Promise<unknown>; __film?: boolean } | undefined) => {
      if (!p || p.__film || !p.request) return;
      const orig = p.request.bind(p);
      try { p.request = (a) => (a.method === 'personal_sign' ? Promise.resolve(`0x${'ab'.repeat(65)}`) : orig(a)); p.__film = true; } catch { /* frozen */ }
    };
    addEventListener('eip6963:announceProvider', (e) => wrap((e as CustomEvent).detail?.provider), true);
    const t = setInterval(() => wrap((window as unknown as { ethereum?: never }).ethereum), 50);
    setTimeout(() => clearInterval(t), 20_000);
  });
}

const STYLE = '[class*="devp"],.spm-lab,.chart-lab,.mn-note{display:none!important}';

async function openPoints(signed: boolean): Promise<Demo> {
  const d = await openDemo('/trade', { trading: false, before: demoPoints });
  const { page } = d;
  await connectWallet(page);
  await page.goto(page.url().replace(/\/trade.*$/, '/points'), { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: STYLE });
  if (signed) {
    await page.getByRole('button', { name: 'Show my SoPoints' }).click();
    await page.locator('.spm-card').first().waitFor({ state: 'visible', timeout: 30_000 });
  }
  await settled(page, 4000);
  await page.waitForTimeout(2500);
  return d;
}

const box = async (page: Page, sel: string) => {
  const l = page.locator(sel).first();
  await l.scrollIntoViewIfNeeded();
  return (await l.boundingBox())!;
};

/** Scroll so `sel` sits `top` px below the viewport top, and return every panel's rect then. */
async function frameAt(page: Page, sel: string, top = 90) {
  await page.evaluate(([s, t]) => {
    const el = document.querySelector(s as string);
    if (!el) return;
    const y = el.getBoundingClientRect().top + window.scrollY - (t as number);
    const sc = document.querySelector('.pf-page, main, .app-main') as HTMLElement | null;
    window.scrollTo(0, y);
    if (sc && sc.scrollHeight > sc.clientHeight) sc.scrollTop += el.getBoundingClientRect().top - (t as number);
  }, [sel, top]);
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    const r = (el: Element | null | undefined) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
    const duos = [...document.querySelectorAll('.spm-charts')];
    return { top: r(document.querySelector('.spm-top')), card: r(document.querySelector('.spm-card')), duo: duos.map(r), table: r(document.querySelector('.spm-weeks, .spm-table, table')), page: r(document.querySelector('.pf-page, main')) };
  });
}

/** Glide across a chart's plot so its hover readout walks the weeks. */
async function sweep(page: Page, r: { x: number; y: number; width: number; height: number }, ms: number) {
  await glide(page, { x: r.x + r.width * 0.12, y: r.y + r.height * 0.6 }, 700);
  await glide(page, { x: r.x + r.width * 0.88, y: r.y + r.height * 0.55 }, ms);
}

const SHOTS: Record<string, () => Promise<void>> = {
  /** What the page looks like: one full-page picture of each state, to plan the film. */
  async look() {
    for (const signed of [false, true]) {
      const d = await openPoints(signed);
      const f = join(OUT, `sopoints-look-${signed ? 'in' : 'out'}.png`);
      await d.page.screenshot({ path: f, fullPage: true });
      console.log(f, JSON.stringify(await frameAt(d.page, '.pf-page, main')));
      await d.close();
    }
  },

  /** Signed out: one click, one free signature, the page fills with the wallet's SoPoints. */
  async 'p-signin'() {
    const d = await openPoints(false);
    const { page } = d;
    const btn = page.getByRole('button', { name: 'Show my SoPoints' });
    const b = await box(page, '.sdx-signin');
    await jump(page, { x: b.x + b.width * 0.4, y: b.y + b.height + 160 });
    await record(d, 'p-signin', 2, async () => {
      await hold(page, 900);
      markOf(d, 'press');
      await press(page, btn, 1300);
      await page.locator('.spm-card').first().waitFor({ state: 'visible', timeout: 30_000 });
      markOf(d, 'filled');
      await page.evaluate(() => window.scrollTo(0, 0));
      await hold(page, 3200);
    }, { signin: b });
    await d.close();
  },

  /** Tier card and season card, the pointer over Share. */
  async 'p-card'() {
    const d = await openPoints(true);
    const { page } = d;
    const r = await frameAt(page, '.spm-top', 110);
    const c = r.card!;
    await jump(page, { x: c.x + c.width * 0.3, y: c.y + c.height * 0.8 });
    await record(d, 'p-card', 1, async () => {
      await hold(page, 600);
      await glide(page, { x: c.x + c.width * 0.85, y: c.y + c.height * 0.2 }, 2600);
      await hold(page, 1600);
    }, r);
    await d.close();
  },

  ...Object.fromEntries([0, 1, 2, 3].map((k) => [`p-duo${k}`, async () => {
    const d = await openPoints(true);
    const { page } = d;
    await page.evaluate((i) => { document.querySelectorAll('.spm-charts')[i]?.scrollIntoView({ block: 'center' }); }, k);
    await page.waitForTimeout(900);
    const r = await page.evaluate((i) => {
      const el = document.querySelectorAll('.spm-charts')[i]!; const b = el.getBoundingClientRect();
      const kids = [...el.children].map((c) => { const x = c.getBoundingClientRect(); return { x: x.x, y: x.y, width: x.width, height: x.height }; });
      return { duo: { x: b.x, y: b.y, width: b.width, height: b.height }, left: kids[0], right: kids[1] };
    }, k);
    await jump(page, { x: r.left!.x + 40, y: r.left!.y + r.left!.height + 80 });
    await record(d, `p-duo${k}`, 1, async () => {
      await hold(page, 500);
      await sweep(page, r.left!, 3200);
      await hold(page, 400);
      await sweep(page, r.right!, 3200);
      await hold(page, 800);
    }, r);
    await d.close();
  }])),

  /** The week table and How to earn more, scrolled through slowly. */
  async 'p-table'() {
    const d = await openPoints(true);
    const { page } = d;
    const r = await page.evaluate(() => { const el = document.querySelectorAll('.spm-charts'); const last = el[el.length - 1]!; last.scrollIntoView({ block: 'start' }); const b = last.getBoundingClientRect(); return { y: b.y + b.height }; });
    await page.waitForTimeout(900);
    await jump(page, { x: 1400, y: 900 });
    await record(d, 'p-table', 1, async () => {
      await hold(page, 500);
      for (let i = 0; i < 90; i++) { await page.mouse.wheel(0, 9); await page.waitForTimeout(16); }
      await hold(page, 1200);
    }, r);
    await d.close();
  },
};

const want = process.argv.slice(2);
for (const s of want.length ? want : ['look']) {
  if (!SHOTS[s]) throw new Error(`no take ${s}: ${Object.keys(SHOTS).join(', ')}`);
  await SHOTS[s]!();
}
writeFileSync(join(OUT, 'sopoints-last.txt'), want.join(' '));
