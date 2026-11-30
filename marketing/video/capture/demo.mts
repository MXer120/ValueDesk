/**
 * Feature takes on the demo desk (demoKit.mts), each a real walk through one feature, slower and closer
 * than the first film (owner 2026-11-06). From apps/web:
 *
 *   npx tsx ../../marketing/video/capture/demo.mts d-trade d-algo d-heat d-flow d-copy d-cohorts
 *
 * The dev web must run (launch.json valuescan-web; VD_WEB if not on 5181).
 */
import { center, glide, hold, jump, markOf, openDemo, press, record, setView, settled, type, wheel, type Demo } from './demoKit.mts';

const WIDE = JSON.stringify({
  v: 13, layouts: { lg: [{ i: 'markets', x: 0, y: 0, w: 48, h: 6 }, { i: 'chart', x: 0, y: 6, w: 48, h: 84 }] }, hidden: ['positions', 'account', 'exec', 'book'], shown: [], locked: true, activeSlot: 'trade', seeded: ['trade', 'news'], lockV: 1,
  slots: [
    { id: 'trade', name: 'Trade', icon: 'trade', layouts: { lg: [{ i: 'markets', x: 0, y: 0, w: 48, h: 6 }, { i: 'chart', x: 0, y: 6, w: 48, h: 84 }] }, hidden: ['positions', 'account', 'exec', 'book'], shown: [] },
    { id: 'news', name: 'News', icon: 'news', blank: true, hidden: [], shown: ['news', 'chart', 'exec'], layouts: { lg: [{ i: 'chart', x: 0, y: 0, w: 22, h: 90 }, { i: 'news', x: 22, y: 0, w: 16, h: 90 }, { i: 'exec', x: 38, y: 0, w: 10, h: 90 }] } },
  ],
});
const hideNotes = (d: Demo) => d.page.addStyleTag({ content: '.mn-note,.lqm-hist2-note,.lqm-waiting{display:none!important}' });
const rects = (d: Demo) => d.page.evaluate(() => {
  const r = (el: Element | null | undefined) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
  const items = [...document.querySelectorAll('.react-grid-item')];
  return {
    ticket: r(items.find((i) => i.querySelector('.panel.oe'))),
    book: r(items.find((i) => /Order Book/.test(i.textContent ?? ''))),
    chart: r(document.querySelector('.kc-panel')?.closest('.react-grid-item')),
    account: r(items.find((i) => i.querySelector('.acct'))),
  };
});

/* The film shows the product at its best moment; the app's coverage notes stay in the app. */
const FLOW_CLEAN = '.tfl-note{display:none!important}';
const MOVE_CLEAN = FLOW_CLEAN + '.tfl-layer{background:#111113!important}';

