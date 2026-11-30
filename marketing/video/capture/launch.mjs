/**
 * Real footage for the launch film: the live site driven by a script, read-only, no wallet, nothing
 * signed. Every painted frame is kept with its time and encoded to a constant 60 fps file, so motion
 * inside the product is as smooth in the film as on screen.
 *
 * Slow capture: some pages paint only a few frames a second under capture. For those the page's clock,
 * its CSS animations and the hand all run SLOW times slower while recording, and the file plays them
 * back at normal speed: real frames at 60 fps, the same data. Live data then runs SLOW times faster in
 * the file, so a shot of a live book stays at 1 or 2.
 *
 *   node marketing/video/capture/launch.mjs trade heatmap liqmap copy setup news custom algo bots
 *
 * Footage goes outside the repo and outside OneDrive (it would upload otherwise):
 *   ~/vd-video-deps/takes/<shot>.mp4 and <shot>.json (the panels' rectangles, whole panels
 *   only, so the film can frame them with nothing cut at an edge).
 * The page's download is held to 2 MB/s (the laptop's cap). The pointer is a drawn one: headless Chrome
 * paints none.
 */
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(HERE, '..', '..', '..', 'apps', 'web', 'package.json'));
const { chromium } = require('playwright-core');

const DEPS = join(homedir(), 'vd-video-deps');
const OUT = join(DEPS, 'takes');
const FFMPEG = join(DEPS, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WEB = process.env.VD_WEB || 'https://www.valuedesk.so';
const VIEW = { width: 1920, height: 1080 };
const DSF = 1.5;
const FPS = 60;

/** The page's animation clock, scalable: performance.now and the rAF time, continuous over a change. */
const CLOCK = () => {
  const now = performance.now.bind(performance);
  const raf = window.requestAnimationFrame.bind(window);
  let slow = 1; let r0 = now(); let v0 = r0;
  const virt = (r) => v0 + (r - r0) / slow;
  performance.now = () => virt(now());
  window.requestAnimationFrame = (cb) => raf((ts) => cb(virt(ts)));
  window.__filmSlow = (s) => { const r = now(); v0 = virt(r); r0 = r; slow = s; };
};

const CURSOR = () => {
  const paint = () => {
    if (document.getElementById('__film_cursor')) return;
    const c = document.createElement('div');
    c.id = '__film_cursor';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2.5 19.5 12l-7 1.6-3.4 6.4z" fill="#fff" stroke="#000" stroke-opacity=".55" stroke-width="1.1" stroke-linejoin="round"/></svg>';
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 3px 8px rgba(0,0,0,.55));transition:scale .12s ease-out;transform:translate(-400px,-400px)';
    document.documentElement.append(c);
    addEventListener('mousemove', (e) => { c.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; }, true);
    addEventListener('mousedown', () => { c.style.scale = '.86'; }, true);
    addEventListener('mouseup', () => { c.style.scale = '1'; }, true);
  };
  if (document.documentElement) paint(); else addEventListener('DOMContentLoaded', paint);
};

