/**
 * User Telegram alerts: SQLite store, 1-click deep-link verification, per-user delivery,
 * SoDEX general announcements watcher, SoDEX maintenance / status notices watcher,
 * and ValueDesk announcements broadcaster.
 *
 * Configuration:
 *   USER_TELEGRAM_BOT_TOKEN     optional dedicated bot token for user alerts (falls back to ALERT_TELEGRAM_TOKEN)
 *   USER_TELEGRAM_BOT_USERNAME  optional bot handle without '@' (auto-discovered via Telegram getMe if unset)
 *   VALUESCAN_TG_ALERTS_DB      path to SQLite db (default <dataDir>/tg-alerts.db)
 *
 * Security & reliability:
 *   - Every send uses a short timeout and never throws or blocks trading/HTTP responses.
 *   - Link codes are 18 random bytes (base64url), single-use, 15-minute TTL.
 *   - Deduplicated via `tg_sent (wallet, event_id)` so restarts never repeat an alert.
 *   - Plain text only (no parse_mode) so untrusted titles/bodies can never inject markup.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from '../builder/paths.js';
import { telegramText } from './telegram.js';
import { SODEX_BIZ, announcementLink, isMaintenanceTitle, plainText } from './sodexWatch.js';
import type { NoticeStore } from './statusNotices.js';
import type { Notice } from './statusModel.js';
import {
  DEFAULT_TG_PREFS,
  parseTgPrefs,
  shouldDeliverAnnouncement,
  shouldDeliverNotice,
  type AlertNoticeInput,
  type AnnouncementItem,
  type AnnouncementSource,
  type TgAlertLinkResponse,
  type TgAlertMeResponse,
  type TgAlertPrefs,
} from './tgAlertsModel.js';

export const tgAlertsDbPath = (): string => process.env.VALUESCAN_TG_ALERTS_DB?.trim() || join(dataDir(), 'tg-alerts.db');

const LINK_TTL_MS = 15 * 60_000;
const TOKEN_RE = /^\d{1,20}:[A-Za-z0-9_-]{20,80}$/;
const TIMEOUT_MS = 6_000;
const SENT_KEEP_MS = 30 * 86_400_000;
const ANNOUNCE_POLL_MS = 10 * 60_000;
const STATUS_SYNC_MS = 60_000;
const TRANSFER_POLL_MS = 60_000;
const TRANSFER_WALLETS_PER_TICK = 15;
const SITE_URL = 'https://valuedesk.so';
const STABLE_COINS = new Set(['USDC', 'VUSDC', 'USDT', 'VUSDT', 'USD', 'DAI', 'USDE']);

export interface TgSubscriber {
  wallet: string;
  chatId: string;
  username: string | null;
  firstName: string | null;
  linkedAt: number;
  prefs: TgAlertPrefs;
  updatedAt: number;
}

export interface TgInlineButton {
  text: string;
  url?: string;
  callback_data?: string;
}

export interface TgReplyMarkup {
  inline_keyboard: TgInlineButton[][];
}

export interface IncomingTgMessage {
  message_id?: number;
  chat?: { id?: number | string; type?: string };
  from?: { id?: number; username?: string; first_name?: string };
  text?: string;
  reply_markup?: TgReplyMarkup;
}

export interface IncomingTgCallback {
  id?: string;
  from?: { id?: number; username?: string; first_name?: string };
  message?: IncomingTgMessage;
  data?: string;
}

export interface TgControlAction {
  owner: string;
  target: 'algo' | 'copy';
  id: string;
  action: 'pause' | 'resume' | 'stop';
}

export interface TgControlResult {
  ok: boolean;
  status?: string;
  label?: string;
  isBot?: boolean;
  error?: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tg_subscribers (
  wallet TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  tg_username TEXT,
  tg_first_name TEXT,
  linked_at INTEGER NOT NULL,
  prefs_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tg_sub_chat ON tg_subscribers (chat_id);

CREATE TABLE IF NOT EXISTS tg_link_codes (
  code TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tg_link_wallet ON tg_link_codes (wallet);

CREATE TABLE IF NOT EXISTS tg_sent (
  wallet TEXT NOT NULL,
  event_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (wallet, event_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS tg_sent_at ON tg_sent (sent_at);

CREATE TABLE IF NOT EXISTS tg_announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  ext_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  created_at INTEGER NOT NULL,
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS tg_ann_at ON tg_announcements (created_at DESC);

CREATE TABLE IF NOT EXISTS tg_meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
) WITHOUT ROWID;
`;

export class TgAlertStore {
  readonly db: DatabaseSync;

  constructor(path = tgAlertsDbPath()) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  getMeta(k: string): string | null {
    const r = this.db.prepare('SELECT v FROM tg_meta WHERE k = ?').get(k) as { v: string } | undefined;
    return r?.v ?? null;
  }

  setMeta(k: string, v: string): void {
    this.db.prepare('INSERT INTO tg_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
  }

  /* ---------------------------------------------------------------- subscribers ----- */

  getSubscriber(wallet: string): TgSubscriber | null {
    const r = this.db.prepare('SELECT wallet, chat_id, tg_username, tg_first_name, linked_at, prefs_json, updated_at FROM tg_subscribers WHERE wallet = ?')
      .get(wallet.toLowerCase()) as Record<string, unknown> | undefined;
    return r ? rowToSub(r) : null;
  }

  getByChat(chatId: string): TgSubscriber[] {
    const rows = this.db.prepare('SELECT wallet, chat_id, tg_username, tg_first_name, linked_at, prefs_json, updated_at FROM tg_subscribers WHERE chat_id = ?')
      .all(String(chatId)) as Array<Record<string, unknown>>;
    return rows.map(rowToSub);
  }

  allSubscribers(): TgSubscriber[] {
    const rows = this.db.prepare('SELECT wallet, chat_id, tg_username, tg_first_name, linked_at, prefs_json, updated_at FROM tg_subscribers')
      .all() as Array<Record<string, unknown>>;
    return rows.map(rowToSub);
  }

  linkSubscriber(wallet: string, chatId: string, meta: { username?: string | null; firstName?: string | null }, now: number): TgSubscriber {
    const w = wallet.toLowerCase();
    const existing = this.getSubscriber(w);
    const prefs = existing ? existing.prefs : DEFAULT_TG_PREFS;
    this.db.prepare(`INSERT INTO tg_subscribers (wallet, chat_id, tg_username, tg_first_name, linked_at, prefs_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(wallet) DO UPDATE SET
        chat_id = excluded.chat_id,
        tg_username = excluded.tg_username,
        tg_first_name = excluded.tg_first_name,
        linked_at = excluded.linked_at,
        updated_at = excluded.updated_at`)
      .run(w, String(chatId), meta.username ?? null, meta.firstName ?? null, now, JSON.stringify(prefs), now);
    return this.getSubscriber(w)!;
  }

  setPrefs(wallet: string, prefs: TgAlertPrefs, now: number): TgSubscriber | null {
    const w = wallet.toLowerCase();
    const r = this.db.prepare('UPDATE tg_subscribers SET prefs_json = ?, updated_at = ? WHERE wallet = ?').run(JSON.stringify(prefs), now, w);
    return Number(r.changes) > 0 ? this.getSubscriber(w) : null;
  }

  unlink(wallet: string): boolean {
    const r = this.db.prepare('DELETE FROM tg_subscribers WHERE wallet = ?').run(wallet.toLowerCase());
    return Number(r.changes) > 0;
  }

  unlinkByChat(chatId: string): number {
    const r = this.db.prepare('DELETE FROM tg_subscribers WHERE chat_id = ?').run(String(chatId));
    return Number(r.changes);
  }

  /* ----------------------------------------------------------------- link codes ----- */

  createLinkCode(wallet: string, now: number): { code: string; expiresAt: number } {
    const w = wallet.toLowerCase();
    const code = `link_${randomBytes(16).toString('base64url')}`;
    const expiresAt = now + LINK_TTL_MS;
    this.db.prepare('DELETE FROM tg_link_codes WHERE expires_at < ? OR (wallet = ? AND used_at IS NULL)').run(now, w);
    this.db.prepare('INSERT INTO tg_link_codes (code, wallet, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)').run(code, w, now, expiresAt);
    return { code, expiresAt };
  }

  consumeLinkCode(code: string, now: number): string | null {
    const r = this.db.prepare('SELECT wallet, expires_at, used_at FROM tg_link_codes WHERE code = ?').get(code) as { wallet: string; expires_at: number; used_at: number | null } | undefined;
    if (!r || r.used_at !== null || Number(r.expires_at) < now) return null;
    const upd = this.db.prepare('UPDATE tg_link_codes SET used_at = ? WHERE code = ? AND used_at IS NULL').run(now, code);
    return Number(upd.changes) === 1 ? r.wallet : null;
  }

  /* ---------------------------------------------------------------------- sent ----- */

  markSent(wallet: string, eventId: string, now: number): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO tg_sent (wallet, event_id, sent_at) VALUES (?, ?, ?)').run(wallet.toLowerCase(), eventId, now);
    return Number(r.changes) === 1;
  }

  pruneSent(beforeMs: number): void {
    this.db.prepare('DELETE FROM tg_sent WHERE sent_at < ?').run(beforeMs);
  }

  /* -------------------------------------------------------------- announcements ----- */

  addAnnouncement(a: { source: AnnouncementSource; extId: string; title: string; body: string; link?: string | null; createdBy?: string | null }, now: number): { item: AnnouncementItem; fresh: boolean } {
    const res = this.db.prepare(`INSERT OR IGNORE INTO tg_announcements (source, ext_id, title, body, link, created_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(a.source, a.extId, a.title.slice(0, 200), a.body.slice(0, 2000), a.link ?? null, now, a.createdBy ?? null);
    const fresh = Number(res.changes) === 1;
    const row = this.db.prepare('SELECT id, source, ext_id, title, body, link, created_at FROM tg_announcements WHERE ext_id = ?').get(a.extId) as Record<string, unknown>;
    return { item: rowToAnn(row), fresh };
  }

  listAnnouncements(limit = 30, source?: AnnouncementSource): AnnouncementItem[] {
    const lim = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = source
      ? (this.db.prepare('SELECT id, source, ext_id, title, body, link, created_at FROM tg_announcements WHERE source = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(source, lim) as Array<Record<string, unknown>>)
      : (this.db.prepare('SELECT id, source, ext_id, title, body, link, created_at FROM tg_announcements ORDER BY created_at DESC, id DESC LIMIT ?').all(lim) as Array<Record<string, unknown>>);
    return rows.map(rowToAnn);
  }
}

function rowToSub(r: Record<string, unknown>): TgSubscriber {
  let prefs = DEFAULT_TG_PREFS;
  try { prefs = parseTgPrefs(JSON.parse(String(r.prefs_json ?? '{}'))); } catch { /* default */ }
  return {
    wallet: String(r.wallet),
    chatId: String(r.chat_id),
    username: r.tg_username ? String(r.tg_username) : null,
    firstName: r.tg_first_name ? String(r.tg_first_name) : null,
    linkedAt: Number(r.linked_at),
    prefs,
    updatedAt: Number(r.updated_at),
  };
}

function rowToAnn(r: Record<string, unknown>): AnnouncementItem {
  return {
    id: Number(r.id),
    source: r.source as AnnouncementSource,
    extId: String(r.ext_id),
    title: String(r.title),
    body: String(r.body),
    link: r.link ? String(r.link) : null,
    createdAt: Number(r.created_at),
  };
}

/* --------------------------------------------------------------- Telegram API ----- */

export function userBotToken(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const dedicated = env.USER_TELEGRAM_BOT_TOKEN?.trim();
  if (dedicated) return dedicated;
  return env.ALERT_TELEGRAM_TOKEN?.trim() ?? '';
}

export function usesDedicatedUserBot(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const dedicated = env.USER_TELEGRAM_BOT_TOKEN?.trim();
  const alert = env.ALERT_TELEGRAM_TOKEN?.trim();
  return !!dedicated && dedicated !== alert;
}

async function botCall<T = unknown>(token: string, method: string, body: Record<string, unknown>, f: typeof fetch = fetch, timeoutMs = TIMEOUT_MS): Promise<T | null> {
  if (!token || !TOKEN_RE.test(token) || !/^[A-Za-z]{3,40}$/.test(method)) return null;
  try {
    const res = await f(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; result?: T } | null;
    return res.ok && json?.ok ? (json.result ?? null) : null;
  } catch {
    return null;
  }
}

export async function sendUserTelegram(
  chatId: string,
  text: string,
  o: { token?: string; fetch?: typeof fetch; replyMarkup?: TgReplyMarkup } = {},
): Promise<boolean> {
  const token = o.token ?? userBotToken();
  if (!token || !chatId) return false;
  const r = await botCall<{ message_id?: number }>(token, 'sendMessage', {
    chat_id: chatId,
    text: telegramText(text),
    disable_web_page_preview: true,
    ...(o.replyMarkup ? { reply_markup: o.replyMarkup } : {}),
  }, o.fetch ?? fetch);
  return typeof r?.message_id === 'number';
}

export async function answerUserTelegramCallback(
  callbackQueryId: string,
  text?: string,
  o: { token?: string; fetch?: typeof fetch; showAlert?: boolean } = {},
): Promise<boolean> {
  const token = o.token ?? userBotToken();
  if (!token || !callbackQueryId) return false;
  const r = await botCall<boolean>(token, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text: text.slice(0, 190) } : {}),
    ...(o.showAlert ? { show_alert: true } : {}),
  }, o.fetch ?? fetch);
  return r === true;
}

export const TG_BOT_COMMANDS: ReadonlyArray<{ command: string; description: string }> = [
  { command: 'status', description: 'Check alert status and linked wallet' },
  { command: 'mute', description: 'Pause Telegram alerts' },
  { command: 'unmute', description: 'Resume Telegram alerts' },
  { command: 'test', description: 'Send a test alert with interactive buttons' },
  { command: 'help', description: 'Show available commands' },
  { command: 'disconnect', description: 'Unlink this Telegram chat from ValueDesk' },
];

export async function setUserTelegramCommands(o: { token?: string; fetch?: typeof fetch } = {}): Promise<boolean> {
  const token = o.token ?? userBotToken();
  if (!token) return false;
  const r = await botCall<boolean>(token, 'setMyCommands', { commands: TG_BOT_COMMANDS }, o.fetch ?? fetch);
  return r === true;
}

export async function editUserTelegramMarkup(
  chatId: string,
  messageId: number,
  replyMarkup: TgReplyMarkup,
  o: { token?: string; fetch?: typeof fetch } = {},
): Promise<boolean> {
  const token = o.token ?? userBotToken();
  if (!token || !chatId || !Number.isFinite(messageId)) return false;
  const r = await botCall<unknown>(token, 'editMessageReplyMarkup', {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: replyMarkup,
  }, o.fetch ?? fetch);
  return r !== null;
}

/* --------------------------------------------------------------- formatting ----- */

const shortWallet = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const REF_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

function safeRefId(ref?: string | null): string | null {
  const s = (ref ?? '').trim();
  return REF_ID_RE.test(s) ? s : null;
}

function safeHttpsUrl(u?: string | null): string | null {
  if (!u || typeof u !== 'string') return null;
  try {
    const parsed = new URL(u.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function formatNoticeMessage(n: AlertNoticeInput): string {
  const badge = n.grade === 'error' ? '🔴' : n.grade === 'warn' ? '🟡' : '🔵';
  const tag = n.kind === 'deposit' ? 'Deposit'
    : n.kind === 'withdraw' ? 'Withdrawal'
    : n.source === 'copy' ? 'Copy'
    : n.kind === 'key-expiry' ? 'Key expiry'
    : n.kind === 'vip-back' ? 'VIP'
    : n.isBot === false ? 'Algo'
    : 'Bot';
  const paper = n.paper ? ' [Practice]' : '';
  const ref = safeRefId(n.ref);
  const url = n.source === 'account' || n.kind === 'deposit' || n.kind === 'withdraw'
    ? `${SITE_URL}/portfolio`
    : n.source === 'copy' ? `${SITE_URL}/copy`
    : n.isBot === false ? `${SITE_URL}/trade`
    : ref ? `${SITE_URL}/bots/${ref}` : `${SITE_URL}/bots`;
  const lines = [`${badge} ValueDesk ${tag}${paper}`, n.title];
  if (n.body) lines.push(n.body);
  lines.push(`Wallet: ${shortWallet(n.owner)} · ${url}`);
  return lines.join('\n');
}

function botControlMarkup(ref: string, state: 'active' | 'paused' | 'confirm-stop' | 'stopped', muted = false): TgReplyMarkup {
  const openBtn: TgInlineButton = { text: '📊 Open bot ↗', url: `${SITE_URL}/bots/${ref}` };
  if (state === 'stopped') {
    return {
      inline_keyboard: [[
        { text: '📊 View bot ↗', url: `${SITE_URL}/bots/${ref}` },
        { text: '➕ New bot ↗', url: `${SITE_URL}/bots/new` },
      ]],
    };
  }
  if (state === 'confirm-stop') {
    return {
      inline_keyboard: [
        [
          { text: '⚠️ Confirm stop', callback_data: `ba:sc:${ref}` },
          { text: 'Cancel', callback_data: `ba:x:${ref}` },
        ],
        [openBtn],
      ],
    };
  }
  const toggleBtn: TgInlineButton = state === 'paused'
    ? { text: '▶️ Resume bot', callback_data: `ba:r:${ref}` }
    : { text: '⏸ Pause bot', callback_data: `ba:p:${ref}` };
  const muteBtn: TgInlineButton = muted
    ? { text: '🔔 Resume alerts', callback_data: 'tg:unmute' }
    : { text: '🔕 Mute alerts', callback_data: 'tg:mute' };
  return {
    inline_keyboard: [
      [toggleBtn, { text: '⏹ Stop bot', callback_data: `ba:s:${ref}` }],
      [openBtn, muteBtn],
    ],
  };
}

function copyControlMarkup(ref: string, state: 'active' | 'paused' | 'confirm-stop' | 'stopped', muted = false): TgReplyMarkup {
  const openBtn: TgInlineButton = { text: '📋 Open Copy ↗', url: `${SITE_URL}/copy` };
  if (state === 'stopped') {
    return {
      inline_keyboard: [[
        openBtn,
        { text: '⚙️ Alert settings ↗', url: `${SITE_URL}/?settings=alerts` },
      ]],
    };
  }
  if (state === 'confirm-stop') {
    return {
      inline_keyboard: [
        [
          { text: '⚠️ Confirm stop', callback_data: `ca:sc:${ref}` },
          { text: 'Cancel', callback_data: `ca:x:${ref}` },
        ],
        [openBtn],
      ],
    };
  }
  const toggleBtn: TgInlineButton = state === 'paused'
    ? { text: '▶️ Resume copy', callback_data: `ca:r:${ref}` }
    : { text: '⏸ Pause copy', callback_data: `ca:p:${ref}` };
  const muteBtn: TgInlineButton = muted
    ? { text: '🔔 Resume alerts', callback_data: 'tg:unmute' }
    : { text: '🔕 Mute alerts', callback_data: 'tg:mute' };
  return {
    inline_keyboard: [
      [toggleBtn, { text: '⏹ Stop copy', callback_data: `ca:s:${ref}` }],
      [openBtn, muteBtn],
    ],
  };
}

export function formatNoticeMarkup(n: AlertNoticeInput): TgReplyMarkup {
  const settingsBtn: TgInlineButton = { text: '⚙️ Alert settings ↗', url: `${SITE_URL}/?settings=alerts` };

  if (n.source === 'account' || n.kind === 'deposit' || n.kind === 'withdraw') {
    return {
      inline_keyboard: [[
        { text: '💼 View Portfolio ↗', url: `${SITE_URL}/portfolio` },
        settingsBtn,
      ]],
    };
  }

  if (n.kind === 'key-expiry') {
    return {
      inline_keyboard: [[
        { text: '🔑 Renew trading key ↗', url: `${SITE_URL}/bots` },
        settingsBtn,
      ]],
    };
  }

  if (n.kind === 'vip-back') {
    return {
      inline_keyboard: [[
        { text: '🤖 Open Bots ↗', url: `${SITE_URL}/bots` },
        settingsBtn,
      ]],
    };
  }

  const ref = safeRefId(n.ref);

  if (n.source === 'copy') {
    if (n.kind === 'halted' || n.kind === 'stopped' || n.kind === 'closed') {
      return { inline_keyboard: [[{ text: '📋 Open Copy ↗', url: `${SITE_URL}/copy` }, settingsBtn]] };
    }
    if (ref) {
      const paused = n.kind === 'paused' || n.kind === 'held' || n.kind === 'blocked';
      return copyControlMarkup(ref, paused ? 'paused' : 'active');
    }
    return {
      inline_keyboard: [[
        { text: '📋 Open Copy ↗', url: `${SITE_URL}/copy` },
        { text: '🔕 Mute alerts', callback_data: 'tg:mute' },
      ]],
    };
  }

  // Non-bot hosted algo order
  if (n.source === 'algo' && n.isBot === false) {
    const tradeBtn: TgInlineButton = { text: '📈 Open Trade ↗', url: `${SITE_URL}/trade` };
    if (n.kind === 'ended' || n.kind === 'stopped' || n.kind === 'failed' || n.kind === 'cancelled') {
      return { inline_keyboard: [[tradeBtn, settingsBtn]] };
    }
    if (ref) {
      const paused = n.kind === 'paused' || n.kind === 'held';
      return {
        inline_keyboard: [
          [
            paused
              ? { text: '▶️ Resume algo', callback_data: `ba:r:${ref}` }
              : { text: '⏸ Pause algo', callback_data: `ba:p:${ref}` },
            { text: '⏹ Cancel algo', callback_data: `ba:s:${ref}` },
          ],
          [tradeBtn],
        ],
      };
    }
    return { inline_keyboard: [[tradeBtn, settingsBtn]] };
  }

  // Bots & Hedges
  if (n.kind === 'ended' || n.kind === 'stopped' || n.kind === 'failed' || n.kind === 'closed') {
    return {
      inline_keyboard: [[
        { text: '📊 View bot ↗', url: ref ? `${SITE_URL}/bots/${ref}` : `${SITE_URL}/bots` },
        { text: '➕ New bot ↗', url: `${SITE_URL}/bots/new` },
      ]],
    };
  }
  if (ref) {
    const paused = n.kind === 'paused' || n.kind === 'held';
    return botControlMarkup(ref, paused ? 'paused' : 'active');
  }
  return {
    inline_keyboard: [[
      { text: '🤖 Open Bots ↗', url: `${SITE_URL}/bots` },
      { text: '🔕 Mute alerts', callback_data: 'tg:mute' },
    ]],
  };
}

export function formatAnnouncementMessage(a: AnnouncementItem): string {
  const head = a.source === 'valuedesk'
    ? '📣 ValueDesk Announcement'
    : a.source === 'sodex-maint'
      ? '🔧 SoDEX / Status Notice'
      : '📰 SoDEX Announcement';
  const lines = [head, a.title];
  if (a.body) lines.push(a.body);
  if (a.link) lines.push(a.link);
  return lines.join('\n');
}

export function formatAnnouncementMarkup(a: AnnouncementItem): TgReplyMarkup {
  const ext = safeHttpsUrl(a.link);
  const settingsBtn: TgInlineButton = { text: '⚙️ Alert settings ↗', url: `${SITE_URL}/?settings=alerts` };

  if (a.source === 'sodex-maint') {
    const statusUrl = `${SITE_URL}/status`;
    const row1: TgInlineButton[] = [
      { text: '🔧 Status page ↗', url: statusUrl },
      { text: '🤖 Check my Bots ↗', url: `${SITE_URL}/bots` },
    ];
    const row2: TgInlineButton[] = ext && ext !== statusUrl
      ? [{ text: '🔗 More info ↗', url: ext }, settingsBtn]
      : [settingsBtn];
    return { inline_keyboard: [row1, row2] };
  }

  if (a.source === 'sodex') {
    const row1: TgInlineButton[] = ext
      ? [{ text: '🔗 More info ↗', url: ext }, { text: '🌐 Open ValueDesk ↗', url: SITE_URL }]
      : [{ text: '🌐 Open ValueDesk ↗', url: SITE_URL }];
    return { inline_keyboard: [row1, [settingsBtn]] };
  }

  // ValueDesk announcement
  const primary: TgInlineButton = ext
    ? { text: '🔗 More info ↗', url: ext }
    : { text: '🌐 Open ValueDesk ↗', url: SITE_URL };
  return { inline_keyboard: [[primary, settingsBtn]] };
}

function welcomeMarkup(): TgReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: '🤖 Open Bots ↗', url: `${SITE_URL}/bots` },
        { text: '📋 Open Copy ↗', url: `${SITE_URL}/copy` },
      ],
      [
        { text: '⚙️ Alert settings ↗', url: `${SITE_URL}/?settings=alerts` },
        { text: '📊 Status', callback_data: 'tg:status' },
      ],
    ],
  };
}

function testAlertMarkup(muted = false): TgReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: '🤖 Open Bots ↗', url: `${SITE_URL}/bots` },
        { text: '⚙️ Alert settings ↗', url: `${SITE_URL}/?settings=alerts` },
      ],
      [
        { text: '📊 Status', callback_data: 'tg:status' },
        muted
          ? { text: '🔔 Resume alerts', callback_data: 'tg:unmute' }
          : { text: '🔕 Mute alerts', callback_data: 'tg:mute' },
      ],
    ],
  };
}

function statusMarkup(allMuted: boolean): TgReplyMarkup {
  return {
    inline_keyboard: [
      [
        allMuted
          ? { text: '🔔 Resume alerts', callback_data: 'tg:unmute' }
          : { text: '🔕 Mute alerts', callback_data: 'tg:mute' },
        { text: '⚙️ Alert settings ↗', url: `${SITE_URL}/?settings=alerts` },
      ],
      [
        { text: '🤖 Open Bots ↗', url: `${SITE_URL}/bots` },
        { text: '📋 Open Copy ↗', url: `${SITE_URL}/copy` },
      ],
    ],
  };
}

function connectMarkup(): TgReplyMarkup {
  return {
    inline_keyboard: [[{ text: '🔗 Connect in ValueDesk ↗', url: `${SITE_URL}/?settings=alerts` }]],
  };
}

/* ------------------------------------------------------------------- service ----- */

export interface TgAlertServiceOptions {
  token?: string;
  botUsername?: string;
  fetch?: typeof fetch;
  send?: (chatId: string, text: string, replyMarkup?: TgReplyMarkup) => Promise<boolean>;
  answerCallback?: (callbackQueryId: string, text?: string, showAlert?: boolean) => Promise<boolean>;
  editMarkup?: (chatId: string, messageId: number, replyMarkup: TgReplyMarkup) => Promise<boolean>;
  executeAction?: (action: TgControlAction) => Promise<TgControlResult>;
  now?: () => number;
  log?: { info?(o: object, m: string): void; warn(o: object, m: string): void };
  biz?: string;
  statusNotices?: () => NoticeStore | null;
}

export class TgAlertService {
  private cachedUsername: string | null = null;
  private usernameCheckedAt = 0;
  private annTimer: ReturnType<typeof setInterval> | null = null;
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private transferTimer: ReturnType<typeof setInterval> | null = null;
  private transferCursor = 0;
  private pollStopped = true;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly store: TgAlertStore, private readonly o: TgAlertServiceOptions = {}) {
    const envUser = (o.botUsername ?? process.env.USER_TELEGRAM_BOT_USERNAME?.trim() ?? '').replace(/^@/, '');
    if (envUser) this.cachedUsername = envUser;
  }

  private now(): number {
    return this.o.now?.() ?? Date.now();
  }

  private token(): string {
    return this.o.token ?? userBotToken();
  }

  get configured(): boolean {
    return TOKEN_RE.test(this.token()) || !!this.o.send;
  }

  private async deliver(chatId: string, text: string, replyMarkup?: TgReplyMarkup): Promise<boolean> {
    if (this.o.send) return this.o.send(chatId, text, replyMarkup);
    return sendUserTelegram(chatId, text, { token: this.token(), fetch: this.o.fetch, replyMarkup });
  }

  private async answerCb(callbackQueryId: string, text?: string, showAlert = false): Promise<boolean> {
    if (this.o.answerCallback) return this.o.answerCallback(callbackQueryId, text, showAlert);
    return answerUserTelegramCallback(callbackQueryId, text, { token: this.token(), fetch: this.o.fetch, showAlert });
  }

  private async updateMarkup(chatId: string, messageId: number | undefined, replyMarkup: TgReplyMarkup): Promise<boolean> {
    if (typeof messageId !== 'number') return false;
    if (this.o.editMarkup) return this.o.editMarkup(chatId, messageId, replyMarkup);
    return editUserTelegramMarkup(chatId, messageId, replyMarkup, { token: this.token(), fetch: this.o.fetch });
  }

  /** Resolves the bot's Telegram username (env override or cached getMe). */
  async botUsername(): Promise<string | null> {
    if (this.cachedUsername) return this.cachedUsername;
    const t = this.now();
    if (t - this.usernameCheckedAt < 5 * 60_000) return null;
    this.usernameCheckedAt = t;
    const tok = this.token();
    if (!TOKEN_RE.test(tok)) return null;
    const me = await botCall<{ username?: string }>(tok, 'getMe', {}, this.o.fetch ?? fetch);
    if (me?.username) {
      this.cachedUsername = me.username.replace(/^@/, '');
      return this.cachedUsername;
    }
    return null;
  }

  async me(wallet: string): Promise<TgAlertMeResponse> {
    const sub = this.store.getSubscriber(wallet);
    const botUsername = await this.botUsername();
    return {
      ok: true,
      configured: this.configured,
      botUsername,
      linked: !!sub,
      subscriber: sub
        ? { username: sub.username, firstName: sub.firstName, linkedAt: sub.linkedAt, prefs: sub.prefs }
        : null,
    };
  }

  async createLink(wallet: string): Promise<TgAlertLinkResponse> {
    const now = this.now();
    const { code, expiresAt } = this.store.createLinkCode(wallet, now);
    const botUsername = await this.botUsername();
    return {
      ok: true,
      configured: this.configured,
      botUsername,
      code,
      deepLink: botUsername ? `https://t.me/${botUsername}?start=${code}` : null,
      command: `/start ${code}`,
      expiresAt,
    };
  }

  updatePrefs(wallet: string, raw: unknown): TgAlertPrefs | null {
    const prefs = parseTgPrefs(raw);
    const sub = this.store.setPrefs(wallet, prefs, this.now());
    return sub ? sub.prefs : null;
  }

  unlink(wallet: string): boolean {
    return this.store.unlink(wallet);
  }

  async sendTest(wallet: string): Promise<{ ok: boolean; error?: string }> {
    const sub = this.store.getSubscriber(wallet);
    if (!sub) return { ok: false, error: 'Telegram is not linked for this wallet yet.' };
    if (!this.configured) return { ok: false, error: 'Telegram bot token is not configured on this server.' };
    const sent = await this.deliver(
      sub.chatId,
      `✅ ValueDesk Test Alert\nYour Telegram alerts are working for ${shortWallet(sub.wallet)}.\nManage alert preferences anytime in Settings → Telegram alerts (${SITE_URL}/?settings=alerts).`,
      testAlertMarkup(!sub.prefs.enabled),
    );
    return sent ? { ok: true } : { ok: false, error: 'Telegram could not deliver the test message. Make sure you started the bot and did not block it.' };
  }

  private formatStatusText(subs: TgSubscriber[]): string {
    const lines = subs.map((s) => {
      const p = s.prefs;
      const on = [
        p.bots.failed || p.bots.stopped ? 'Bots' : null,
        p.trading.copyCritical || p.trading.algo ? 'Copy/Algos' : null,
        p.account.deposit || p.account.withdraw ? 'Transfers' : null,
        p.announcements.valuedesk ? 'ValueDesk news' : null,
        p.announcements.sodex ? 'SoDEX news' : null,
        p.announcements.sodexMaint ? 'Maintenance' : null,
      ].filter(Boolean).join(', ') || 'None';
      return `• ${shortWallet(s.wallet)}: ${p.enabled ? 'ACTIVE' : 'MUTED'} (${on})`;
    });
    return `ValueDesk Alerts Status:\n${lines.join('\n')}`;
  }

  /* --------------------------------------------------------- incoming bot commands ----- */

  /** Handles messages sent by any user to the Telegram bot (/start link_..., /status, /mute, /unmute, /test, /disconnect). */
  async handleTelegramMessage(m: IncomingTgMessage): Promise<boolean> {
    const chatId = m.chat?.id !== undefined ? String(m.chat.id) : '';
    const raw = (m.text ?? '').trim();
    if (!chatId || !raw.startsWith('/')) return false;
    const match = /^\/([a-z_]+)(?:@[A-Za-z0-9_]{3,64})?(?:\s+([\s\S]*))?$/i.exec(raw);
    if (!match) return false;
    const cmd = match[1]!.toLowerCase();
    const arg = (match[2] ?? '').trim();
    const now = this.now();

    if (cmd === 'start') {
      if (arg.startsWith('link_')) {
        const wallet = this.store.consumeLinkCode(arg, now);
        if (!wallet) {
          await this.deliver(
            chatId,
            'That ValueDesk link code is invalid or expired. Open ValueDesk → Settings → Telegram alerts to get a fresh link.',
            connectMarkup(),
          );
          return true;
        }
        this.store.linkSubscriber(wallet, chatId, { username: m.from?.username ?? null, firstName: m.from?.first_name ?? null }, now);
        this.o.log?.info?.({ wallet: shortWallet(wallet) }, 'tg-alerts: wallet linked');
        await this.deliver(
          chatId,
          `✅ Connected to ValueDesk!\nWallet: ${shortWallet(wallet)}\n\nDefault alerts are now ON:\n• Bot stops, errors, liquidations & key expiry\n• Copy trading, algos & deposits/withdrawals\n• ValueDesk & SoDEX announcements + maintenance\n\nCustomize anytime in ValueDesk → Settings → Telegram alerts.\nCommands: /status · /mute · /unmute · /test · /disconnect`,
          welcomeMarkup(),
        );
        return true;
      }
      const existing = this.store.getByChat(chatId);
      if (existing.length) {
        await this.deliver(
          chatId,
          `ValueDesk Alerts is connected to ${existing.map((s) => shortWallet(s.wallet)).join(', ')}.\nCommands: /status · /mute · /unmute · /test · /disconnect`,
          welcomeMarkup(),
        );
      } else {
        await this.deliver(
          chatId,
          `Welcome to ValueDesk Alerts!\nTo link your wallet, open ValueDesk → Settings → Telegram alerts.`,
          connectMarkup(),
        );
      }
      return true;
    }

    if (cmd === 'status') {
      const subs = this.store.getByChat(chatId);
      if (!subs.length) {
        await this.deliver(chatId, `No wallet linked yet. Open ValueDesk → Settings → Telegram alerts to connect.`, connectMarkup());
        return true;
      }
      const allMuted = subs.every((s) => !s.prefs.enabled);
      await this.deliver(chatId, this.formatStatusText(subs), statusMarkup(allMuted));
      return true;
    }

    if (cmd === 'mute' || cmd === 'unmute') {
      const subs = this.store.getByChat(chatId);
      if (!subs.length) {
        await this.deliver(chatId, 'No wallet linked to this chat.', connectMarkup());
        return true;
      }
      const enable = cmd === 'unmute';
      for (const s of subs) this.store.setPrefs(s.wallet, { ...s.prefs, enabled: enable }, now);
      await this.deliver(
        chatId,
        enable ? '🔔 ValueDesk alerts resumed.' : '🔕 ValueDesk alerts muted. Tap below or send /unmute to resume.',
        statusMarkup(!enable),
      );
      return true;
    }

    if (cmd === 'test') {
      const subs = this.store.getByChat(chatId);
      if (!subs.length) {
        await this.deliver(chatId, `No wallet linked yet. Open ValueDesk → Settings → Telegram alerts to connect.`, connectMarkup());
        return true;
      }
      const allMuted = subs.every((s) => !s.prefs.enabled);
      await this.deliver(
        chatId,
        `✅ ValueDesk Test Alert — everything is working for ${subs.map((s) => shortWallet(s.wallet)).join(', ')}.`,
        testAlertMarkup(allMuted),
      );
      return true;
    }

    if (cmd === 'help') {
      const subs = this.store.getByChat(chatId);
      await this.deliver(
        chatId,
        `ValueDesk Alerts Commands:\n/status — Check linked wallet & delivery status\n/mute — Pause Telegram alerts\n/unmute — Resume Telegram alerts\n/test — Send a test alert\n/disconnect — Unlink this chat\n\nManage detailed triggers anytime in ValueDesk → Settings → Telegram alerts.`,
        subs.length ? welcomeMarkup() : connectMarkup(),
      );
      return true;
    }

    if (cmd === 'disconnect' || cmd === 'stop') {
      const removed = this.store.unlinkByChat(chatId);
      await this.deliver(
        chatId,
        removed > 0 ? 'Disconnected. You will no longer receive ValueDesk alerts here.' : 'No wallet was linked to this chat.',
        connectMarkup(),
      );
      return true;
    }

    return false;
  }

  /** Handles inline keyboard button taps (Pause/Resume/Stop bot or copy, Mute/Unmute, Status). */
  async handleTelegramCallback(cb: IncomingTgCallback): Promise<boolean> {
    const cbId = typeof cb.id === 'string' ? cb.id : '';
    const data = typeof cb.data === 'string' ? cb.data.trim() : '';
    const chatId = cb.message?.chat?.id !== undefined ? String(cb.message.chat.id) : '';
    const msgId = cb.message?.message_id;
    if (!cbId || !data || !chatId) return false;
    if (!data.startsWith('tg:') && !data.startsWith('ba:') && !data.startsWith('ca:')) return false;

    const subs = this.store.getByChat(chatId);
    if (!subs.length) {
      await this.answerCb(cbId, 'No ValueDesk wallet is linked to this chat.', true);
      return true;
    }
    const now = this.now();

    if (data === 'tg:status') {
      await this.answerCb(cbId, 'Showing alert status');
      const allMuted = subs.every((s) => !s.prefs.enabled);
      await this.deliver(chatId, this.formatStatusText(subs), statusMarkup(allMuted));
      return true;
    }

    if (data === 'tg:mute' || data === 'tg:unmute') {
      const enable = data === 'tg:unmute';
      for (const s of subs) this.store.setPrefs(s.wallet, { ...s.prefs, enabled: enable }, now);
      await this.answerCb(cbId, enable ? '🔔 Alerts resumed' : '🔕 Alerts muted');
      const existing = cb.message?.reply_markup?.inline_keyboard;
      if (existing && Array.isArray(existing)) {
        const nextKeyboard = existing.map((row) =>
          row.map((btn) =>
            btn.callback_data === 'tg:mute' || btn.callback_data === 'tg:unmute'
              ? (enable ? { text: '🔕 Mute alerts', callback_data: 'tg:mute' } : { text: '🔔 Resume alerts', callback_data: 'tg:unmute' })
              : btn,
          ),
        );
        await this.updateMarkup(chatId, msgId, { inline_keyboard: nextKeyboard });
      }
      return true;
    }

    // Bot/Algo or Copy control button: (ba|ca):(p|r|s|sc|x|xp):<id>
    const m = /^(ba|ca):(p|r|s|sc|xp|x):([A-Za-z0-9_-]{1,40})$/.exec(data);
    if (!m) {
      await this.answerCb(cbId, 'Unknown action.', true);
      return true;
    }
    const kind = m[1] as 'ba' | 'ca';
    const op = m[2] as 'p' | 'r' | 's' | 'sc' | 'x' | 'xp';
    const refId = m[3]!;
    const target: 'algo' | 'copy' = kind === 'ba' ? 'algo' : 'copy';
    const allMuted = subs.every((s) => !s.prefs.enabled);
    const buildMarkup = (state: 'active' | 'paused' | 'confirm-stop' | 'stopped', wasPaused = false): TgReplyMarkup => {
      if (state === 'confirm-stop') {
        const cancelData = `${kind}:${wasPaused ? 'xp' : 'x'}:${refId}`;
        const openBtn: TgInlineButton = kind === 'ba'
          ? { text: '📊 Open bot ↗', url: `${SITE_URL}/bots/${refId}` }
          : { text: '📋 Open Copy ↗', url: `${SITE_URL}/copy` };
        return {
          inline_keyboard: [
            [
              { text: '⚠️ Confirm stop', callback_data: `${kind}:sc:${refId}` },
              { text: 'Cancel', callback_data: cancelData },
            ],
            [openBtn],
          ],
        };
      }
      return kind === 'ba' ? botControlMarkup(refId, state, allMuted) : copyControlMarkup(refId, state, allMuted);
    };

    if (op === 's') {
      const wasPaused = (cb.message?.reply_markup?.inline_keyboard ?? [])
        .some((row) => row.some((btn) => btn.callback_data === `${kind}:r:${refId}`));
      await this.answerCb(cbId, 'Tap Confirm stop to stop it.');
      await this.updateMarkup(chatId, msgId, buildMarkup('confirm-stop', wasPaused));
      return true;
    }

    if (op === 'x' || op === 'xp') {
      await this.answerCb(cbId, 'Cancelled');
      await this.updateMarkup(chatId, msgId, buildMarkup(op === 'xp' ? 'paused' : 'active'));
      return true;
    }

    if (!this.o.executeAction) {
      await this.answerCb(cbId, 'Remote bot controls are not configured on this server.', true);
      return true;
    }

    const action: 'pause' | 'resume' | 'stop' = op === 'p' ? 'pause' : op === 'r' ? 'resume' : 'stop';
    let lastError = 'Could not find that bot or copy for your wallet.';
    let res: TgControlResult | null = null;
    for (const s of subs) {
      const attempt = await this.o.executeAction({ owner: s.wallet, target, id: refId, action }).catch((e) => ({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      }));
      if (attempt.ok) {
        res = attempt;
        break;
      }
      if (attempt.error) lastError = attempt.error;
    }

    if (!res?.ok) {
      await this.answerCb(cbId, lastError, true);
      return true;
    }

    const label = res.label || (target === 'algo' ? `Bot ${refId}` : `Copy ${refId}`);
    if (action === 'pause') {
      await this.answerCb(cbId, `⏸ Paused ${label}`);
      await this.updateMarkup(chatId, msgId, buildMarkup('paused'));
    } else if (action === 'resume') {
      await this.answerCb(cbId, `▶️ Resumed ${label}`);
      await this.updateMarkup(chatId, msgId, buildMarkup('active'));
    } else {
      await this.answerCb(cbId, `⏹ Stopped ${label}`);
      await this.updateMarkup(chatId, msgId, buildMarkup('stopped'));
      await this.deliver(
        chatId,
        `⏹ Stopped ${label} via Telegram.`,
        buildMarkup('stopped'),
      );
    }
    return true;
  }

  /* --------------------------------------------------------------- dispatching ----- */

  /** Delivers one engine notice (bot, hedge, copy, or algo) to its owner if subscribed and enabled. */
  async dispatchNotice(n: AlertNoticeInput): Promise<boolean> {
    const sub = this.store.getSubscriber(n.owner);
    if (!sub) return false;
    const now = this.now();
    if (!shouldDeliverNotice(sub.prefs, n, now)) return false;
    if (!this.store.markSent(sub.wallet, `notice:${n.id}`, now)) return false;
    return this.deliver(sub.chatId, formatNoticeMessage(n), formatNoticeMarkup(n));
  }

  /** Stores an announcement once and fans it out to every eligible linked subscriber. */
  async publishAnnouncement(a: {
    source: AnnouncementSource;
    extId: string;
    title: string;
    body: string;
    link?: string | null;
    createdBy?: string | null;
    /** When true, store without notifying subscribers (used to seed old SoDEX items on first boot). */
    silent?: boolean;
  }): Promise<{ item: AnnouncementItem; fresh: boolean; sent: number }> {
    const now = this.now();
    const { item, fresh } = this.store.addAnnouncement(a, now);
    if (!fresh || a.silent) return { item, fresh, sent: 0 };

    const msg = formatAnnouncementMessage(item);
    const markup = formatAnnouncementMarkup(item);
    let sent = 0;
    for (const sub of this.store.allSubscribers()) {
      if (!shouldDeliverAnnouncement(sub.prefs, item, now)) continue;
      if (!this.store.markSent(sub.wallet, `ann:${item.extId}`, now)) continue;
      const ok = await this.deliver(sub.chatId, msg, markup).catch(() => false);
      if (ok) sent += 1;
    }
    if (sent > 0) this.o.log?.info?.({ source: item.source, extId: item.extId, sent }, 'tg-alerts: announcement sent');
    return { item, fresh, sent };
  }

  /* ------------------------------------------------ SoDEX & status watchers ----- */

  /** Polls SoDEX's public announcements list for new non-maintenance announcements (listings, delistings, SoPoints, rules). */
  async pollSodexAnnouncements(): Promise<number> {
    const f = this.o.fetch ?? fetch;
    const biz = this.o.biz ?? SODEX_BIZ;
    const seeded = this.store.getMeta('sodex_ann_seeded') === '1';
    const res = await f(`${biz}/biz/announcements?page=1&size=20&lang=en`, {
      signal: AbortSignal.timeout(8_000),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return 0;
    const list = (await res.json().catch(() => null)) as { code?: number; data?: { articles?: Array<{ id?: unknown; title?: unknown; createdAt?: unknown }> } } | null;
    if (list?.code !== 0 || !Array.isArray(list.data?.articles)) return 0;

    let sent = 0;
    for (const a of list.data.articles) {
      const id = typeof a.id === 'number' && Number.isSafeInteger(a.id) ? a.id : null;
      const title = typeof a.title === 'string' ? a.title.trim() : '';
      if (id === null || !title) continue;
      // Maintenance titles are tracked & broadcast via statusNotices (sodex-maint), avoiding double alerts.
      if (isMaintenanceTitle(title)) continue;
      const extId = `sodex-ann:${id}`;
      let body = '';
      if (seeded) {
        try {
          const dres = await f(`${biz}/biz/announcements/detail/${id}?lang=en`, {
            signal: AbortSignal.timeout(8_000),
            headers: { accept: 'application/json' },
          });
          if (dres.ok) {
            const detail = (await dres.json().catch(() => null)) as { code?: number; data?: { body?: unknown } } | null;
            if (detail?.code === 0 && typeof detail.data?.body === 'string') {
              body = plainText(detail.data.body).slice(0, 420);
            }
          }
        } catch { /* title + link is enough */ }
      }
      const r = await this.publishAnnouncement({
        source: 'sodex',
        extId,
        title,
        body,
        link: announcementLink(id),
        silent: !seeded,
      });
      sent += r.sent;
    }
    if (!seeded) this.store.setMeta('sodex_ann_seeded', '1');
    return sent;
  }

  /** Syncs open/new status notices (SoDEX maintenance + ValueDesk incidents/maintenance) into Telegram alerts. */
  async syncStatusNotices(noticeStore?: NoticeStore | null): Promise<number> {
    const ns = noticeStore ?? this.o.statusNotices?.() ?? null;
    if (!ns) return 0;
    const seeded = this.store.getMeta('status_ann_seeded') === '1';
    let sent = 0;
    const all = ns.all().slice(0, 20);
    for (const n of all) {
      const updates = n.updates ?? [];
      const latest = updates[updates.length - 1];
      const stage = latest?.stage ?? (n.kind === 'maintenance' ? 'scheduled' : 'investigating');
      const extId = `status:${n.id}:${stage}:${updates.length}`;
      const body = formatStatusSummary(n, stage);
      const r = await this.publishAnnouncement({
        source: 'sodex-maint',
        extId,
        title: `${n.source === 'sodex' ? 'SoDEX' : 'ValueDesk'}: ${n.title} (${stage.replace(/_/g, ' ')})`,
        body,
        link: n.link ?? `${SITE_URL}/status`,
        silent: !seeded,
      });
      sent += r.sent;
    }
    if (!seeded) this.store.setMeta('status_ann_seeded', '1');
    return sent;
  }

  /**
   * Polls SoDEX's public `account_flow` endpoint for linked subscribers with deposit/withdrawal alerts enabled.
   * Seeds each wallet silently on its first check so connecting Telegram never replays historical transfers.
   */
  async pollAccountTransfers(): Promise<number> {
    const f = this.o.fetch ?? fetch;
    const biz = this.o.biz ?? SODEX_BIZ;
    const eligible = this.store.allSubscribers().filter(
      (s) => s.prefs.enabled && (s.prefs.account.deposit || s.prefs.account.withdraw),
    );
    if (!eligible.length) return 0;

    const batchSize = Math.min(eligible.length, TRANSFER_WALLETS_PER_TICK);
    const startIdx = this.transferCursor % eligible.length;
    this.transferCursor = (startIdx + batchSize) % eligible.length;

    let sent = 0;
    const now = this.now();
    for (let i = 0; i < batchSize; i++) {
      const sub = eligible[(startIdx + i) % eligible.length]!;
      const seedKey = `acct_flow_seeded:${sub.wallet}`;
      const seeded = this.store.getMeta(seedKey) === '1';
      let flows: Array<Record<string, unknown>> = [];
      try {
        const res = await f(`${biz}/biz/mirror/account_flow`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ account: sub.wallet, start: 0, end: 0, limit: 10 }),
          signal: AbortSignal.timeout(6_000),
        });
        if (!res.ok) continue;
        const json = (await res.json().catch(() => null)) as { code?: unknown; data?: { accountFlows?: unknown[] } } | null;
        if (!json || String(json.code) !== '0' || !Array.isArray(json.data?.accountFlows)) continue;
        flows = json.data.accountFlows.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
      } catch {
        continue;
      }

      for (const r of flows) {
        const parsed = parseAccountFlowRow(r);
        if (!parsed) continue;
        const eventKey = `flow:${parsed.kind}:${parsed.flowId}:${parsed.state}`;
        if (!seeded) {
          this.store.markSent(sub.wallet, `notice:${eventKey}`, now);
          continue;
        }
        // Only notify on meaningful states (completed, failed, under review, or initial withdrawal request).
        if (parsed.state === 'pending' && parsed.kind === 'deposit') continue;
        const amtText = formatTokenAmount(parsed.amount, parsed.coin);
        const title = parsed.kind === 'withdraw'
          ? `Withdrawal ${parsed.status.toLowerCase()}: ${amtText}`
          : `Deposit ${parsed.status.toLowerCase()}: ${amtText}`;
        const bodyParts = [`Chain: ${parsed.chain}`, `Status: ${parsed.status}`];
        if (parsed.txHash) bodyParts.push(`Tx: ${parsed.txHash.slice(0, 10)}…${parsed.txHash.slice(-6)}`);
        const ok = await this.dispatchNotice({
          id: eventKey,
          owner: sub.wallet,
          source: 'account',
          ref: parsed.flowId,
          kind: parsed.kind,
          grade: parsed.state === 'failed' ? 'error' : parsed.state === 'review' ? 'warn' : 'info',
          title,
          body: bodyParts.join(' · '),
          at: parsed.time || now,
          paper: false,
          amountUsd: parsed.amountUsd,
        });
        if (ok) sent += 1;
      }
      if (!seeded) this.store.setMeta(seedKey, '1');
    }
    return sent;
  }

  /* --------------------------------------------------- background loops & poller ----- */

  /** Starts periodic SoDEX announcement + status sync + transfer watcher + dedicated bot poller (if USER_TELEGRAM_BOT_TOKEN is separate). */
  start(o: { pollDedicatedBot?: boolean } = {}): void {
    if (!this.annTimer) {
      void this.pollSodexAnnouncements().catch((e) => this.o.log?.warn({ err: String(e) }, 'tg-alerts: SoDEX announcements poll failed'));
      this.annTimer = setInterval(() => {
        void this.pollSodexAnnouncements().catch((e) => this.o.log?.warn({ err: String(e) }, 'tg-alerts: SoDEX announcements poll failed'));
        this.store.pruneSent(this.now() - SENT_KEEP_MS);
      }, ANNOUNCE_POLL_MS);
      this.annTimer.unref?.();
    }
    if (!this.statusTimer && this.o.statusNotices) {
      void this.syncStatusNotices().catch((e) => this.o.log?.warn({ err: String(e) }, 'tg-alerts: status sync failed'));
      this.statusTimer = setInterval(() => {
        void this.syncStatusNotices().catch((e) => this.o.log?.warn({ err: String(e) }, 'tg-alerts: status sync failed'));
      }, STATUS_SYNC_MS);
      this.statusTimer.unref?.();
    }
    if (!this.transferTimer) {
      void this.pollAccountTransfers().catch((e) => this.o.log?.warn({ err: String(e) }, 'tg-alerts: transfer poll failed'));
      this.transferTimer = setInterval(() => {
        void this.pollAccountTransfers().catch((e) => this.o.log?.warn({ err: String(e) }, 'tg-alerts: transfer poll failed'));
      }, TRANSFER_POLL_MS);
      this.transferTimer.unref?.();
    }
    if (o.pollDedicatedBot && usesDedicatedUserBot() && this.pollStopped) {
      void setUserTelegramCommands({ token: this.token(), fetch: this.o.fetch }).catch(() => {});
      this.startDedicatedPoller();
    }
  }

  stop(): void {
    if (this.annTimer) clearInterval(this.annTimer);
    if (this.statusTimer) clearInterval(this.statusTimer);
    if (this.transferTimer) clearInterval(this.transferTimer);
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.annTimer = null;
    this.statusTimer = null;
    this.transferTimer = null;
    this.pollTimer = null;
    this.pollStopped = true;
  }

  /** One getUpdates round for a dedicated user alerts bot (exported for tests). */
  async pollDedicatedOnce(timeoutS = 40): Promise<boolean> {
    const tok = this.token();
    if (!TOKEN_RE.test(tok)) return false;
    const offset = Number(this.store.getMeta('user_bot_offset') ?? 0) || 0;
    const updates = await botCall<Array<{ update_id?: number; message?: IncomingTgMessage; callback_query?: IncomingTgCallback }>>(
      tok,
      'getUpdates',
      { offset, timeout: timeoutS, allowed_updates: ['message', 'callback_query'] },
      this.o.fetch ?? fetch,
      (timeoutS + 15) * 1000,
    );
    if (!Array.isArray(updates)) return false;
    let next = offset;
    for (const u of updates) {
      if (typeof u?.update_id !== 'number') continue;
      next = Math.max(next, u.update_id + 1);
      if (u.callback_query) await this.handleTelegramCallback(u.callback_query).catch(() => {});
      if (u.message) await this.handleTelegramMessage(u.message).catch(() => {});
    }
    if (next !== offset) this.store.setMeta('user_bot_offset', String(next));
    return true;
  }

  private startDedicatedPoller(): void {
    this.pollStopped = false;
    let wait = 5_000;
    const loop = async (): Promise<void> => {
      if (this.pollStopped) return;
      const ok = await this.pollDedicatedOnce(40).catch(() => false);
      if (ok) wait = 5_000;
      else {
        this.o.log?.warn({ retryInS: wait / 1000 }, 'tg-alerts: Telegram getUpdates failed (another poller on this bot, or Telegram unreachable)');
        wait = Math.min(wait * 2, 120_000);
      }
      if (!this.pollStopped) {
        this.pollTimer = setTimeout(() => void loop(), ok ? 0 : wait);
        this.pollTimer.unref?.();
      }
    };
    void loop();
  }
}

