/**
 * End-to-end tests for User Telegram Alerts & Announcements (ops/tgAlertsModel.ts, ops/tgAlerts.ts, routes/tgAlerts.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {
  DEFAULT_TG_PREFS,
  TG_PRESETS,
  inQuietHours,
  parseMarkets,
  parseTgPrefs,
  shouldDeliverAnnouncement,
  shouldDeliverNotice,
} from '../src/ops/tgAlertsModel.js';
import { TgAlertService, TgAlertStore, formatAnnouncementMarkup, formatNoticeMarkup, type TgControlAction, type TgReplyMarkup } from '../src/ops/tgAlerts.js';
import { createExecutorActionForwarder, tgAlertRoutes } from '../src/routes/tgAlerts.js';
import { FeedbackSessions } from '../src/ops/feedbackAuth.js';
import { FeedbackStore } from '../src/ops/feedbackThreads.js';
import { pollReplies } from '../src/ops/telegramReplies.js';
import { statusTelegramHandler } from '../src/ops/statusTelegram.js';
import { NoticeStore } from '../src/ops/statusNotices.js';
import { tempDir } from './builderFakes.js';
import { join } from 'node:path';

const W1 = '0x1111111111111111111111111111111111111111';
const W2 = '0x2222222222222222222222222222222222222222';
const TOKEN = 'tg-internal-secret-token-123456';

test('model: defaults, presets, market filter, quiet hours wrap, and severity filtering', () => {
  const p = parseTgPrefs({});
  assert.deepEqual(p, DEFAULT_TG_PREFS);
  assert.deepEqual(parseMarkets('btc-usd, ETH, vSOL_vUSDC, btc'), ['BTC', 'ETH', 'SOL']);

  // Overnight quiet hours 22:00 -> 07:00 UTC
  assert.equal(inQuietHours({ enabled: true, startHourUtc: 22, endHourUtc: 7, allowCritical: true }, 23), true);
  assert.equal(inQuietHours({ enabled: true, startHourUtc: 22, endHourUtc: 7, allowCritical: true }, 3), true);
  assert.equal(inQuietHours({ enabled: true, startHourUtc: 22, endHourUtc: 7, allowCritical: true }, 12), false);

  const botInfo = { id: '1', owner: W1, source: 'algo' as const, ref: 'b1', kind: 'ended', grade: 'info' as const, title: 'Market maker on BTC-USD ended', body: 'Target hit', at: 1, paper: false, isBot: true };
  const botError = { id: '2', owner: W1, source: 'algo' as const, ref: 'b1', kind: 'failed', grade: 'error' as const, title: 'Market maker on ETH-USD failed', body: 'Error', at: 2, paper: false, isBot: true };
  const paperBot = { ...botError, id: '3', paper: true };

  // Default: real bots on, paper bots off
  assert.equal(shouldDeliverNotice(p, botInfo), true);
  assert.equal(shouldDeliverNotice(p, paperBot), false);
  assert.equal(shouldDeliverNotice({ ...p, custom: { ...p.custom, includePaper: true } }, paperBot), true);

  // Market filter: BTC only
  const btcOnly = parseTgPrefs({ ...p, custom: { ...p.custom, markets: ['BTC'] } });
  assert.equal(shouldDeliverNotice(btcOnly, botInfo), true);
  assert.equal(shouldDeliverNotice(btcOnly, botError), false);
  // Key expiry ignores market filter
  const keyWarn = { id: 'k1', owner: W1, source: 'algo' as const, ref: 'b1', kind: 'key-expiry', grade: 'warn' as const, title: 'Your trading key expires in 24h', body: 'Renew', at: 3, paper: false, isBot: true };
  assert.equal(shouldDeliverNotice(btcOnly, keyWarn), true);

  // Quiet hours at 23:00 UTC: mutes info, allows critical error when allowCritical=true
  const qhPrefs = parseTgPrefs({ ...p, custom: { ...p.custom, quietHours: { enabled: true, startHourUtc: 22, endHourUtc: 7, allowCritical: true } } });
  const at23 = Date.UTC(2026, 11, 10, 23, 0, 0);
  assert.equal(shouldDeliverNotice(qhPrefs, botInfo, at23), false);
  assert.equal(shouldDeliverNotice(qhPrefs, botError, at23), true);
  assert.equal(shouldDeliverAnnouncement(qhPrefs, { source: 'valuedesk', title: 'Update', body: '' }, at23), false);
  assert.equal(shouldDeliverAnnouncement(qhPrefs, { source: 'sodex-maint', title: 'Maintenance', body: '' }, at23), true);

  // Critical preset turns off non-critical alerts & valuedesk/sodex general announcements
  const crit = TG_PRESETS.critical.apply(p);
  assert.equal(crit.bots.ended, false);
  assert.equal(crit.bots.failed, true);
  assert.equal(crit.announcements.sodexMaint, true);
  assert.equal(crit.announcements.valuedesk, false);
});

test('end-to-end routes: link -> /start -> me -> test -> prefs -> internal push -> announcements -> unlink', async () => {
  const sent: Array<{ chatId: string; text: string }> = [];
  const store = new TgAlertStore(':memory:');
  const now = () => Date.UTC(2026, 11, 10, 12, 0, 0);
  const svc = new TgAlertService(store, {
    botUsername: 'ValueDeskAlertsBot',
    send: async (chatId, text) => { sent.push({ chatId, text }); return true; },
    now,
  });
  const dir = tempDir('vs-tg-');
  const sessions = FeedbackSessions.beside(join(dir, 'feedback.db'));
  const tok1 = sessions.issue(W1, now()).token;
  const tok2 = sessions.issue(W2, now()).token;

  const app = Fastify();
  await app.register(tgAlertRoutes, { service: svc, sessions, internalToken: TOKEN, keep: false, now });

  // Unauthenticated rejected
  const unauth = await app.inject({ method: 'GET', url: '/api/vs/alerts/telegram/me' });
  assert.equal(unauth.statusCode, 401);

  // Initial status: not linked
  const me0 = (await app.inject({ method: 'GET', url: '/api/vs/alerts/telegram/me', headers: { Authorization: `Bearer ${tok1}` } })).json();
  assert.equal(me0.linked, false);
  assert.equal(me0.botUsername, 'ValueDeskAlertsBot');

  // Create deep link
  const linkRes = (await app.inject({ method: 'POST', url: '/api/vs/alerts/telegram/link', headers: { Authorization: `Bearer ${tok1}` }, payload: {} })).json();
  assert.ok(linkRes.ok && linkRes.code.startsWith('link_'));
  assert.equal(linkRes.deepLink, `https://t.me/ValueDeskAlertsBot?start=${linkRes.code}`);

  // User taps Start in Telegram
  const handled = await svc.handleTelegramMessage({
    chat: { id: 9001, type: 'private' },
    from: { id: 9001, username: 'alice_trader', first_name: 'Alice' },
    text: `/start ${linkRes.code}`,
  });
  assert.equal(handled, true);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.text, /Connected to ValueDesk/);

  // Reusing the same link code fails cleanly
  await svc.handleTelegramMessage({ chat: { id: 9002 }, text: `/start ${linkRes.code}` });
  assert.match(sent[1]!.text, /invalid or expired/i);

  // Now /me shows linked
  const me1 = (await app.inject({ method: 'GET', url: '/api/vs/alerts/telegram/me', headers: { Authorization: `Bearer ${tok1}` } })).json();
  assert.equal(me1.linked, true);
  assert.equal(me1.subscriber.username, 'alice_trader');
  assert.equal(me1.subscriber.prefs.enabled, true);

  // Send test alert
  const testRes = (await app.inject({ method: 'POST', url: '/api/vs/alerts/telegram/test', headers: { Authorization: `Bearer ${tok1}` }, payload: {} })).json();
  assert.deepEqual(testRes, { ok: true, sent: true });
  assert.match(sent[sent.length - 1]!.text, /ValueDesk Test Alert/);

  // Internal executor notice push: 404 without token, delivers once with token, deduplicates repeat
  const noTok = await app.inject({ method: 'POST', url: '/api/vs/internal/tg-notice', payload: {} });
  assert.equal(noTok.statusCode, 404);

  const botNotice = {
    id: 'algo:bot1:stopped:100',
    owner: W1,
    source: 'algo',
    ref: 'bot1',
    kind: 'stopped',
    grade: 'warn',
    title: 'Market maker on BTC-USD stopped',
    body: 'Loss limit reached ($25)',
    at: now(),
    paper: false,
    isBot: true,
  };
  const push1 = (await app.inject({ method: 'POST', url: '/api/vs/internal/tg-notice', headers: { 'X-Internal-Token': TOKEN }, payload: botNotice })).json();
  assert.deepEqual(push1, { ok: true, delivered: true });
  assert.match(sent[sent.length - 1]!.text, /Market maker on BTC-USD stopped/);

  // Duplicate event id is NOT sent a second time
  const push2 = (await app.inject({ method: 'POST', url: '/api/vs/internal/tg-notice', headers: { 'X-Internal-Token': TOKEN }, payload: botNotice })).json();
  assert.deepEqual(push2, { ok: true, delivered: false });

  // Update preferences: disable bot stopped alerts
  const nextPrefs = { ...me1.subscriber.prefs, bots: { ...me1.subscriber.prefs.bots, stopped: false } };
  const prefRes = (await app.inject({ method: 'POST', url: '/api/vs/alerts/telegram/prefs', headers: { Authorization: `Bearer ${tok1}` }, payload: { prefs: nextPrefs } })).json();
  assert.equal(prefRes.ok, true);
  assert.equal(prefRes.prefs.bots.stopped, false);

  const push3 = (await app.inject({ method: 'POST', url: '/api/vs/internal/tg-notice', headers: { 'X-Internal-Token': TOKEN }, payload: { ...botNotice, id: 'algo:bot1:stopped:200' } })).json();
  assert.deepEqual(push3, { ok: true, delivered: false });

  // Link wallet 2 as well, then broadcast a ValueDesk announcement
  const link2 = (await app.inject({ method: 'POST', url: '/api/vs/alerts/telegram/link', headers: { Authorization: `Bearer ${tok2}` }, payload: {} })).json();
  await svc.handleTelegramMessage({ chat: { id: 9002 }, from: { username: 'bob' }, text: `/start ${link2.code}` });

  const pub = await svc.publishAnnouncement({ source: 'valuedesk', extId: 'vd:1', title: 'Hedge OI Bots Open for All', body: 'Spot and futures OI hedges are live.', link: 'https://valuedesk.so/bots' });
  assert.equal(pub.fresh, true);
  assert.equal(pub.sent, 2);

  // Public /api/vs/announcements lists it
  const annRes = (await app.inject({ method: 'GET', url: '/api/vs/announcements' })).json();
  assert.equal(annRes.ok, true);
  assert.equal(annRes.announcements.length, 1);
  assert.equal(annRes.announcements[0].title, 'Hedge OI Bots Open for All');

  // Telegram /mute & /unmute commands work
  await svc.handleTelegramMessage({ chat: { id: 9001 }, text: '/mute' });
  assert.equal(store.getSubscriber(W1)!.prefs.enabled, false);
  await svc.handleTelegramMessage({ chat: { id: 9001 }, text: '/unmute' });
  assert.equal(store.getSubscriber(W1)!.prefs.enabled, true);

  // Unlink via API
  const unRes = (await app.inject({ method: 'POST', url: '/api/vs/alerts/telegram/unlink', headers: { Authorization: `Bearer ${tok1}` }, payload: {} })).json();
  assert.deepEqual(unRes, { ok: true, linked: false });
  assert.equal(store.getSubscriber(W1), null);

  await app.close();
  store.close();
});

test('SoDEX general announcements, SoDEX maintenance sync, and owner /announce Telegram command', async () => {
  const sent: Array<{ chatId: string; text: string }> = [];
  const store = new TgAlertStore(':memory:');
  const now = () => Date.UTC(2026, 11, 10, 14, 0, 0);
  let articles = [
    { id: 100, title: 'Old Listing Announcement', createdAt: 1_700_000_000 },
    { id: 101, title: 'Scheduled System Maintenance', createdAt: 1_700_000_000 },
  ];
  const fakeFetch = (async (url: string) => {
    if (url.includes('/biz/announcements/detail/102')) {
      return { ok: true, json: async () => ({ code: 0, data: { body: '<p>HYPE-USD perp is now live with 1.2x SoPoints boost!</p>' } }) };
    }
    return { ok: true, json: async () => ({ code: 0, data: { articles } }) };
  }) as unknown as typeof fetch;

  const svc = new TgAlertService(store, {
    fetch: fakeFetch,
    send: async (chatId, text) => { sent.push({ chatId, text }); return true; },
    now,
  });
  store.linkSubscriber(W1, '7777', { username: 'carol' }, now());

  // First SoDEX poll seeds existing items silently (no spam)
  assert.equal(await svc.pollSodexAnnouncements(), 0);
  assert.equal(sent.length, 0);

  // New SoDEX listing arrives -> delivered to subscriber!
  articles = [{ id: 102, title: 'New Listing: HYPE-USD Perp', createdAt: 1_796_000_000 }, ...articles];
  assert.equal(await svc.pollSodexAnnouncements(), 1);
  assert.match(sent[0]!.text, /New Listing: HYPE-USD Perp/);
  assert.match(sent[0]!.text, /1\.2x SoPoints boost/);

  // Status / SoDEX maintenance notices sync: first sync seeds, new notice delivers
  const noticeStore = new NoticeStore(':memory:');
  assert.equal(await svc.syncStatusNotices(noticeStore), 0);
  noticeStore.create({
    kind: 'maintenance',
    source: 'sodex',
    title: 'SoDEX network upgrade',
    components: ['website', 'executor'],
    startsAt: now() + 3_600_000,
    endsAt: now() + 7_200_000,
    text: 'Trading pauses for 1 hour.',
  }, now());
  assert.equal(await svc.syncStatusNotices(noticeStore), 1);
  assert.match(sent[1]!.text, /SoDEX: SoDEX network upgrade/);

  // Shared Telegram poller routes owner /announce to broadcast and non-owner /status to user alerts
  const ownerReplies: string[] = [];
  const fbStore = new FeedbackStore(':memory:');
  const onCommand = statusTelegramHandler({
    open: () => ({ notices: noticeStore }) as never,
    reply: async (t) => { ownerReplies.push(t); },
    onAnnounce: (a) => svc.publishAnnouncement({ source: 'valuedesk', extId: a.extId, title: a.title, body: a.body, createdBy: 'telegram' }),
    now,
  });
  const tgPollFetch = (async () => ({
    ok: true,
    json: async () => ({
      ok: true,
      result: [
        { update_id: 1, message: { message_id: 50, chat: { id: 99999 }, text: '/announce "Lower Algo Fees" Hosted algos now start at 1.0 bp!' } },
        { update_id: 2, message: { message_id: 51, chat: { id: 7777 }, text: '/status' } },
      ],
    }),
  })) as unknown as typeof fetch;

  const r = await pollReplies(fbStore, {
    token: '123456:abcdefghijklmnopqrstuvwxyz0123456789',
    chatId: '99999',
    fetch: tgPollFetch,
    timeoutS: 1,
    onCommand,
    onUserMessage: (m) => svc.handleTelegramMessage(m),
  });
  assert.equal(r.ok, true);
  assert.match(ownerReplies[0]!, /delivered to 1 Telegram subscriber/);
  assert.ok(sent.some((m) => m.chatId === '7777' && /Lower Algo Fees/.test(m.text)));
  assert.ok(sent.some((m) => m.chatId === '7777' && /ValueDesk Alerts Status/.test(m.text)));

  fbStore.close();
  noticeStore.close();
  store.close();
});

test('deposit and withdrawal alerts respect account toggles, minUsd threshold, and quiet hours', async () => {
  const sent: Array<{ chatId: string; text: string }> = [];
  const store = new TgAlertStore(':memory:');
  const now = () => Date.UTC(2026, 11, 10, 23, 30, 0); // 23:30 UTC (inside 22->7 quiet hours)
  const svc = new TgAlertService(store, {
    botUsername: 'ValueDeskTestBot',
    send: async (chatId, text) => { sent.push({ chatId, text }); return true; },
    now,
  });
  store.linkSubscriber(W1, '8888', { username: 'alice' }, now());
  svc.updatePrefs(W1, {
    ...DEFAULT_TG_PREFS,
    account: { deposit: true, withdraw: true, minUsd: 500 },
    custom: { ...DEFAULT_TG_PREFS.custom, quietHours: { enabled: true, startHourUtc: 22, endHourUtc: 7, allowCritical: true } },
  });

  // Small deposit under minUsd ($100 < $500) -> suppressed
  assert.equal(await svc.dispatchNotice({
    id: 'dep-small', owner: W1, source: 'account', ref: 'tx1', kind: 'deposit',
    grade: 'info', title: 'Deposit credited: $100 USDC', body: '', at: now(), paper: false, amountUsd: 100,
  }), false);

  // Large deposit ($1,200) during quiet hours (non-critical) -> suppressed
  assert.equal(await svc.dispatchNotice({
    id: 'dep-quiet', owner: W1, source: 'account', ref: 'tx2', kind: 'deposit',
    grade: 'info', title: 'Deposit credited: $1,200 USDC', body: '', at: now(), paper: false, amountUsd: 1200,
  }), false);

  // Withdrawal ($1,200) during quiet hours -> breaks through because withdrawals are security-critical!
  assert.equal(await svc.dispatchNotice({
    id: 'wd-crit', owner: W1, source: 'account', ref: 'tx3', kind: 'withdraw',
    grade: 'info', title: 'Withdrawal completed: $1,200 USDC', body: 'Sent to 0x1111…1111', at: now(), paper: false, amountUsd: 1200,
  }), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.text, /ValueDesk Withdrawal/);
  assert.match(sent[0]!.text, /portfolio/);

  store.close();
});

test('inline keyboard markups match every alert and announcement type', () => {
  const flat = (m: TgReplyMarkup) => m.inline_keyboard.flat();

  // Active bot -> Pause, Stop, Open bot /bots/<id>, Mute
  const botActive = flat(formatNoticeMarkup({
    id: 'n1', owner: W1, source: 'algo', ref: 'bot_btc_1', kind: 'closed-outside', grade: 'warn',
    title: 'Bot position changed', body: '', at: 1, paper: false, isBot: true,
  }));
  assert.ok(botActive.some((b) => b.callback_data === 'ba:p:bot_btc_1'));
  assert.ok(botActive.some((b) => b.callback_data === 'ba:s:bot_btc_1'));
  assert.ok(botActive.some((b) => b.url === 'https://valuedesk.so/bots/bot_btc_1'));

  // Paused bot -> Resume, Stop
  const botPaused = flat(formatNoticeMarkup({
    id: 'n2', owner: W1, source: 'algo', ref: 'bot_btc_1', kind: 'paused', grade: 'warn',
    title: 'Bot paused', body: '', at: 2, paper: false, isBot: true,
  }));
  assert.ok(botPaused.some((b) => b.callback_data === 'ba:r:bot_btc_1'));
  assert.ok(botPaused.some((b) => b.callback_data === 'ba:s:bot_btc_1'));

  // Stopped bot -> View bot + New bot (no Pause/Stop)
  const botStopped = flat(formatNoticeMarkup({
    id: 'n3', owner: W1, source: 'algo', ref: 'bot_btc_1', kind: 'stopped', grade: 'warn',
    title: 'Bot stopped', body: '', at: 3, paper: false, isBot: true,
  }));
  assert.ok(botStopped.some((b) => b.url === 'https://valuedesk.so/bots/bot_btc_1'));
  assert.ok(botStopped.some((b) => b.url === 'https://valuedesk.so/bots/new'));
  assert.ok(!botStopped.some((b) => b.callback_data?.startsWith('ba:')));

  // Key expiry -> Renew trading key
  const keyExp = flat(formatNoticeMarkup({
    id: 'n4', owner: W1, source: 'algo', ref: '', kind: 'key-expiry', grade: 'warn',
    title: 'Trading key expires soon', body: '', at: 4, paper: false, isBot: true,
  }));
  assert.ok(keyExp.some((b) => b.url === 'https://valuedesk.so/bots'));

  // Copy active -> Pause copy, Stop copy, Open Copy
  const copyAct = flat(formatNoticeMarkup({
    id: 'n5', owner: W1, source: 'copy', ref: 'sub_42', kind: 'reduced', grade: 'warn',
    title: 'Copy scaled down', body: '', at: 5, paper: false,
  }));
  assert.ok(copyAct.some((b) => b.callback_data === 'ca:p:sub_42'));
  assert.ok(copyAct.some((b) => b.callback_data === 'ca:s:sub_42'));
  assert.ok(copyAct.some((b) => b.url === 'https://valuedesk.so/copy'));

  // Deposit -> Portfolio + Alert settings
  const dep = flat(formatNoticeMarkup({
    id: 'n6', owner: W1, source: 'account', ref: 'tx1', kind: 'deposit', grade: 'info',
    title: 'Deposit $1000', body: '', at: 6, paper: false, amountUsd: 1000,
  }));
  assert.ok(dep.some((b) => b.url === 'https://valuedesk.so/portfolio'));
  assert.ok(dep.some((b) => b.url === 'https://valuedesk.so/?settings=alerts'));

  // SoDEX maintenance announcement -> Status page, Bots, More info
  const maint = flat(formatAnnouncementMarkup({
    id: 1, source: 'sodex-maint', extId: 'm1', title: 'Maintenance', body: '', link: 'https://sodex.com/announcement?id=99', createdAt: 1,
  }));
  assert.ok(maint.some((b) => b.url === 'https://valuedesk.so/status'));
  assert.ok(maint.some((b) => b.url === 'https://valuedesk.so/bots'));
  assert.ok(maint.some((b) => b.url === 'https://sodex.com/announcement?id=99'));

  // ValueDesk announcement rejects non-https links safely
  const vdBad = flat(formatAnnouncementMarkup({
    id: 2, source: 'valuedesk', extId: 'v1', title: 'News', body: '', link: 'javascript:alert(1)', createdAt: 1,
  }));
  assert.ok(vdBad.every((b) => !b.url || b.url.startsWith('https://')));
});

test('callback queries: Pause -> Resume -> 2-tap Stop confirmation -> Cancel & Confirm, Mute/Unmute, and executor forwarding', async () => {
  const sent: Array<{ chatId: string; text: string; markup?: TgReplyMarkup }> = [];
  const answers: Array<{ id: string; text?: string; showAlert?: boolean }> = [];
  const edits: Array<{ chatId: string; msgId: number; markup: TgReplyMarkup }> = [];
  const execCalls: TgControlAction[] = [];

  const store = new TgAlertStore(':memory:');
  const now = () => Date.UTC(2026, 11, 10, 15, 0, 0);
  const svc = new TgAlertService(store, {
    botUsername: 'ValueDeskAlertsbot',
    send: async (chatId, text, markup) => { sent.push({ chatId, text, markup }); return true; },
    answerCallback: async (id, text, showAlert) => { answers.push({ id, text, showAlert }); return true; },
    editMarkup: async (chatId, msgId, markup) => { edits.push({ chatId, msgId, markup }); return true; },
    executeAction: async (act) => {
      execCalls.push(act);
      return { ok: true, status: act.action === 'pause' ? 'paused' : act.action === 'resume' ? 'running' : 'cancelled', label: 'BTC-USD MM' };
    },
    now,
  });

  // Unlinked chat is blocked and never touches executor
  await svc.handleTelegramCallback({ id: 'cb0', data: 'ba:p:bot_1', message: { message_id: 10, chat: { id: 9999 } } });
  assert.equal(execCalls.length, 0);
  assert.equal(answers[0]!.showAlert, true);

  store.linkSubscriber(W1, '5555', { username: 'alice' }, now());

  // 1. Pause bot -> calls executor, flips inline button to Resume
  await svc.handleTelegramCallback({ id: 'cb1', data: 'ba:p:bot_1', message: { message_id: 11, chat: { id: 5555 } } });
  assert.deepEqual(execCalls[0], { owner: W1, target: 'algo', id: 'bot_1', action: 'pause' });
  assert.match(answers[1]!.text!, /Paused BTC-USD MM/);
  assert.ok(edits[0]!.markup.inline_keyboard.flat().some((b) => b.callback_data === 'ba:r:bot_1'));

  // 2. Tap Stop while paused -> DOES NOT stop yet; swaps to Confirm stop + Cancel (preserving paused state!)
  await svc.handleTelegramCallback({
    id: 'cb2',
    data: 'ba:s:bot_1',
    message: { message_id: 11, chat: { id: 5555 }, reply_markup: edits[0]!.markup },
  });
  assert.equal(execCalls.length, 1, 'first stop tap must ask for confirmation');
  const confirmBtns = edits[1]!.markup.inline_keyboard.flat();
  assert.ok(confirmBtns.some((b) => b.callback_data === 'ba:sc:bot_1'));
  assert.ok(confirmBtns.some((b) => b.callback_data === 'ba:xp:bot_1'));

  // 3. Tap Cancel -> restores Resume button without calling executor
  await svc.handleTelegramCallback({ id: 'cb3', data: 'ba:xp:bot_1', message: { message_id: 11, chat: { id: 5555 } } });
  assert.equal(execCalls.length, 1);
  assert.ok(edits[2]!.markup.inline_keyboard.flat().some((b) => b.callback_data === 'ba:r:bot_1'));

  // 4. Tap Resume -> calls executor resume, flips button back to Pause
  await svc.handleTelegramCallback({ id: 'cb4', data: 'ba:r:bot_1', message: { message_id: 11, chat: { id: 5555 } } });
  assert.deepEqual(execCalls[1], { owner: W1, target: 'algo', id: 'bot_1', action: 'resume' });
  assert.ok(edits[3]!.markup.inline_keyboard.flat().some((b) => b.callback_data === 'ba:p:bot_1'));

  // 5. Confirm Stop -> calls executor stop, swaps to View/New bot, and sends confirmation message
  await svc.handleTelegramCallback({ id: 'cb5', data: 'ba:sc:bot_1', message: { message_id: 11, chat: { id: 5555 } } });
  assert.deepEqual(execCalls[2], { owner: W1, target: 'algo', id: 'bot_1', action: 'stop' });
  assert.ok(edits[4]!.markup.inline_keyboard.flat().some((b) => b.url === 'https://valuedesk.so/bots/new'));
  assert.ok(sent.some((m) => /Stopped BTC-USD MM via Telegram/.test(m.text)));

  // 6. Mute / Unmute button toggles prefs and edits button in-place
  await svc.handleTelegramCallback({
    id: 'cb6',
    data: 'tg:mute',
    message: { message_id: 12, chat: { id: 5555 }, reply_markup: { inline_keyboard: [[{ text: '🔕 Mute alerts', callback_data: 'tg:mute' }]] } },
  });
  assert.equal(store.getSubscriber(W1)!.prefs.enabled, false);
  assert.equal(edits[5]!.markup.inline_keyboard[0]![0]!.callback_data, 'tg:unmute');

  await svc.handleTelegramCallback({
    id: 'cb7',
    data: 'tg:unmute',
    message: { message_id: 12, chat: { id: 5555 }, reply_markup: edits[5]!.markup },
  });
  assert.equal(store.getSubscriber(W1)!.prefs.enabled, true);
  assert.equal(edits[6]!.markup.inline_keyboard[0]![0]!.callback_data, 'tg:mute');

  // 7. pollReplies routes callback_query updates
  const fbStore = new FeedbackStore(':memory:');
  const cbPollFetch = (async () => ({
    ok: true,
    json: async () => ({
      ok: true,
      result: [{ update_id: 99, callback_query: { id: 'cb8', data: 'tg:status', message: { message_id: 12, chat: { id: 5555 } } } }],
    }),
  })) as unknown as typeof fetch;
  const pr = await pollReplies(fbStore, {
    token: '123456:abcdefghijklmnopqrstuvwxyz0123456789',
    chatId: '99999',
    fetch: cbPollFetch,
    timeoutS: 1,
    onCallbackQuery: (cb) => svc.handleTelegramCallback(cb),
  });
  assert.equal(pr.ok, true);
  assert.ok(sent.some((m) => /ValueDesk Alerts Status/.test(m.text)));

  // 8. Executor action forwarder falls back from Standard (404) to VIP (200)
  const seenUrls: string[] = [];
  const forward = createExecutorActionForwarder(
    {
      VALUESCAN_INTERNAL_TOKEN: 'secret-tok',
      VALUESCAN_ORIGIN_SECRET: 'edge-sec',
      VALUESCAN_ADMIN_EXECUTOR_URL: 'https://std.example',
      VALUESCAN_ADMIN_VIP_URL: 'https://vip.example',
    },
    (async (url: string, init?: RequestInit) => {
      seenUrls.push(url);
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      assert.equal(hdrs['X-Internal-Token'], 'secret-tok');
      assert.equal(hdrs['X-Origin-Verify'], 'edge-sec');
      if (url.startsWith('https://std.example')) return { ok: false, status: 404, json: async () => ({ ok: false, error: 'No such bot' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, status: 'paused', label: 'VIP Bot' }) };
    }) as unknown as typeof fetch,
  );
  const fRes = await forward({ owner: W1, target: 'algo', id: 'vip_bot_1', action: 'pause' });
  assert.deepEqual(seenUrls, ['https://std.example/api/copy/v1/internal/tg-action', 'https://vip.example/api/copy/v1/internal/tg-action']);
  assert.equal(fRes.ok, true);
  assert.equal(fRes.label, 'VIP Bot');

  fbStore.close();
  store.close();
});

test('production transfer watcher: seeds existing SoDEX account_flow silently, then delivers new deposits & withdrawals with Portfolio buttons', async () => {
  const sent: Array<{ chatId: string; text: string; markup?: TgReplyMarkup }> = [];
  const store = new TgAlertStore(':memory:');
  const now = () => Date.UTC(2026, 11, 10, 14, 0, 0);
  let flows: Array<Record<string, unknown>> = [
    { type: 'Deposit', status: 'Completed', decimals: 6, amount: '500000000', displaySymbol: 'USDC', chain: 'Arbitrum', txHash: '0xold11111111111111111111', stmp: 1700000000 },
  ];
  const fakeFetch = (async (url: string) => {
    if (url.includes('/biz/mirror/account_flow')) {
      return { ok: true, json: async () => ({ code: '0', data: { accountFlows: flows } }) };
    }
    return { ok: false, json: async () => null };
  }) as unknown as typeof fetch;

  const svc = new TgAlertService(store, {
    botUsername: 'ValueDeskAlertsbot',
    fetch: fakeFetch,
    send: async (chatId, text, markup) => { sent.push({ chatId, text, markup }); return true; },
    now,
  });
  store.linkSubscriber(W1, '7001', { username: 'alice' }, now());
  svc.updatePrefs(W1, { ...DEFAULT_TG_PREFS, account: { deposit: true, withdraw: true, minUsd: 100 } });

  // First poll seeds historical flow silently (zero spam!)
  assert.equal(await svc.pollAccountTransfers(), 0);
  assert.equal(sent.length, 0);

  // Small $25 deposit (< minUsd $100) + $750 completed deposit + $250 withdrawal requested arrive
  flows = [
    { type: 'Deposit', status: 'Completed', decimals: 6, amount: '25000000', displaySymbol: 'USDC', chain: 'Arbitrum', txHash: '0xsmall11111111111111111', stmp: 1796900000 },
    { type: 'Deposit', status: 'Completed', decimals: 6, amount: '750000000', displaySymbol: 'USDC', chain: 'Arbitrum', txHash: '0xdep7501111111111111111', stmp: 1796900100 },
    { type: 'Withdraw', status: 'Completed', decimals: 6, amount: '250000000', displaySymbol: 'USDC', chain: 'Arbitrum', withdrawId: 'wd-999', originTxHash: '0xwd25011111111111111111', stmp: 1796900200 },
    ...flows,
  ];
  assert.equal(await svc.pollAccountTransfers(), 2);
  assert.equal(sent.length, 2);
  assert.match(sent[0]!.text, /Deposit completed: 750 USDC/);
  assert.ok(sent[0]!.markup!.inline_keyboard.flat().some((b) => b.url === 'https://valuedesk.so/portfolio'));
  assert.match(sent[1]!.text, /Withdrawal completed: 250 USDC/);
  assert.ok(sent[1]!.markup!.inline_keyboard.flat().some((b) => b.url === 'https://valuedesk.so/portfolio'));

  // Repeating the poll deduplicates completely
  assert.equal(await svc.pollAccountTransfers(), 0);

  // /help and /stop commands work cleanly
  assert.equal(await svc.handleTelegramMessage({ chat: { id: 7001 }, text: '/help' }), true);
  assert.match(sent[2]!.text, /ValueDesk Alerts Commands/);
  assert.equal(await svc.handleTelegramMessage({ chat: { id: 7001 }, text: '/stop' }), true);
  assert.equal(store.getSubscriber(W1), null);

  store.close();
});