let SEED = 'trade';
async function open(path, web = WEB, routes = null) {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--disable-frame-rate-limit'],
  });
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: DSF, locale: 'en-US', timezoneId: 'UTC' });
  await ctx.addInitScript(() => {
    localStorage.setItem('vd.site.terms.look', JSON.stringify('2026-10-28'));
    localStorage.setItem('vd.consent.analytics.v1', JSON.stringify({ allowed: false, at: 1 }));
    localStorage.setItem('vs.setup.done', '1');
    // The app's own setting, for a film seen worldwide: 1,234.56 (the app's default is 1.234,56).
    localStorage.setItem('vs.numberFormat', 'comma-dot');
  });
  await ctx.addInitScript(CURSOR);
  await ctx.addInitScript(CLOCK);
  // The trade page as a visitor can arrange it (the app's own layout store): the trading panels fill
  // the window, as the account panels are only an empty "No wallet connected" without a wallet.
  await ctx.addInitScript(({ layout, hidden }) => {
    localStorage.setItem('ot.dashboard.trade', JSON.stringify({
      v: 13, layouts: { lg: layout }, hidden, shown: [], locked: true, activeSlot: 'trade', seeded: ['trade', 'news'], lockV: 1,
      slots: [
        { id: 'trade', name: 'Trade', icon: 'trade', layouts: { lg: layout }, hidden, shown: [] },
        { id: 'news', name: 'News', icon: 'news', blank: true, hidden: [], shown: ['news', 'chart', 'exec'],
          layouts: { lg: [{ i: 'chart', x: 0, y: 0, w: 22, h: 90 }, { i: 'news', x: 22, y: 0, w: 16, h: 90 }, { i: 'exec', x: 38, y: 0, w: 10, h: 90 }] } },
      ],
    }));
  }, SEED === 'heat' ? {
    hidden: ['positions', 'account', 'exec'],
    layout: [
      { i: 'markets', x: 0, y: 0, w: 38, h: 6 },
      { i: 'chart', x: 0, y: 6, w: 38, h: 84 },
      { i: 'book', x: 38, y: 0, w: 10, h: 90 },
    ],
  } : {
    hidden: ['positions', 'account'],
    layout: [
      { i: 'markets', x: 0, y: 0, w: 28, h: 6 },
      { i: 'chart', x: 0, y: 6, w: 28, h: 84 },
      { i: 'book', x: 28, y: 0, w: 10, h: 90 },
      { i: 'exec', x: 38, y: 0, w: 10, h: 90 },
    ],
  });
  if (routes) await routes(ctx);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: 2_000_000, uploadThroughput: 1_000_000 });
  await page.goto(web + path, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  await page.waitForTimeout(8000);
  await page.addStyleTag({ content: '[class*="devp"]{display:none!important} .toasts{display:none!important} ::selection{background:transparent!important}' });
  await page.getByRole('button', { name: /^Just look around$/ }).click({ timeout: 800 }).catch(() => {});
  return { browser, page, cdp };
}