function parseAccountFlowRow(r: Record<string, unknown>): {
  flowId: string;
  kind: 'deposit' | 'withdraw';
  coin: string;
  amount: number;
  amountUsd: number | undefined;
  chain: string;
  state: 'completed' | 'failed' | 'review' | 'pending';
  status: string;
  time: number;
  txHash: string | null;
} | null {
  const type = String(r.type ?? '');
  const kind: 'deposit' | 'withdraw' | null = /withdraw/i.test(type) ? 'withdraw' : /deposit/i.test(type) ? 'deposit' : null;
  if (!kind) return null;
  const rawStatus = String(r.status ?? '');
  const state: 'completed' | 'failed' | 'review' | 'pending' =
    rawStatus === 'Success' || rawStatus === 'Completed' ? 'completed'
    : rawStatus === 'Failed' ? 'failed'
    : rawStatus === 'Suspicious' ? 'review'
    : 'pending';
  const status = state === 'completed' ? 'Completed'
    : state === 'failed' ? 'Failed'
    : state === 'review' ? 'Under review'
    : rawStatus === 'Requesting' ? 'Requested'
    : rawStatus || 'Pending';
  const decRaw = typeof r.decimals === 'number' ? r.decimals : Number.parseInt(String(r.decimals ?? ''), 10);
  const dec = Number.isFinite(decRaw) && decRaw >= 0 && decRaw <= 36 ? decRaw : 18;
  const amountRaw = Number(r.amount);
  const amount = Number.isFinite(amountRaw) ? amountRaw / 10 ** dec : 0;
  const coin = String(r.displaySymbol || r.coin || r.token || 'USDC').trim();
  const amountUsd = STABLE_COINS.has(coin.toUpperCase()) ? amount : undefined;
  const origin = typeof r.originTxHash === 'string' && r.originTxHash ? r.originTxHash : null;
  const vc = typeof r.txHash === 'string' && r.txHash ? r.txHash : null;
  const flowId = String(r.withdrawId ?? vc ?? origin ?? `${r.stmp ?? ''}:${r.amount ?? ''}`).slice(0, 80);
  if (!flowId) return null;
  const rawTime = Number(r.statusTime || r.stmp || 0);
  const time = Number.isFinite(rawTime) && rawTime > 0 ? (rawTime < 1e12 ? rawTime * 1000 : rawTime) : 0;
  return {
    flowId,
    kind,
    coin,
    amount,
    amountUsd,
    chain: String(r.chain || 'ValueChain'),
    state,
    status,
    time,
    txHash: kind === 'withdraw' ? (origin ?? vc) : (origin ?? vc),
  };
}

function formatTokenAmount(amount: number, coin: string): string {
  if (!Number.isFinite(amount) || amount <= 0) return coin;
  const abs = Math.abs(amount);
  const formatted = abs >= 1000
    ? amount.toLocaleString('en-US', { maximumFractionDigits: 2 })
    : abs >= 1
      ? amount.toLocaleString('en-US', { maximumFractionDigits: 4 })
      : amount.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return `${formatted} ${coin}`;
}

function formatStatusSummary(n: Notice, stage: string): string {
  const latest = n.updates?.[n.updates.length - 1];
  const parts: string[] = [];
  if (latest?.text) parts.push(latest.text);
  if (n.kind === 'maintenance' && n.startsAt) {
    const start = new Date(n.startsAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const end = n.endsAt ? new Date(n.endsAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : null;
    parts.push(end ? `Window: ${start} → ${end}` : `Starts: ${start}`);
  }
  if (!parts.length) parts.push(`Status: ${stage.replace(/_/g, ' ')}`);
  return parts.join('\n');
}