/** The historical map, fully loaded at one step, a hand reading it. */
async function cleanHeat(shot: string, step: string | null) {
  const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
  const { page } = d;
  await hideNotes(d);
  await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
  await page.waitForTimeout(2500);
  await page.locator('.lqm-seg button', { hasText: 'Historical' }).click();
  await page.waitForTimeout(1500);
  const lqm = page.locator('.lqm').first();
  await lqm.getByText('15m', { exact: true }).first().click({ force: true }).catch(() => {});
  if (step) {
    await page.waitForTimeout(800);
    await lqm.getByText('View', { exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByText(step, { exact: true }).last().click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
  }
  await settled(page, 5000);
  await page.waitForTimeout(2500);
  const b = (await lqm.boundingBox())!;
  await jump(page, { x: b.x + b.width * 0.3, y: b.y + b.height * 0.5 });
  await record(d, shot, 4, async () => { await glide(page, { x: b.x + b.width * 0.72, y: b.y + b.height * 0.58 }, 6500); }, { lqm: b });
  await d.close();
}

const OUT_FAIL = 'C:/Users/lutzs/vd-video-deps/takes/trail-fail.png';
const SHOTS: Record<string, () => Promise<void>> = {
  /** Connected desk: type an order, watch it eat the book; a limit joins a level; place it; the position grows. */
  async 'd-trade'() {
    const d = await openDemo('/trade');
    const { page } = d;
    await hideNotes(d);
    await page.waitForTimeout(4000);
    const t = page.getByRole('group', { name: 'Order entry' });
    const r = await rects(d);
    await jump(page, { x: 800, y: 900 });
    await record(d, 'd-trade', 3, async () => {
      await hold(page, 900);
      markOf(d, 'market');
      await press(page, t.getByRole('tab', { name: 'Market', exact: true }), 1100);
      await hold(page, 500);
      await press(page, t.getByRole('textbox', { name: 'Amount', exact: true }), 700);
      markOf(d, 'type');
      await type(page, '2.5', 320);
      markOf(d, 'impact');
      await hold(page, 2600);
      await glide(page, { x: r.book!.x + r.book!.width * 0.6, y: r.book!.y + r.book!.height * 0.3 }, 1100);
      await hold(page, 1800);
      markOf(d, 'limit');
      await press(page, t.getByRole('tab', { name: 'Limit', exact: true }), 1000);
      await hold(page, 2200);
      await press(page, t.getByRole('tab', { name: 'Market', exact: true }), 700);
      await hold(page, 900);
      markOf(d, 'place');
      await press(page, t.locator('.oe-side__btn'), 900);
      await hold(page, 1000);
      const review = page.getByRole('dialog', { name: /^Review order/ });
      if (await review.isVisible().catch(() => false)) {
      markOf(d, "review");
      await hold(page, 1400);
      await press(page, review.getByRole("button", { name: /^Place (buy \/ long|sell \/ short)$/ }), 900);
    }
    markOf(d, "filled");
    await hold(page, 800);
    await glide(page, { x: 700, y: r.account.y + 60 }, 1300);
    await hold(page, 2600);
  }, r);
  await d.close();
}, async "d-algo"() {
  const d = await openDemo("/trade");
  const { page } = d;
  await hideNotes(d);
  await page.waitForTimeout(4e3);
  const t = page.getByRole("group", { name: "Order entry" });
  await t.getByRole("tablist", { name: "Order type" }).getByRole("tab").last().click();
  await page.waitForTimeout(500);
  await page.locator(".oe-pop button, .menu-popup button").filter({ hasText: /^\W*TWAP/ }).first().click();
  await page.waitForTimeout(600);
  await t.getByText("Advanced", { exact: false }).first().click();
  await page.waitForTimeout(600);
  const adv = page.locator("[role=dialog]").last();
  await adv.getByText("Runs on", { exact: true }).first().click();
  await page.waitForTimeout(400);
  await adv.getByText("This browser", { exact: true }).first().click();
  await page.waitForTimeout(300);
  await adv.getByRole("switch", { name: /Practice run/ }).click();
  await page.waitForTimeout(400);
  await adv.getByRole("button", { name: "Done" }).click();
  await page.waitForTimeout(800);
  const r = await rects(d);
  const names = ["TWAP", "Chase TWAP", "VWAP", "POV", "Iceberg", "Chase", "Scale", "DCA", "Swarm", "Conditional", "Trailing stop", "Fill fast", "Bracket", "Basket"];
  await jump(page, { x: 1300, y: 500 });
  const tab = () => t.getByRole("tablist", { name: "Order type" }).getByRole("tab").last();
  const menu = page.locator(".oe-pop button, .menu-popup button");
  await record(d, "d-algo", 3, async () => {
    await hold(page, 500);
    await press(page, tab(), 800);
    await hold(page, 500);
    for (const n of names) {
      if (!await menu.first().isVisible().catch(() => false)) {
        await press(page, tab(), 380);
        await hold(page, 180);
      }
      await press(page, menu.filter({ hasText: new RegExp(`^\\W*${n}`) }).first(), 380);
      markOf(d, n);
      const amt = t.getByRole("textbox", { name: "Amount", exact: true });
      if (await amt.isVisible().catch(() => false) && !await amt.inputValue().catch(() => "")) await amt.fill("0.5");
      await hold(page, 1050);
    }
    if (!await menu.first().isVisible().catch(() => false)) await press(page, tab(), 500);
    await press(page, menu.filter({ hasText: /^\W*Trailing stop/ }).first(), 500);
    await hold(page, 500);
    await press(page, t.getByText("Advanced", { exact: false }).first(), 700);
    await hold(page, 400);
    const dlg = page.locator("[role=dialog]").last();
    await press(page, dlg.getByText("Preview", { exact: true }).first(), 600);
    markOf(d, "preview");
    await glide(page, await center(dlg), 800);
    await hold(page, 6e3);
  }, { ...r, dialog: await page.locator("body").boundingBox() });
  await d.close();
}, async "d-heat"() {
  const d = await openDemo("/trade", { trading: false, storage: { "ot.dashboard.trade": WIDE } });
  const { page } = d;
  await hideNotes(d);
  await page.getByText("Liq. heatmap", { exact: true }).first().dispatchEvent("click");
  await page.waitForTimeout(2500);
  await page.locator(".lqm-seg button", { hasText: "Historical" }).click();
  await page.waitForTimeout(2e3);
  await page.locator(".lqm").getByText("15m", { exact: true }).first().click({ force: true }).catch(() => {
  });
  await page.waitForTimeout(22e3);
  const lqm = page.locator(".lqm").first();
  const b = await lqm.boundingBox();
  const P = (x, y) => ({ x: b.x + b.width * x, y: b.y + b.height * y });
  await jump(page, P(0.3, 0.3));
  await record(d, "d-heat", 4, async () => {
    await hold(page, 700);
    const view = lqm.getByText("View", { exact: true }).first();
    markOf(d, "view");
    await press(page, view, 1100);
    await hold(page, 900);
    const pick = async (s) => {
      await press(page, page.getByText(s, { exact: true }).last(), 700);
    };
    markOf(d, "step100");
    await pick("$100").catch((e) => console.log("no 100", String(e).slice(0, 120)));
    await hold(page, 1500);
    markOf(d, "step10");
    await pick("$10").catch((e) => console.log("no 10", String(e).slice(0, 120)));
    await hold(page, 6e3);
    markOf(d, "step1");
    await pick("$1").catch((e) => console.log("no 1", String(e).slice(0, 120)));
    await hold(page, 7e3);
    await page.keyboard.press("Escape");
    markOf(d, "hover");
    await glide(page, P(0.42, 0.55), 1100);
    await hold(page, 900);
    await glide(page, P(0.62, 0.5), 1300);
    await hold(page, 1600);
    markOf(d, "click");
    await page.mouse.down();
    await hold(page, 60);
    await page.mouse.up();
    await hold(page, 4500);
    const side = page.getByText("Liquidations then").first();
    if (await side.isVisible().catch(() => false)) {
      const c = await center(side);
      await glide(page, { x: c.x, y: c.y + 340 }, 1e3);
      await wheel(page, 300, 1e3);
    }
    await hold(page, 1800);
  }, { lqm: b });
  await d.close();
}, async "t-desk"() {
  const d = await openDemo("/trade");
  const { page } = d;
  await hideNotes(d);
  await settled(page);
  await page.waitForTimeout(2500);
  await jump(page, { x: 300, y: 420 });
  await record(d, "t-desk", 2, async () => {
    await glide(page, { x: 800, y: 330 }, 3200);
    await glide(page, { x: 1020, y: 470 }, 1800);
    await glide(page, { x: 1340, y: 300 }, 1800);
    await glide(page, { x: 1730, y: 340 }, 1700);
    await hold(page, 400);
  });
  await d.close();
}, async "l-desk"() {
  setView(1200);
  const d = await openDemo("/trade");
  const { page } = d;
  await hideNotes(d);
  await settled(page);
  await page.waitForTimeout(2500);
  await jump(page, { x: 300, y: 460 });
  await record(d, "l-desk", 2, async () => {
    await glide(page, { x: 800, y: 360 }, 3200);
    await glide(page, { x: 1020, y: 500 }, 1800);
    await glide(page, { x: 1340, y: 300 }, 1800);
    await glide(page, { x: 1730, y: 340 }, 1700);
    await hold(page, 400);
  });
  await d.close();
  setView(1080);
}, async "l-close"() {
  setView(1200);
  const d = await openDemo("/trade");
  const { page } = d;
  await hideNotes(d);
  await settled(page);
  await page.waitForTimeout(2500);
  const nav = (t) => page.getByRole("banner").getByRole("link", { name: t, exact: true }).or(page.getByRole("banner").getByText(t, { exact: true })).first();
  await nav("Portfolio").click();
  await settled(page);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: "C:/Users/lutzs/vd-video-deps/takes/l-close-check.jpg", type: "jpeg", quality: 60 });
  await jump(page, { x: 900, y: 500 });
  await record(d, "l-close", 2, async () => {
    await hold(page, 500);
    markOf(d, "go");
    await press(page, nav("Trade"), 1300);
    markOf(d, "trade");
    await glide(page, { x: 780, y: 420 }, 2400);
    await hold(page, 1e3);
  });
  await d.close();
  setView(1080);
}, async "t-preview"() {
  const d = await openDemo("/trade");
  const { page } = d;
  await hideNotes(d);
  await page.addStyleTag({ content: ".algo-practice{display:none!important}" });
  await settled(page);
  const t = page.getByRole("group", { name: "Order entry" });
  await t.getByRole("tablist", { name: "Order type" }).getByRole("tab").last().click();
  await page.waitForTimeout(500);
  await page.locator(".oe-pop button, .menu-popup button").filter({ hasText: /^\W*Trailing stop/ }).first().click();
  await page.waitForTimeout(600);
  await t.getByRole("textbox", { name: "Amount", exact: true }).fill("0.5").catch(() => {
  });
  await t.getByText("Advanced", { exact: false }).first().click();
  await page.waitForTimeout(600);
  const dlg = page.locator("[role=dialog]").last();
  await dlg.getByText("Runs on", { exact: true }).first().click();
  await page.waitForTimeout(300);
  await dlg.getByText("This browser", { exact: true }).first().click();
  await page.waitForTimeout(200);
  await dlg.getByRole("switch", { name: /Practice run/ }).click();
  await page.waitForTimeout(300);
  await page.mouse.move(1800, 1e3);
  const go = dlg.getByText("Preview", { exact: true }).first();
  const b = await dlg.boundingBox();
  await record(d, "t-preview", 2, async () => {
    await go.click();
    await hold(page, 2e4);
  }, { dialog: b });
  await d.close();
}, async "t-trail-place"() {
  const d = await openDemo("/trade", { trading: "slow" });
  const { page } = d;
  await hideNotes(d);
  await page.addStyleTag({ content: ".algo-practice{display:none!important}" });
  await settled(page);
  const t = page.getByRole("group", { name: "Order entry" });
  const tabs = t.getByRole("tablist", { name: "Order type" }).getByRole("tab");
  const menu = page.locator(".oe-pop button, .menu-popup button");
  await tabs.last().click();
  await page.waitForTimeout(500);
  await menu.filter({ hasText: /^\W*Trailing stop/ }).first().click();
  await page.waitForTimeout(600);
  await t.getByText("Advanced", { exact: false }).first().click();
  await page.waitForTimeout(600);
  const adv = page.locator("[role=dialog]").last();
  await adv.getByText("Runs on", { exact: true }).first().click();
  await page.waitForTimeout(400);
  await adv.getByText("This browser", { exact: true }).first().click();
  await page.waitForTimeout(300);
  await adv.getByRole("button", { name: "Done" }).click().catch(() => page.keyboard.press("Escape"));
  await page.waitForTimeout(800);
  await tabs.first().click();
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const strip = () => document.querySelectorAll("button").forEach((b) => b.childNodes.forEach((n) => {
      if (n.nodeType === 3 && n.textContent?.includes("(paper)")) n.textContent = n.textContent.replace(" (paper)", "");
    }));
    new MutationObserver(strip).observe(document.body, { subtree: true, childList: true, characterData: true });
    strip();
  });
  const r = await rects(d);
  await jump(page, { x: 1500, y: 600 });
  await record(d, "t-trail-place", 3, async () => {
    await hold(page, 600);
    await press(page, tabs.last(), 800);
    await hold(page, 500);
    await press(page, menu.filter({ hasText: /^\W*Trailing stop/ }).first(), 600);
    markOf(d, "picked");
    await hold(page, 600);
    const amt = t.getByRole("textbox", { name: "Amount", exact: true });
    await press(page, amt, 700);
    await amt.fill("");
    await type(page, "0.5", 160);
    await hold(page, 500);
    const trail = t.getByRole("textbox", { name: /Trail/ }).first();
    await press(page, trail, 700);
    await page.keyboard.press("Control+A");
    await type(page, "1.5", 160);
    markOf(d, "filled");
    await hold(page, 700);
    const go = t.getByRole("button", { name: /^Start Trailing stop/ }).first();
    await press(page, go, 800);
        markOf(d, 'placed');
      await hold(page, 3500);
    }, r);
    await d.close();
  },
  async 't-heat100'() { await cleanHeat('t-heat100', null); },
  async 't-heat10'() { await cleanHeat('t-heat10', '$10'); },
  /** Select a big move on the chart, see who moved the market, open one wallet. Played once unseen first, so nothing loads on camera. */
  async 't-move'() {
    const d = await openDemo('/trade');
    const { page } = d;
    await page.evaluate((w) => localStorage.setItem('ot.dashboard.trade', w), WIDE);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await hideNotes(d);
    await page.addStyleTag({ content: MOVE_CLEAN });
    await page.waitForTimeout(5000);
    await page.locator('.kc-toolbar').getByText('15m', { exact: true }).first().click().catch(() => {});
    await settled(page);
    const a = { x: 987, y: 500 };
    const b = { x: 1073, y: 500 };
    const pick = async (slow: boolean) => {
      if (!slow) { await page.keyboard.down('Shift'); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 12 }); await page.mouse.up(); await page.keyboard.up('Shift'); }
    };
    const WALLET = { x: 1500, y: 640 };
    await pick(false);
    await settled(page);
    await page.mouse.move(WALLET.x, WALLET.y); await page.mouse.down(); await page.mouse.up();
    await settled(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await hideNotes(d);
    await page.addStyleTag({ content: MOVE_CLEAN });
    await page.waitForTimeout(4000);
    await page.locator('.kc-toolbar').getByText('15m', { exact: true }).first().click().catch(() => {});
    await settled(page);
    await page.waitForTimeout(3000);
    await jump(page, { x: 820, y: 660 });
    await record(d, 't-move', 3, async () => {
      await hold(page, 400);
      await glide(page, a, 1200);
      await hold(page, 250);
      markOf(d, 'select');
      await page.keyboard.down('Shift');
      await page.mouse.down();
      await glide(page, b, 1300);
      await page.mouse.up();
      await page.keyboard.up('Shift');
      markOf(d, 'open');
      await hold(page, 2200);
      await glide(page, { x: 1560, y: 500 }, 1000);
      await glide(page, { x: 1600, y: 760 }, 1200);
      await hold(page, 200);
      await glide(page, WALLET, 700);
      await hold(page, 250);
      markOf(d, 'wallet');
      await page.mouse.down(); await hold(page, 70); await page.mouse.up();
      await hold(page, 2800);
    });
    await page.screenshot({ path: 'C:/Users/lutzs/vd-video-deps/takes/t-move-check.jpg', type: 'jpeg', quality: 60 });
    await d.close();
  },
  async 't-live'() {
    const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
    const { page } = d;
    await hideNotes(d);
    await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
    await page.waitForTimeout(2500);
    await page.locator('.lqm-seg button', { hasText: 'Live' }).click();
    await settled(page);
    const b = (await page.locator('.lqm').first().boundingBox())!;
    await jump(page, { x: b.x + b.width * 0.3, y: b.y + b.height * 0.6 });
    await record(d, 't-live', 3, async () => { await glide(page, { x: b.x + b.width * 0.72, y: b.y + b.height * 0.55 }, 6500); }, { lqm: b });
    await d.close();
  },
  async 't-map'() {
    const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
    const { page } = d;
    await hideNotes(d);
    await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
    await page.waitForTimeout(2500);
    await page.locator('.lqm-seg button', { hasText: 'Live' }).click();
    const lqm = page.locator('.lqm').first();
    await lqm.getByText('View', { exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByText('Leverage', { exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await settled(page);
    const b = (await lqm.boundingBox())!;
    await jump(page, { x: b.x + b.width * 0.3, y: b.y + b.height * 0.6 });
    await record(d, 't-map', 3, async () => { await glide(page, { x: b.x + b.width * 0.72, y: b.y + b.height * 0.55 }, 6500); }, { lqm: b });
    await d.close();
  },
  async 't-mapchart'() {
    const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
    const { page } = d;
    await hideNotes(d);
    await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
    await page.waitForTimeout(2500);
    await page.locator('.lqm-seg button', { hasText: 'Chart' }).click();
    await settled(page);
    const b = (await page.locator('.lqm').first().boundingBox())!;
    await jump(page, { x: b.x + b.width * 0.4, y: b.y + b.height * 0.5 });
    await record(d, 't-mapchart', 3, async () => { await glide(page, { x: b.x + b.width * 0.8, y: b.y + b.height * 0.45 }, 6000); }, { lqm: b });
    await d.close();
  },
  async 't-flow'() {
    const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
    const { page } = d;
    await hideNotes(d);
    await page.addStyleTag({ content: FLOW_CLEAN });
    await page.waitForTimeout(6000);
    await page.locator('.kc-toolbar').getByText('15m', { exact: true }).first().click().catch(() => {});
    await settled(page);
    const box = (await page.locator('.kc-panel').first().boundingBox())!;
    const a = { x: box.x + box.width * 0.56, y: box.y + box.height * 0.42 };
    await page.keyboard.down('Shift');
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 90, a.y, { steps: 10 }); await page.mouse.up();
    await page.keyboard.up('Shift');
    await settled(page);
    await page.waitForTimeout(2000);
    await jump(page, { x: 1500, y: 620 });
    await record(d, 't-flow', 3, async () => {
      await glide(page, { x: 1560, y: 470 }, 1400);
      await glide(page, { x: 1600, y: 760 }, 2400);
      await glide(page, { x: 1540, y: 600 }, 1800);
    }, { panel: box });
    await d.close();
  },

  /** The other views of the same map: live, by leverage, on the chart. */
  async 'd-heat2'() {
    const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
    const { page } = d;
    await hideNotes(d);
    await page.getByText('Liq. heatmap', { exact: true }).first().dispatchEvent('click');
    await page.waitForTimeout(2500);
    await page.locator('.lqm-seg button', { hasText: 'Live' }).click();
    await page.waitForTimeout(9000);
    const lqm = page.locator('.lqm').first();
    const b = (await lqm.boundingBox())!;
    const P = (x: number, y: number) => ({ x: b.x + b.width * x, y: b.y + b.height * y });
    await jump(page, P(0.2, 0.6));
    await record(d, 'd-heat2', 4, async () => {
      markOf(d, 'live');
      await hold(page, 400);
      await glide(page, P(0.44, 0.62), 1700);
      await hold(page, 300);
      await press(page, lqm.getByText('View', { exact: true }).first(), 1100);
      await hold(page, 600);
      markOf(d, 'lev');
      await press(page, page.getByRole('button', { name: 'Leverage', exact: true }).or(page.getByText('Leverage', { exact: true })).first(), 800);
      await hold(page, 1600);
      await page.keyboard.press('Escape');
      await glide(page, P(0.7, 0.55), 1300);
      await hold(page, 500);
      markOf(d, 'chart');
      await press(page, page.locator('.lqm-seg button', { hasText: 'Chart' }), 1100);
      await hold(page, 3400);
      await glide(page, P(0.82, 0.45), 1000);
      await hold(page, 500);
      markOf(d, 'history');
      await press(page, page.locator('.lqm-seg button', { hasText: 'Historical' }), 900);
      await hold(page, 5200);
    }, { lqm: b });
    await d.close();
  },

  /** The News preset with the live stream playing. */
  async 'd-news'() {
    const d = await openDemo('/trade');
    const { page } = d;
    await hideNotes(d);
    await page.waitForTimeout(3000);
    await page.getByRole('button', { name: 'News terminal' }).first().dispatchEvent('click');
    await page.waitForTimeout(5000);
    await page.getByRole('button', { name: /Allow YouTube/ }).first().click().catch((e) => console.log('no allow', String(e).slice(0, 100)));
    await page.waitForTimeout(9000);
    const nw = page.locator('.nw').first();
    const panels = { nw: await nw.boundingBox(), feed: await page.locator('.lf__frame').first().boundingBox() };
    console.log(JSON.stringify(panels));
    await page.screenshot({ path: 'C:/Users/lutzs/vd-video-deps/takes/d-news-check.jpg', type: 'jpeg', quality: 60 });
    const b = panels.nw!;
    await jump(page, { x: b.x + b.width * 0.6, y: b.y + b.height * 0.2 });
    await record(d, 'd-news', 2, async () => {
      await hold(page, 500);
      await wheel(page, 500, 1400);
      await hold(page, 400);
      markOf(d, 'hot');
      await press(page, nw.getByText('Hot').first(), 800);
      await hold(page, 1200);
      await wheel(page, 400, 1200);
      markOf(d, 'calendar');
      await press(page, nw.getByText('Calendar').first(), 800);
      await hold(page, 2200);
      await glide(page, { x: b.x + b.width * 0.5, y: b.y + b.height * 0.6 }, 800);
      await wheel(page, 400, 1200);
      await hold(page, 800);
    }, panels);
    await d.close();
  },

  /** Trade flow: pick candles, see who traded them. */
  async 'd-flow'() {
    const d = await openDemo('/trade', { trading: false, storage: { 'ot.dashboard.trade': WIDE } });
    const { page } = d;
    await hideNotes(d);
    await page.waitForTimeout(6000);
    const tb = page.locator('.kc-toolbar');
    await tb.getByText('15m', { exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(2500);
    await jump(page, { x: 500, y: 300 });
    const box = (await page.locator('.kc-panel').first().boundingBox())!;
    await record(d, 'd-flow', 3, async () => {
      await hold(page, 500);
      const a = { x: box.x + box.width * 0.56, y: box.y + box.height * 0.42 };
      markOf(d, 'pick');
      await glide(page, a, 1200);
      await hold(page, 300);
      await page.keyboard.down('Shift');
      await page.mouse.down();
      await glide(page, { x: a.x + 90, y: a.y }, 900);
      await page.mouse.up();
      await page.keyboard.up('Shift');
      markOf(d, 'open');
      await hold(page, 3800);
      const panel = page.locator('[class*="flow"]').first();
      const pb = await panel.boundingBox();
      if (pb) {
        markOf(d, 'rows');
        await glide(page, { x: pb.x + pb.width * 0.5, y: pb.y + pb.height * 0.5 }, 1100);
        await wheel(page, 260, 1000);
        await hold(page, 1200);
        const row = panel.locator('[role=row], tr, [class*="row"]').nth(6);
        if (await row.isVisible().catch(() => false)) { markOf(d, 'wallet'); await press(page, row, 800); await hold(page, 3000); }
      }
    }, { panel: box });
    await d.close();
  },

  /** The copy page as it is, whale and cards together; the venues; one setup. */
  async 'd-copy'() {
    const d = await openDemo('/copy', { trading: false });
    const { page } = d;
    await hideNotes(d);
    await page.waitForTimeout(9000);
    const cpy = page.locator('.cpy');
    await jump(page, { x: 1250, y: 300 });
    await record(d, 'd-copy', 16, async () => {
      await glide(page, { x: 1300, y: 420 }, 1400);
      markOf(d, 'cards');
      await glide(page, { x: 330, y: 640 }, 1100);
      await hold(page, 500);
      await glide(page, { x: 660, y: 640 }, 600);
      await hold(page, 400);
      markOf(d, 'venues');
      await press(page, cpy.getByText('All platforms').first(), 900);
      await hold(page, 2400);
      await page.keyboard.press('Escape');
      await hold(page, 400);
      markOf(d, 'setup');
      await press(page, page.locator('.cpy-copybtn--copy').first(), 1000);
      await hold(page, 5500);
    });
    await d.close();
  },

  async 'd-cohorts'() {
    const d = await openDemo('/explore', { trading: false });
    const { page } = d;
    await hideNotes(d);
    await page.waitForTimeout(7000);
    await page.getByText('Cohorts', { exact: true }).first().click();
    await page.waitForTimeout(7000);
    await jump(page, { x: 1200, y: 300 });
    await record(d, 'd-cohorts', 6, async () => {
      await glide(page, { x: 560, y: 340 }, 1200);
      await hold(page, 500);
      await glide(page, { x: 1220, y: 340 }, 1400);
      await hold(page, 500);
      markOf(d, 'detail');
      await press(page, page.getByText(/Extremely Profitable/).first(), 900);
      await hold(page, 3000);
      await glide(page, { x: 1500, y: 500 }, 1200);
      await hold(page, 1500);
      await glide(page, { x: 1700, y: 700 }, 900);
      await hold(page, 1500);
    });
    await d.close();
  },
};

for (const s of process.argv.slice(2)) {
  try { await SHOTS[s]!(); } catch (e) { console.log('FAILED', s, String((e as Error).message).split('\n')[0]); }
}
process.exit(0);