/** Every painted frame while `act` runs, then one constant-rate file. */
let SLOW = 1;
async function record(cdp, shot, act, page) {
  const dir = join(OUT, `_${shot}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const frames = [];
  const min = 1000 / (FPS * 1.05) / SLOW;
  let last = -1e9;
  const onFrame = async (e) => {
    const t = e.metadata.timestamp * 1000;
    if (t - last >= min) {
      last = t;
      const f = `f${String(frames.length).padStart(6, '0')}.jpg`;
      writeFileSync(join(dir, f), Buffer.from(e.data, 'base64'));
      frames.push({ f, t });
    }
    await cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {});
  };
  cdp.on('Page.screencastFrame', onFrame);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1, maxWidth: VIEW.width * DSF, maxHeight: VIEW.height * DSF });
  if (SLOW > 1 && page) {
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / SLOW });
    await page.evaluate((s) => window.__filmSlow(s), SLOW);
  }
  await act();
  await cdp.send('Page.stopScreencast');
  cdp.off('Page.screencastFrame', onFrame);
  const list = frames.map((x, i) => `file '${x.f}'\nduration ${(((frames[i + 1]?.t ?? x.t + 16.7 * SLOW) - x.t) / SLOW / 1000).toFixed(5)}`).join('\n');
  writeFileSync(join(dir, 'list.txt'), `ffconcat version 1.0\n${list}\n`);
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', '-g', '30', join(OUT, `${shot}.mp4`)], { cwd: dir });
  if (r.status !== 0) throw new Error(String(r.stderr));
  const gaps = frames.slice(1).map((x, i) => x.t - frames[i].t).sort((a, b) => a - b);
  console.log(shot, `${frames.length} frames, ${((frames.at(-1).t - frames[0].t) / 1000 / SLOW).toFixed(1)} s in the film, gap p50 ${(gaps[Math.floor(gaps.length * 0.5)] / SLOW).toFixed(0)} p99 ${(gaps[Math.floor(gaps.length * 0.99)] / SLOW).toFixed(0)} ms`);
  rmSync(dir, { recursive: true, force: true });
}

const ease = (k) => k * k * k * (k * (k * 6 - 15) + 10);
let at = { x: 960, y: 540 };
/** A person's hand: one smooth arc from where the pointer is. Sends one move per painted frame. */
async function glide(page, to, ms = 900) {
  const from = at;
  const bow = Math.min(60, Math.hypot(to.x - from.x, to.y - from.y) * 0.08);
  ms *= SLOW;
  const steps = Math.max(2, Math.round(ms / 8));
  const t0 = Date.now();
  for (let i = 1; i <= steps; i++) {
    const k = Math.min(1, (Date.now() - t0) / ms);
    const e = ease(k);
    await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e - Math.sin(k * Math.PI) * bow);
    if (k >= 1) break;
    await page.waitForTimeout(4);
  }
  await page.mouse.move(to.x, to.y);
  at = to;
}
const hold = (page, ms) => page.waitForTimeout(ms * SLOW);
const center = async (loc) => { const b = await loc.boundingBox(); if (!b) throw new Error('no box'); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
/** Travel to a control, then press it. */
async function press(page, loc, ms = 800) { const c = await center(loc); await glide(page, c, ms); await hold(page, 110); await page.mouse.down(); await hold(page, 70); await page.mouse.up(); await hold(page, 90); }
/** Wheel in small notches, so the app's own zoom reads as one move. */
async function wheel(page, dy, ms) { const n = Math.round((ms * SLOW) / 16); for (let i = 0; i < n; i++) { await page.mouse.wheel(0, dy / n); await page.waitForTimeout(12); } }
const boxes = async (page, sel) => {
  const out = {};
  for (const [k, s] of Object.entries(sel)) { const b = await page.locator(s).first().boundingBox().catch(() => null); if (b) out[k] = b; }
  return out;
};
const meta = (shot, data) => writeFileSync(join(OUT, `${shot}.json`), JSON.stringify({ view: VIEW, dsf: DSF, ...data }, null, 1));

/** Slow factor per shot, from the paint rate each page reached in a test take. */
const RATE = { trade: 2, algo: 2, hero: 8, copy: 20, setup: 20, news: 3, custom: 3, heatmap: 4, liqmap: 3, bots: 3 };

const SHOTS = {
  async trade() {
    const { browser, page, cdp } = await open('/trade');
    const chart = await page.locator('.kc-toolbar').first().boundingBox();
    const tf = (t) => page.locator('.kc-toolbar').getByText(t, { exact: true }).first();
    at = { x: 1500, y: 620 }; await page.mouse.move(at.x, at.y);
    const items = await page.evaluate(() => [...document.querySelectorAll('.react-grid-item')].map((el) => { const b = el.getBoundingClientRect(); return { t: el.textContent.slice(0, 60), x: b.x, y: b.y, width: b.width, height: b.height, oe: !!el.querySelector('.panel.oe') }; }));
    const ticket = items.find((i) => i.oe);
    const book = items.find((i) => /Order Book/.test(i.t));
    meta('trade', { panels: { ticket, book } });
    SLOW = RATE.trade ?? 1;
    await record(cdp, 'trade', async () => {
      await hold(page, 500);
      await glide(page, { x: 640, y: 420 }, 1300);
      await hold(page, 250);
      await press(page, tf('15m'), 800);
      await hold(page, 1400);
      await glide(page, { x: 700, y: 430 }, 700);
      await wheel(page, -120, 800);
      await hold(page, 300);
      await page.mouse.down();
      await glide(page, { x: 800, y: 410 }, 900);
      await page.mouse.up();
      await hold(page, 400);
      await press(page, tf('1H'), 900);
      await hold(page, 1300);
      await glide(page, { x: 1340, y: 300 }, 1000);
      await glide(page, { x: 1340, y: 560 }, 1100);
      const t = page.locator('.panel.oe');
      await press(page, t.getByText('Market', { exact: true }).first(), 800);
      await hold(page, 500);
      await press(page, t.getByText('Limit', { exact: true }).first(), 450);
      await hold(page, 500);
      await press(page, t.getByText('Short', { exact: true }).first(), 600);
      await hold(page, 800);
      await press(page, t.getByText('Long', { exact: true }).first(), 500);
      await hold(page, 500);
    }, page);
    SLOW = 1;
    console.log('toolbar', chart);
    await browser.close();
  },

  async heatmap() {
    SEED = 'heat';
    const { browser, page, cdp } = await open('/trade');
    SEED = 'trade';
    await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
    await hold(page, 3000);
    await page.locator('.lqm-seg button', { hasText: 'Historical' }).click({ force: true });
    await hold(page, 2000);
    await page.locator('.lqm').getByText('15m', { exact: true }).first().click({ force: true }).catch(() => {});
    await hold(page, 14000);
    const lqm = await page.locator('.lqm').first().boundingBox();
    meta('heatmap', { panels: { lqm } });
    at = { x: lqm.x + lqm.width * 0.2, y: lqm.y + lqm.height * 0.45 }; await page.mouse.move(at.x, at.y);
    SLOW = RATE.heatmap ?? 1;
    await record(cdp, 'heatmap', async () => {
      await hold(page, 400);
      await glide(page, { x: lqm.x + lqm.width * 0.7, y: lqm.y + lqm.height * 0.55 }, 2600);
      await wheel(page, -540, 1400);
      await hold(page, 900);
      await glide(page, { x: lqm.x + lqm.width * 0.55, y: lqm.y + lqm.height * 0.38 }, 1600);
      await hold(page, 500);
      await page.mouse.down();
      await glide(page, { x: lqm.x + lqm.width * 0.72, y: lqm.y + lqm.height * 0.42 }, 1300);
      await page.mouse.up();
      await glide(page, { x: lqm.x + lqm.width * 0.82, y: lqm.y + lqm.height * 0.6 }, 1500);
      await hold(page, 600);
    }, page);
    SLOW = 1;
    await browser.close();
  },

  async liqmap() {
    SEED = 'heat';
    const { browser, page, cdp } = await open('/trade');
    SEED = 'trade';
    await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
    await hold(page, 3000);
    await page.locator('.lqm-seg button', { hasText: 'Live' }).click({ force: true });
    await hold(page, 4000);
    const lqm = await page.locator('.lqm').first().boundingBox();
    meta('liqmap', { panels: { lqm } });
    at = { x: lqm.x + lqm.width * 0.12, y: lqm.y + lqm.height * 0.6 }; await page.mouse.move(at.x, at.y);
    SLOW = RATE.liqmap ?? 1;
    await record(cdp, 'liqmap', async () => {
      await hold(page, 300);
      await glide(page, { x: lqm.x + lqm.width * 0.45, y: lqm.y + lqm.height * 0.62 }, 2200);
      await glide(page, { x: lqm.x + lqm.width * 0.88, y: lqm.y + lqm.height * 0.5 }, 2400);
      await press(page, page.locator('.lqm-seg button', { hasText: 'Chart' }), 1000);
      await hold(page, 3000);
      await glide(page, { x: lqm.x + lqm.width * 0.6, y: lqm.y + lqm.height * 0.5 }, 1400);
      await glide(page, { x: lqm.x + lqm.width * 0.8, y: lqm.y + lqm.height * 0.62 }, 1400);
      await hold(page, 500);
    }, page);
    SLOW = 1;
    await browser.close();
  },

  /** The headline and the whale, the page's own, with the cards off so the page paints at full rate. */
  async hero() {
    const { browser, page, cdp } = await open('/copy');
    await page.addStyleTag({ content: '.cpy-grid,.cpy-toolbar,.cpy-hero ~ *{display:none!important}' });
    await hold(page, 1500);
    const hero = await page.locator('.cpy-hero').first().boundingBox();
    const whale = await page.locator('.cpy-whale').first().boundingBox();
    meta('hero', { panels: { hero, whale } });
    SLOW = RATE.hero ?? 1;
    at = { x: whale.x - 120, y: whale.y + 40 }; await page.mouse.move(at.x, at.y);
    await record(cdp, 'hero', async () => {
      await glide(page, { x: whale.x + whale.width * 0.3, y: whale.y + whale.height * 0.4 }, 2400);
      await glide(page, { x: whale.x + whale.width * 0.72, y: whale.y + whale.height * 0.3 }, 2400);
      await glide(page, { x: whale.x + whale.width * 0.5, y: whale.y + whale.height * 0.72 }, 2400);
      await glide(page, { x: whale.x + whale.width * 0.2, y: whale.y + whale.height * 0.55 }, 2400);
    }, page);
    SLOW = 1;
    await browser.close();
  },

  /** Two whole rows of real traders. The whale sits behind them on the page; here it is off, so hovers paint at full rate. */
  async copy() {
    const { browser, page, cdp } = await open('/copy');
    await page.addStyleTag({ content: '.cpy-whale{display:none!important} .cpy-grid .cpy-card{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}' });
    await hold(page, 3000);
    const bounds = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.cpy-grid .cpy-card')].map((c) => c.getBoundingClientRect());
      const tops = [...new Set(cards.map((c) => Math.round(c.top)))].sort((a, b) => a - b);
      const row2 = cards.filter((c) => Math.round(c.top) === tops[1]);
      const bar = document.querySelector('.cpy-toolbar')?.getBoundingClientRect();
      return { left: Math.min(...cards.map((c) => c.left)), right: Math.max(...cards.map((c) => c.right)), top: bar?.top ?? tops[0], bottom: Math.max(...row2.map((c) => c.bottom)), tops };
    });
    meta('copy', { panels: { grid: { x: bounds.left, y: bounds.top, width: bounds.right - bounds.left, height: bounds.bottom - bounds.top } } });
    at = { x: 300, y: 560 }; await page.mouse.move(at.x, at.y);
    SLOW = RATE.copy ?? 1;
    await record(cdp, 'copy', async () => {
      await hold(page, 500);
      await glide(page, { x: 650, y: 610 }, 800);
      await hold(page, 450);
      await glide(page, { x: 1330, y: 640 }, 900);
      await hold(page, 450);
      await glide(page, { x: 1000, y: 860 }, 800);
      await hold(page, 450);
      await press(page, page.locator('.cpy').getByText('Counter-trade').first(), 1000);
      await hold(page, 1500);
      await glide(page, { x: 660, y: 620 }, 700);
      await hold(page, 400);
      await press(page, page.locator('.cpy').getByText('Top traders').first(), 800);
      await hold(page, 1200);
    }, page);
    SLOW = 1;
    await browser.close();
  },

  async setup() {
    const { browser, page, cdp } = await open('/copy');
    await page.addStyleTag({ content: '.cpy-whale{display:none!important} .cpy-grid .cpy-card{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}' });
    await page.locator('.cpy-copybtn--copy').first().click({ force: true });
    await hold(page, 11000);
    const dlg = await page.getByRole('dialog').first().boundingBox();
    meta('setup', { panels: { dialog: dlg } });
    at = { x: dlg.x + dlg.width * 0.3, y: dlg.y + dlg.height * 0.5 }; await page.mouse.move(at.x, at.y);
    const d = page.getByRole('dialog').first();
    SLOW = RATE.setup ?? 1;
    await record(cdp, 'setup', async () => {
      await hold(page, 500);
      await press(page, d.getByText('2x', { exact: true }).first(), 1000);
      await hold(page, 800);
      await press(page, d.getByText('3x', { exact: true }).first(), 450);
      await hold(page, 800);
      await press(page, d.getByText('10x', { exact: true }).first(), 800);
      await hold(page, 800);
      await press(page, d.getByText('Counter-trade').first(), 1000);
      await hold(page, 1300);
      await press(page, d.getByText('Copy', { exact: true }).first(), 600);
      await hold(page, 1200);
      await press(page, d.getByRole('button', { name: 'Next', exact: true }), 1000);
      await hold(page, 1500);
    }, page);
    SLOW = 1;
    await browser.close();
  },

  async news() {
    const { browser, page, cdp } = await open('/trade');
    await page.getByRole('button', { name: 'News terminal' }).first().dispatchEvent('click');
    await hold(page, 9000);
    const nw = await page.locator('.nw').first().boundingBox();
    meta('news', { panels: { nw } });
    at = { x: nw.x + nw.width * 0.6, y: nw.y + nw.height * 0.4 }; await page.mouse.move(at.x, at.y);
    const n = page.locator('.nw').first();
    SLOW = RATE.news ?? 1;
    await record(cdp, 'news', async () => {
      await hold(page, 500);
      await wheel(page, 700, 1800);
      await hold(page, 400);
      await press(page, n.getByText('Hot').first(), 800);
      await hold(page, 1200);
      await wheel(page, 500, 1300);
      await press(page, n.getByText('Calendar').first(), 800);
      await hold(page, 2200);
      await glide(page, { x: nw.x + nw.width * 0.5, y: nw.y + nw.height * 0.6 }, 800);
      await wheel(page, 500, 1300);
      await hold(page, 700);
    }, page);
    SLOW = 1;
    await browser.close();
  },

  async custom() {
    const { browser, page, cdp } = await open('/trade');
    at = { x: 300, y: 500 }; await page.mouse.move(at.x, at.y);
    // The rail's + opens a new layout in edit mode, with the widget library beside it.
    SLOW = RATE.custom ?? 1;
    await record(cdp, 'custom', async () => {
      await hold(page, 500);
      await glide(page, { x: 33, y: 177 }, 900);
      await hold(page, 120); await page.mouse.down(); await hold(page, 70); await page.mouse.up();
      await hold(page, 1500);
      const lib = page.getByText('Price chart', { exact: true }).first();
      const drop = async (name, x, y) => {
        const from = await center(page.getByText(name, { exact: true }).first());
        await glide(page, { x: from.x, y: from.y - 60 }, 800);
        await hold(page, 120);
        await page.mouse.down();
        await glide(page, { x, y }, 1100);
        await hold(page, 200);
        await page.mouse.up();
        await hold(page, 700);
      };
      await lib.waitFor({ timeout: 4000 });
      await drop('Price chart', 620, 400);
      await drop('Order book', 1150, 400);
      await drop('Order entry', 1400, 300);
      await drop('Liquidation heatmap', 620, 700);
      await hold(page, 1000);
    }, page);
    SLOW = 1;
    await browser.close();
  },

  async algo() {
    const { browser, page, cdp } = await open('/trade');
    const t = page.locator('.panel.oe').first();
    const box = await t.boundingBox();
    at = { x: 1200, y: 500 }; await page.mouse.move(at.x, at.y);
    SLOW = RATE.algo ?? 1;
    await record(cdp, 'algo', async () => {
      await hold(page, 400);
      await press(page, t.getByText('Algo', { exact: true }).first(), 900);
      await hold(page, 500);
      const items = await page.locator('.oe-pop button, .menu-popup button').all();
      console.log('algo kinds', items.length);
      const menu = await page.locator('.oe-pop, .menu-popup').first().boundingBox();
      meta('algo', { panels: { ticket: box, menu } });
      for (const i of [2, 3, 5, 4, 7, 9, 8, 11, 13, 12]) { await glide(page, await center(items[i]), 240); await hold(page, 70); }
      await press(page, page.locator('.oe-pop button, .menu-popup button').filter({ hasText: 'Scale' }).first(), 600);
      await hold(page, 900);
      await press(page, t.getByText('Advanced', { exact: false }).first(), 800);
      await hold(page, 700);
      const d = () => page.locator('[role=dialog]').last();
      await press(page, d().getByText('Runs on', { exact: true }).first(), 700);
      await hold(page, 500);
      await press(page, d().getByRole('switch', { name: /Practice run/ }), 700);
      await hold(page, 800);
      await press(page, d().getByText('Order', { exact: true }).first(), 600);
      await hold(page, 300);
      const inp = d().locator('input').first();
      await press(page, inp, 500);
      await page.keyboard.type('0.5', { delay: 130 });
      await hold(page, 500);
      await press(page, d().getByText('Preview', { exact: true }).first(), 700);
      const dlg = await d().boundingBox();
      meta('algo', { panels: { ticket: box, menu, dialog: dlg } });
      await glide(page, { x: dlg.x + dlg.width * 0.62, y: dlg.y + dlg.height * 0.55 }, 900);
      await hold(page, 6500);
    }, page);
    SLOW = 1;
    await page.screenshot({ path: join(OUT, 'algo-end.jpg'), type: 'jpeg', quality: 70 });
    await browser.close();
  },

  async bots() {
    const web = process.env.VD_BETA_WEB || 'http://localhost:5181';
    const { browser, page, cdp } = await open('/bots', web, (ctx) => ctx.route('**/api/beta/me', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ channel: 'beta', listed: true, wallet: '0x0000000000000000000000000000000000000001' }) })));
    await hold(page, 4000);
    await page.screenshot({ path: join(OUT, 'bots.jpg'), type: 'jpeg', quality: 80 });
    at = { x: 500, y: 300 }; await page.mouse.move(at.x, at.y);
    SLOW = RATE.bots ?? 1;
    await record(cdp, 'bots', async () => {
      await hold(page, 500);
      await glide(page, { x: 1100, y: 500 }, 2200);
      await wheel(page, 300, 1400);
      await glide(page, { x: 800, y: 700 }, 2000);
      await hold(page, 500);
    }, page);
    SLOW = 1;
    await browser.close();
  },
};

mkdirSync(OUT, { recursive: true });
for (const shot of process.argv.slice(2)) {
  if (!SHOTS[shot]) throw new Error(`no shot "${shot}": ${Object.keys(SHOTS).join(', ')}`);
  try { await SHOTS[shot](); } catch (e) { console.log('FAILED', shot, String(e.message).split('\n')[0]); }
}
console.log('files', readdirSync(OUT).filter((f) => !f.startsWith('_')).join(' '));
process.exit(0);
