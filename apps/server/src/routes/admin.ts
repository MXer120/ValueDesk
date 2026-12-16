/**
 * The admin suite's API (dev.valuedesk.so, apps/web/src/admin/): the owner's
 * tickets, numbers, users and status. Every route is a POST under /api/admin/.
 *
 *   POST /api/admin/session          {signIn, password} -> {token, wallet, expiresAt}     admin/auth.ts
 *   POST /api/admin/me               the session: wallet, ends at; the open sessions
 *   POST /api/admin/signout          ends this session
 *   POST /api/admin/sessions/revoke  {action}: signs every session out (signed)
 *   POST /api/admin/tickets          every feedback chat, with its status
 *   POST /api/admin/ticket           {id}: one chat, every message with its page info
 *   POST /api/admin/ticket/image     {id, image}: one screenshot of that chat, its bytes
 *   POST /api/admin/ticket/reply     {id, text, action}: the owner's answer (signed)
 *   POST /api/admin/ticket/status    {id, status, action}: open / waiting / closed (signed)
 *   POST /api/admin/builder          {days?}: volume, fees, wallets, tiers (admin/builderStats.ts)
 *   POST /api/admin/users            every wallet ValueDesk knows: volume, fees, tier, activity
 *   POST /api/admin/analytics        {days?}: visitors, pages, time, places, sources, features
 *   POST /api/admin/overview         the first page in one answer: status as the public page judges it, open
 *                                    tickets, 14 days of volume and fees, the top 5 wallets, 7 days of visitors
 *   POST /api/admin/status           the status of everything (admin/statusView.ts), with the public judgement
 *   POST /api/admin/audit            {before?, kind?}: the audit log, newest first
 *   POST /api/admin/page-error       {message, stack, where, route, build, browser}: an error the page hit,
 *                                    into the audit log (the page shows it too - apps/web/src/admin/Crash.tsx)
 *   POST /api/admin/beta             the wallets that may use beta.valuedesk.so (beta/gate.ts reads the list)
 *   POST /api/admin/beta/add         {address, label}: put a wallet on it, or rename it (the session is enough, owner 2026-11-07)
 *   POST /api/admin/beta/remove      {address}: take a wallet off it (the session is enough); out within seconds
 *   POST /api/admin/board            the kanban board's cards
 *   POST /api/admin/board/add        {title, detail, area}: a planned feature (the session is enough, owner 2026-11-05)
 *   POST /api/admin/board/move       {id, status}: another column, "reviewed" included (the session is enough)
 *
 * THE LOCK IS HERE, NOT IN THE PAGE. In this plugin's own hook (after the hosted gate), before any handler:
 *   1. no password set on this server (admin/auth.ts): every route is a 404, as a
 *      path that does not exist - the suite is off;
 *   2. the Origin must be one of the suite's own (VALUESCAN_ADMIN_ORIGINS, exactly) -
 *      the gate (hosted.ts) checks the same for the `admin` class first;
 *   3. every route but the sign-in needs an open session (Authorization: Bearer vda_…).
 * A write needs, on top, a fresh AdminAction signed by the session's wallet that
 * names exactly this action, target and payload (admin/auth.ts checkAdminAction).
 *
 * Sign-in: the signature first - it must be an admin wallet's - then the password.
 * Five wrong passwords within 15 minutes lock the sign-in for 15 minutes; every
 * wrong password (it comes with a valid admin signature: someone holds the key)
 * and every sign-in is told to the owner by Telegram. Everything is in the audit
 * log (admin/store.ts).
 */
import { inviteService } from './invites.js';
import { tgAlertService } from './tgAlerts.js';
import { vipBox } from '../ops/vipBox.js';
import { CODE_RE, OURS_CODE, VIP_CODE_DAYS, normCode } from '../invites/claim.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { clientKey } from '../hosted.js';
import { isAllowedOrigin, normaliseOrigin } from '../origin.js';
import { KeyedLimiter, type Limit } from '../rateLimit.js';
import { sendTelegramMessage } from '../ops/telegram.js';
import { FeedbackStore } from '../ops/feedbackThreads.js';
import { IMAGE_TYPES } from '../ops/imageCheck.js';
import type { AnalyticsStore } from '../ops/analytics.js';
import type { TiersConfig } from '../builder/config.js';
import { NET } from '../config.js';
import {
  ADMIN_SESSION_TTL_MS, BUILDER_WALLET, adminBearer, adminOriginsFrom, adminPasswordPath, adminWalletsFrom, checkAdminAction, checkAdminSignIn,
  newSessionToken, passwordIsSet, readPasswordHash, verifyPassword,
} from '../admin/auth.js';
import { builderService } from '../builder/service.js';
import { VIP_PROGRAM_FEE, botLadderFee } from '../builder/programs.js';
import { COPY_LADDER_DAYS, copyLadderFee } from '../builder/tiers.js';
import { FEE_PRODUCTS, type FeeProduct } from '../admin/store.js';
import { AdminStore, BOARD_DETAIL_MAX, BOARD_STATUSES, BOARD_TITLE_MAX, TICKET_STATUSES, type BoardStatus, type TicketStatus } from '../admin/store.js';
import { builderOverview, builderUsers, syncFeeOrders } from '../admin/builderStats.js';
import { statusOfEverything, type StatusSources } from '../admin/statusView.js';
import type { AdminActionName } from '../admin/signIn.js';
import { swr, type Swr } from '../admin/swr.js';
import { BETA_LIST_TTL_MS } from '../beta/gate.js';

const MINUTE = 60_000;
const DAY = 86_400_000;

export interface AdminLimits {
  signIn: Limit;
  signInGlobal: Limit;
  read: Limit;
  write: Limit;
}

export const ADMIN_LIMITS: AdminLimits = {
  signIn: { max: 10, windowMs: 15 * MINUTE },
  signInGlobal: { max: 60, windowMs: 60 * MINUTE },
  read: { max: 240, windowMs: MINUTE },
  write: { max: 30, windowMs: MINUTE },
};

/** Wrong passwords within LOCK_WINDOW_MS that lock the sign-in, and for how long after the last one. */
export const LOCK_AFTER = 5;
export const LOCK_WINDOW_MS = 15 * MINUTE;

export const REPLY_MAX = 4000;
/** A beta tester's name on the Beta page. */
export const BETA_LABEL_MAX = 60;
/** How often the builder ledger's counted orders are copied (admin/builderStats.ts syncFeeOrders). */
export const FEE_SYNC_MS = 5 * MINUTE;
/** A read copies the counted orders again only after this long (the page asks several routes at once). */
export const SYNC_GAP_MS = 30_000;
/** How long the executor keeps a wallet's beta answer (apps/executor/src/service.ts betaListed): a change counts for bots within it. */
export const EXECUTOR_BETA_CACHE_MS = 60_000;

export interface AdminRouteOptions {
  store?: AdminStore;
  feedback?: FeedbackStore;
  analytics?: () => AnalyticsStore;
  /** The builder ledger, read-only (null while there is none) and the tiers in force. */
  ledger?: () => DatabaseSync | null;
  tiers?: () => TiersConfig | null;
  status?: StatusSources;
  passwordPath?: string;
  admins?: readonly string[];
  origins?: readonly string[];
  /** Hosted: the edge's country header is believed, and only the suite's own origins pass. */
  hosted?: boolean;
  /** Where the owner hears about sign-ins; also the Telegram copy of an answer. Default Telegram. */
  tell?: (text: string, replyTo?: number | null) => Promise<number | null>;
  limiter?: KeyedLimiter;
  limits?: AdminLimits;
  /** The builder account's balances on SoDEX (tests); default a GET of the gateway, kept a minute. */
  builderAccount?: (builderId: number) => Promise<BuilderAccount | null>;
  /** Our own wallets: always listed, marked internal (VALUESCAN_ADMIN_INTERNAL_WALLETS). */
  internal?: readonly string[];
  /** Every wallet the copy executor knows (tests); default a GET of its /internal/users, kept a minute. */
  executorUsers?: () => Promise<ExecutorUser[] | null>;
  /** The executors' overview (tests); default liveExecutorStats. */
  executorStats?: () => Promise<Array<{ name: string; ok: boolean; stats: Record<string, unknown> | null }>>;
  /** Copy the ledger's counted orders every FEE_SYNC_MS (off in tests). */
  syncTimer?: boolean;
  now?: () => number;
}

const short = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bodyOf = (req: FastifyRequest): Record<string, unknown> => (isRecord(req.body) ? req.body : {});
const idOf = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);

/**
 * What the builder account holds on SoDEX. Every builder fee is credited to it at once, on the
 * engine of the fill (docs/BUILDER-CODES.md §5), so its balance above what was put in is what
 * ValueDesk earned - ALL of it, also on the trades of wallets the ledger never counted (hosted
 * copies, wallets that left no hint). The ledger's per-wallet fees are only that part.
 */
export interface BuilderAccount {
  wallet: string;
  perps: number;
  spot: number;
  /** What was put in (VALUESCAN_BUILDER_FUNDED_USD; 200 = 100 + 100 at the switch, 2026-10-28). */
  funded: number;
  at: number;
}

/** Our own wallets, lower case: the builder wallet and the owner's test wallet unless the env names others. */
export function internalWalletsFrom(raw: string | undefined): string[] {
  const v = (raw ?? '').trim();
  const list = v ? v.split(',').map((x) => x.trim().toLowerCase()) : [BUILDER_WALLET, '0x04fb8f9d0d8cd5495aa47e81ca9804cdf32a277d'];
  return list.filter((a) => /^0x[0-9a-f]{40}$/.test(a));
}

let accountCache: { at: number; value: BuilderAccount | null } | null = null;
/** GET the builder account's vUSDC on both engines from SoDEX's public gateway; a minute's cache. */
export async function liveBuilderAccount(builderId: number, wallet = BUILDER_WALLET, base = NET.restBase, now = Date.now()): Promise<BuilderAccount | null> {
  if (accountCache && now - accountCache.at < 60_000) return accountCache.value;
  const read = async (engine: 'perps' | 'spot'): Promise<number> => {
    const r = await fetch(`${base}/api/v1/${engine}/accounts/${wallet}/balances?accountID=${builderId}`, { signal: AbortSignal.timeout(8_000), headers: { accept: 'application/json' } });
    const j = (await r.json()) as { data?: { balances?: Array<{ coin?: string; total?: string }> } };
    const row = j.data?.balances?.find((b) => b.coin === 'vUSDC');
    const n = Number(row?.total);
    if (!Number.isFinite(n)) throw new Error(`no vUSDC balance on ${engine}`);
    return n;
  };
  let value: BuilderAccount | null = null;
  try {
    const [perps, spot] = await Promise.all([read('perps'), read('spot')]);
    const funded = Number(process.env.VALUESCAN_BUILDER_FUNDED_USD?.trim() || 200);
    value = { wallet, perps, spot, funded: Number.isFinite(funded) ? funded : 200, at: now };
  } catch {
    value = null;
  }
  accountCache = { at: now, value };
  return value;
}

/**
 * One wallet as the copy executor (server 2) knows it: who signed the site's terms or the copy
 * terms, follows a trader, runs an algo or holds a key there. The ledger and the analytics
 * here never see most of them - a terms signer who never traded, a hosted follower.
 */
export interface ExecutorUser {
  owner: string;
  firstAt: number | null;
  lastSignedAt: number | null;
  siteTermsAt: number | null;
  copyTermsAt: number | null;
  country: string | null;
  viewerCountry: string | null;
  copies: number;
  activeCopies: number;
  algos: number;
  liveAlgos: number;
  keys: number;
  lastActivityAt: number | null;
}

let executorCache: { at: number; value: ExecutorUser[] | null } | null = null;
/**
 * GET the executor's user list, straight to its server (VALUESCAN_ADMIN_EXECUTOR_URL, default
 * server 2's origin name): its Caddy asks for the origin secret, the route for the internal token
 * (= the executor's EXECUTOR_BUILDER_TOKEN). A minute's cache; null when it cannot be read.
 */
export async function liveExecutorUsers(env: Readonly<Record<string, string | undefined>> = process.env, now = Date.now()): Promise<ExecutorUser[] | null> {
  if (executorCache && now - executorCache.at < 60_000) return executorCache.value;
  const base = (env.VALUESCAN_ADMIN_EXECUTOR_URL?.trim() || 'https://13-140-77-201.sslip.io').replace(/\/+$/, '');
  const token = env.VALUESCAN_INTERNAL_TOKEN?.trim() ?? '';
  const secret = env.VALUESCAN_ORIGIN_SECRET?.split(',')[0]?.trim() ?? '';
  let value: ExecutorUser[] | null = null;
  if (token) {
    try {
      const r = await fetch(`${base}/api/copy/v1/internal/users`, {
        signal: AbortSignal.timeout(8_000),
        headers: { accept: 'application/json', 'X-Internal-Token': token, ...(secret ? { 'X-Origin-Verify': secret } : {}) },
      });
      const j = (await r.json()) as { users?: unknown };
      if (r.ok && Array.isArray(j.users)) value = (j.users as ExecutorUser[]).filter((u) => typeof u?.owner === 'string' && /^0x[0-9a-f]{40}$/.test(u.owner));
    } catch {
      value = null;
    }
  }
  executorCache = { at: now, value };
  return value;
}

/**
 * The executors' own overview (GET /internal/stats, apps/executor service.ts infraStats): the standard one
 * (VALUESCAN_ADMIN_EXECUTOR_URL) and, when set, the VIP one (VALUESCAN_ADMIN_VIP_URL). Same token and origin secret as
 * the user list; 30 s cache; an executor that does not answer is listed as such (owner 2026-11-08: infrastructure and
 * bot volume across all users on the dev pages).
 */
let infraCache: { at: number; value: Array<{ name: string; ok: boolean; stats: Record<string, unknown> | null }> } | null = null;
export async function liveExecutorStats(env: Readonly<Record<string, string | undefined>> = process.env, now = Date.now()): Promise<Array<{ name: string; ok: boolean; stats: Record<string, unknown> | null }>> {
  if (infraCache && now - infraCache.at < 30_000) return infraCache.value;
  const token = env.VALUESCAN_INTERNAL_TOKEN?.trim() ?? '';
  const secret = env.VALUESCAN_ORIGIN_SECRET?.split(',')[0]?.trim() ?? '';
  const targets = [
    { name: 'Standard (server 2)', base: env.VALUESCAN_ADMIN_EXECUTOR_URL?.trim() || 'https://13-140-77-201.sslip.io' },
    ...(env.VALUESCAN_ADMIN_VIP_URL?.trim() ? [{ name: 'VIP (AWS Tokyo)', base: env.VALUESCAN_ADMIN_VIP_URL.trim() }] : []),
  ];
  const value = await Promise.all(targets.map(async (t) => {
    if (!token) return { name: t.name, ok: false, stats: null };
    try {
      const r = await fetch(`${t.base.replace(/\/+$/, '')}/api/copy/v1/internal/stats`, {
        signal: AbortSignal.timeout(8_000),
        headers: { accept: 'application/json', 'X-Internal-Token': token, ...(secret ? { 'X-Origin-Verify': secret } : {}) },
      });
      const j = (await r.json()) as { stats?: unknown };
      return r.ok && isRecord(j.stats) ? { name: t.name, ok: true, stats: j.stats } : { name: t.name, ok: false, stats: null };
    } catch {
      return { name: t.name, ok: false, stats: null };
    }
  }));
  // The VIP box sleeps when nobody uses it (ops/vipBox.ts): a VIP executor that does not answer says why, never woken from here.
  const vip = value.find((v) => v.name === 'VIP (AWS Tokyo)');
  if (vip && !vip.ok) {
    const s = await vipBox().peek();
    if (s === 'stopped' || s === 'stopping') vip.name = 'VIP (AWS Tokyo), stopped: starts on use';
    else if (s === 'starting') vip.name = 'VIP (AWS Tokyo), starting';
  }
  infraCache = { at: now, value };
  return value;
}

export async function adminRoutes(app: FastifyInstance, opts: AdminRouteOptions = {}) {
  const now = opts.now ?? Date.now;
  const limiter = opts.limiter ?? new KeyedLimiter(5_000);
  const limits = opts.limits ?? ADMIN_LIMITS;
  const admins = opts.admins ?? adminWalletsFrom(process.env.VALUESCAN_ADMIN_WALLETS);
  const origins = (opts.origins ?? adminOriginsFrom(process.env.VALUESCAN_ADMIN_ORIGINS)).map((o) => normaliseOrigin(o) ?? o);
  const passwordPath = opts.passwordPath ?? adminPasswordPath();
  const internal = new Set(opts.internal ?? internalWalletsFrom(process.env.VALUESCAN_ADMIN_INTERNAL_WALLETS));
  const hosted = opts.hosted ?? false;
  const tell = opts.tell ?? ((text: string, replyTo?: number | null) => sendTelegramMessage(text, { replyTo: replyTo ?? null }));
  let storeOpen = opts.store ?? null;
  const store = (): AdminStore => (storeOpen ??= new AdminStore());
  let feedbackOpen = opts.feedback ?? null;
  const feedback = (): FeedbackStore => (feedbackOpen ??= new FeedbackStore());
  // The slow outside reads, answered from the last value and refreshed behind it (admin/swr.ts). Tests
  // that hand their own reads in get them called every time, as before.
  const executorUsersSwr = swr(async () => liveExecutorUsers(), { freshMs: 60_000, maxStaleMs: 30 * MINUTE });
  const executorUsers = opts.executorUsers ?? (async () => (await executorUsersSwr.get()).value);
  const accountSwr = new Map<number, Swr<BuilderAccount | null>>();
  const builderAccount = opts.builderAccount ?? (async (builderId: number) => {
    let s = accountSwr.get(builderId);
    if (!s) accountSwr.set(builderId, (s = swr(() => liveBuilderAccount(builderId), { freshMs: 60_000, maxStaleMs: 30 * MINUTE })));
    return (await s.get()).value;
  });

  const countryOf = (req: FastifyRequest): string | null => {
    if (!hosted) return null;
    const c = String(req.headers['x-viewer-country'] ?? '').trim().toUpperCase();
    return /^[A-Z]{2}$/.test(c) ? c : null;
  };
  const originOk = (o: unknown): boolean => {
    const n = typeof o === 'string' ? normaliseOrigin(o) : null;
    if (n && origins.includes(n)) return true;
    // Local dev: the Vite dev server's loopback origin (the global hook of index.ts checks it too).
    return !hosted && isAllowedOrigin(typeof o === 'string' ? o : undefined);
  };
  const tooMany = (reply: FastifyReply, wait: number) => {
    reply.header('Retry-After', String(wait));
    return reply.code(429).send({ ok: false, error: `too many requests - wait ${wait}s` });
  };

  // --- the lock ------------------------------------------------------------------------------

  type Session = { wallet: string; expiresAt: number; token: string };
  const sessionOf = new WeakMap<FastifyRequest, Session>();
  const session = (req: FastifyRequest): Session => sessionOf.get(req)!;

  // preValidation, not onRequest: it runs after EVERY onRequest hook, so in hosted mode the gate (hosted.ts:
  // origin secret, allow-list, the suite's Origin, its limits) has always had its say first - however the
  // gate and this plugin were registered. The body (32 KB at most) is parsed by then; nothing reads it before.
  app.addHook('preValidation', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!passwordIsSet(passwordPath)) return reply.code(404).send({ error: 'not found', source: 'server' });
    if (req.method !== 'POST') return reply.code(405).send({ ok: false, error: 'POST only' });
    if (!originOk(req.headers.origin)) return reply.code(403).send({ ok: false, error: 'origin not allowed' });
    const who = clientKey(req.ip);
    const isSignIn = req.routeOptions?.url === '/api/admin/session';
    const wait = isSignIn
      ? limiter.take(`signin|${who}`, limits.signIn, now()) ?? limiter.take('signin|*', limits.signInGlobal, now())
      : limiter.take(`read|${who}`, limits.read, now());
    if (wait !== null) return tooMany(reply, wait);
    if (isSignIn) return;
    const token = adminBearer(req.headers.authorization);
    const s = store().session(token, now());
    if (!token || !s) return reply.code(401).send({ ok: false, code: 'session', error: 'sign in again' });
    sessionOf.set(req, { wallet: s.wallet, expiresAt: s.expiresAt, token });
  });

  /** A write's signature, checked and its nonce spent - or the refusal sent (and audited). */
  /**
   * A write the signed-in session is enough for (builder wallet + password, 24 h): paced like a signed one and audited by the
   * route. The beta list since 2026-11-07 (owner: "i dont want to sign for everyone that gets added to beta"), like the board.
   */
  const paced = (req: FastifyRequest, reply: FastifyReply): boolean => {
    const wait = limiter.take(`write|${session(req).wallet}`, limits.write, now());
    if (wait === null) return true;
    void tooMany(reply, wait);
    return false;
  };

  const signed = (req: FastifyRequest, reply: FastifyReply, action: AdminActionName, target: string, payload: unknown): boolean => {
    const s = session(req);
    const wait = limiter.take(`write|${s.wallet}`, limits.write, now());
    if (wait !== null) {
      void tooMany(reply, wait);
      return false;
    }
    const c = checkAdminAction(bodyOf(req).action, { wallet: s.wallet, action, target, payload }, now());
    const ok = c.ok && store().useNonce(c.nonce, c.expiresAt, now());
    if (!ok) {
      store().audit({ kind: action, ok: false, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { target, why: c.ok ? 'replayed signature' : c.error } }, now());
      void reply.code(403).send({ ok: false, code: 'signature', error: c.ok ? 'this signature was used already; sign again' : c.error });
    }
    return ok;
  };

  // --- sessions -----------------------------------------------------------------------------

  app.post('/api/admin/session', { bodyLimit: 8 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const client = clientKey(req.ip);
    const country = countryOf(req);
    const t = now();
    const last = store().lastFailure('signin.password');
    if (store().failures('signin.password', t - LOCK_WINDOW_MS) >= LOCK_AFTER && last !== null) {
      const wait = Math.max(1, Math.ceil((last + LOCK_WINDOW_MS - t) / 1000));
      reply.header('Retry-After', String(wait));
      return reply.code(423).send({ ok: false, code: 'locked', error: `sign-in is locked after ${LOCK_AFTER} wrong passwords - wait ${Math.ceil(wait / 60)} min` });
    }
    const c = checkAdminSignIn(b.signIn, admins, t);
    if (!c.ok) {
      store().audit({ kind: 'signin.signature', ok: false, client, country, detail: { why: c.error } }, t);
      return reply.code(401).send({ ok: false, code: 'signature', error: c.error });
    }
    if (!store().useNonce(c.nonce, c.expiresAt, t)) {
      store().audit({ kind: 'signin.signature', ok: false, wallet: c.owner, client, country, detail: { why: 'replayed signature' } }, t);
      return reply.code(401).send({ ok: false, code: 'signature', error: 'this sign-in was used already; sign again' });
    }
    const hash = readPasswordHash(passwordPath);
    if (!hash || !(await verifyPassword(b.password, hash))) {
      store().audit({ kind: 'signin.password', ok: false, wallet: c.owner, client, country }, t);
      const n = store().failures('signin.password', t - LOCK_WINDOW_MS);
      void tell(`🚨 FAILURE · Admin sign-in refused: wrong password with a valid signature of ${short(c.owner)} (${country ?? 'country unknown'}, ${n}/${LOCK_AFTER} in 15 min)${n >= LOCK_AFTER ? ' - sign-in locked for 15 min' : ''}`).catch(() => null);
      return reply.code(401).send({ ok: false, code: 'password', error: 'wrong password' });
    }
    const token = newSessionToken();
    const expiresAt = t + ADMIN_SESSION_TTL_MS;
    store().openSession(token, { wallet: c.owner, createdAt: t, expiresAt, client, country });
    store().audit({ kind: 'signin', ok: true, wallet: c.owner, client, country, detail: { expiresAt } }, t);
    void tell(`ℹ️ INFO · Admin sign-in: ${short(c.owner)} on dev.valuedesk.so (${country ?? 'country unknown'}), 24 h`).catch(() => null);
    return { ok: true, token, wallet: c.owner, expiresAt };
  });

  app.post('/api/admin/me', { bodyLimit: 1024 }, async (req) => {
    const s = session(req);
    return { ok: true, wallet: s.wallet, expiresAt: s.expiresAt, sessions: store().openSessions(now()) };
  });

  app.post('/api/admin/signout', { bodyLimit: 1024 }, async (req) => {
    const s = session(req);
    store().endSession(s.token, now());
    store().audit({ kind: 'signout', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req) }, now());
    return { ok: true };
  });

  app.post('/api/admin/sessions/revoke', { bodyLimit: 8 * 1024 }, async (req, reply) => {
    if (!signed(req, reply, 'sessions.revoke', 'all sessions', {})) return reply;
    const s = session(req);
    const n = store().endAllSessions(now());
    store().audit({ kind: 'sessions.revoke', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { ended: n } }, now());
    return { ok: true, ended: n };
  });

  // --- tickets --------------------------------------------------------------------------------

  /** The status a chat shows: the owner's, or from its last message (the visitor wrote last: open). */
  const statusOf = (statuses: Map<number, { status: TicketStatus; updatedAt: number }>, t: { id: number; lastAt: number; lastFrom: string | null }): TicketStatus => {
    const set = statuses.get(t.id);
    // A visitor's message after the owner closed or parked it opens it again.
    if (set && !(t.lastFrom === 'user' && t.lastAt > set.updatedAt && set.status !== 'open')) return set.status;
    return t.lastFrom === 'owner' ? 'waiting' : 'open';
  };

  app.post('/api/admin/tickets', { bodyLimit: 1024 }, async () => {
    const statuses = store().ticketStatuses();
    const tickets = feedback().adminThreads().map((t) => ({ ...t, status: statusOf(statuses, t) }));
    return { ok: true, tickets };
  });

  app.post('/api/admin/ticket', { bodyLimit: 1024 }, async (req, reply) => {
    const id = idOf(bodyOf(req).id);
    const t = id === null ? null : feedback().threadById(id);
    if (!t) return reply.code(404).send({ ok: false, error: 'no such ticket' });
    const row = feedback().adminThreads().find((x) => x.id === t.id);
    return {
      ok: true,
      ticket: { ...t, status: row ? statusOf(store().ticketStatuses(), row) : 'open' },
      messages: feedback().adminMessages(t.id),
    };
  });

  app.post('/api/admin/ticket/image', { bodyLimit: 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const id = idOf(b.id);
    const img = id === null || typeof b.image !== 'string' ? null : feedback().adminImage(id, b.image);
    if (!img) return reply.code(404).send({ ok: false, error: 'no such screenshot' });
    reply.header('Content-Type', IMAGE_TYPES[img.row.kind]);
    return reply.send(img.bytes);
  });

  app.post('/api/admin/ticket/reply', { bodyLimit: 32 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const id = idOf(b.id);
    const text = typeof b.text === 'string' ? b.text.trim() : '';
    if (id === null) return reply.code(400).send({ ok: false, error: 'id must be a ticket id' });
    if (!text || text.length > REPLY_MAX) return reply.code(400).send({ ok: false, error: `the answer must be 1 to ${REPLY_MAX} characters` });
    if (!signed(req, reply, 'ticket.reply', `ticket ${id}`, { id, text: b.text })) return reply;
    const s = session(req);
    const saved = feedback().addOwnerMessage(id, text, now());
    if (!saved) return reply.code(404).send({ ok: false, error: 'no such ticket' });
    store().audit({ kind: 'ticket.reply', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { ticket: saved.threadId, message: saved.messageId, chars: text.length } }, now());
    // A reply also answers the ticket: it waits for the visitor now.
    store().setTicketStatus(saved.threadId, 'waiting', s.wallet, now());
    // The Telegram chain keeps every answer, wherever it was written; never awaited.
    const f = feedback();
    void tell(`↩️ Answered on dev.valuedesk.so · thread #${saved.threadId}\n\n${text}`, f.lastTgOf(saved.threadId))
      .then((tg) => (tg ? f.mapTg(tg, saved.threadId, saved.messageId) : undefined))
      .catch(() => null);
    return { ok: true, message: saved.messageId };
  });

  app.post('/api/admin/ticket/status', { bodyLimit: 8 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const id = idOf(b.id);
    const status = b.status as TicketStatus;
    if (id === null || !TICKET_STATUSES.includes(status)) return reply.code(400).send({ ok: false, error: `status must be one of ${TICKET_STATUSES.join(', ')}` });
    if (!signed(req, reply, 'ticket.status', `ticket ${id}`, { id, status })) return reply;
    const t = feedback().threadById(id);
    if (!t) return reply.code(404).send({ ok: false, error: 'no such ticket' });
    const s = session(req);
    store().setTicketStatus(t.id, status, s.wallet, now());
    store().audit({ kind: 'ticket.status', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { ticket: t.id, status } }, now());
    return { ok: true };
  });

  // --- numbers --------------------------------------------------------------------------------

  // The counted orders are copied at most every SYNC_GAP_MS on a read (and every FEE_SYNC_MS by the timer):
  // every page used to copy them again on each of its requests.
  let syncedAt = -Infinity;
  const ledgerAndTiers = (): { ledger: DatabaseSync; cfg: TiersConfig } | null => {
    const cfg = opts.tiers?.() ?? null;
    const ledger = opts.ledger?.() ?? null;
    if (!cfg || !ledger) return null;
    if (now() - syncedAt >= SYNC_GAP_MS) {
      try {
        syncFeeOrders(ledger, store(), cfg.builderId);
        syncedAt = now();
      } catch (e) {
        app.log.warn({ err: e instanceof Error ? e.message : String(e) }, 'admin: copying the counted orders failed');
      }
    }
    return { ledger, cfg };
  };

  if (opts.syncTimer) {
    const timer = setInterval(() => void ledgerAndTiers(), FEE_SYNC_MS);
    timer.unref?.();
    app.addHook('onClose', async () => clearInterval(timer));
  }

  app.post('/api/admin/builder', { bodyLimit: 1024 }, async (req) => {
    const days = Math.max(7, Math.min(120, Number(bodyOf(req).days) || 30));
    const l = ledgerAndTiers();
    if (!l) return { ok: true, builder: null };
    const account = await builderAccount(l.cfg.builderId).catch(() => null);
    return { ok: true, builder: builderOverview(l.ledger, store(), l.cfg, now(), days), account, tiers: l.cfg.tiers, volumeDays: l.cfg.volumeDays };
  });

  app.post('/api/admin/users', { bodyLimit: 1024 }, async () => {
    const l = ledgerAndTiers();
    const builder = l ? builderUsers(l.ledger, store(), l.cfg, now()) : [];
    const activity = opts.analytics ? opts.analytics().walletActivity() : new Map();
    const chats = new Map(feedback().adminThreads().filter((t) => t.wallet).map((t) => [t.wallet!, t.id]));
    const fromExecutor = await executorUsers().catch(() => null);
    const executor = new Map((fromExecutor ?? []).map((u) => [u.owner, u]));
    const all = new Set<string>([...builder.map((u) => u.address), ...activity.keys(), ...chats.keys(), ...executor.keys(), ...internal]);
    const byAddress = new Map(builder.map((u) => [u.address, u]));
    const beta = new Set(store().betaWallets().map((w) => w.address));
    for (const a of beta) all.add(a);
    const users = [...all].map((address) => ({
      address,
      builder: byAddress.get(address) ?? null,
      activity: activity.get(address) ?? null,
      executor: executor.get(address) ?? null,
      ticket: chats.get(address) ?? null,
      internal: internal.has(address),
      beta: beta.has(address),
    }));
    // executorRead false: server 2 could not be read, so its followers and signers are missing from the list.
    return { ok: true, users, builderId: l?.cfg.builderId ?? null, executorRead: fromExecutor !== null };
  });

  app.post('/api/admin/analytics', { bodyLimit: 1024 }, async (req) => {
    if (!opts.analytics) return { ok: true, analytics: null };
    const days = Math.max(1, Math.min(365, Number(bodyOf(req).days) || 30));
    const t = now();
    const to = (Math.floor(t / DAY) + 1) * DAY;
    const a = opts.analytics();
    return { ok: true, analytics: a.summary(to - days * DAY, to, t), recent: a.recentVisits(25) };
  });

  /**
   * The first page in one small answer: only what it shows. It used to ask five routes (tickets, builder,
   * analytics, status, users) for ~25 KB and waited on the slowest - the user list with its read of server 2
   * - to draw the top five wallets. Status here is the public page's judgement (admin/statusView.ts judge).
   */
  app.post('/api/admin/overview', { bodyLimit: 1024 }, async () => {
    const t = now();
    const statuses = store().ticketStatuses();
    const threads = feedback().adminThreads().map((x) => ({ ...x, status: statusOf(statuses, x) }));
    const open = threads.filter((x) => x.status === 'open').sort((a, b) => b.lastAt - a.lastAt);
    const l = ledgerAndTiers();
    const [account, everything] = await Promise.all([
      l ? builderAccount(l.cfg.builderId).catch(() => null) : Promise.resolve(null),
      opts.status ? statusOfEverything(opts.status, t) : Promise.resolve(null),
    ]);
    let builder: Record<string, unknown> | null = null;
    let top: Array<{ address: string; volume30d: number; fees: number }> = [];
    if (l) {
      const b = builderOverview(l.ledger, store(), l.cfg, t, 14);
      builder = { builderId: b.builderId, volume: b.volume, fees: b.fees, wallets: b.wallets, days: b.days.map((d) => ({ day: d.day, volume: d.perps + d.spot, fees: d.feePerps + d.feeSpot })) };
      top = builderUsers(l.ledger, store(), l.cfg, t)
        .filter((u) => u.volume30d > 0)
        .sort((x, y) => y.volume30d - x.volume30d)
        .slice(0, 5)
        .map((u) => ({ address: u.address, volume30d: u.volume30d, fees: u.fees.perps + u.fees.spot }));
    }
    let visitors: Record<string, unknown> | null = null;
    if (opts.analytics) {
      const to = (Math.floor(t / DAY) + 1) * DAY;
      const s = opts.analytics().summary(to - 7 * DAY, to, t) as { totals?: Record<string, unknown> };
      visitors = s.totals ?? null;
    }
    const exec = everything?.executor as { reachable?: boolean; ms?: number; readAt?: number; health?: Record<string, unknown> } | undefined;
    return {
      ok: true,
      at: t,
      status: everything ? {
        judged: everything.judged,
        executor: exec ? {
          reachable: !!exec.reachable, ms: exec.ms ?? null, readAt: exec.readAt ?? null,
          ok: !!exec.health?.ok, brake: exec.health?.brake ?? null, copies: exec.health?.copies ?? null, algos: exec.health?.algos ?? null,
        } : null,
      } : null,
      tickets: { open: open.length, total: threads.length, latest: open.slice(0, 5).map((x) => ({ id: x.id, lastAt: x.lastAt, lastText: x.lastText.slice(0, 160), category: x.category })) },
      builder,
      account,
      top,
      visitors,
      beta: store().betaWallets().length,
    };
  });

  app.post('/api/admin/infra', { bodyLimit: 1024 }, async () => ({ ok: true, executors: await (opts.executorStats ?? (() => liveExecutorStats()))().catch(() => []) }));

  app.post('/api/admin/status', { bodyLimit: 1024 }, async () => {
    if (!opts.status) return { ok: true, status: null };
    return { ok: true, status: await statusOfEverything(opts.status, now()) };
  });

  /** What the page reports about an error it hit: short strings only, cut to size. */
  const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, max) : '');

  app.post('/api/admin/page-error', { bodyLimit: 8 * 1024 }, async (req, reply) => {
    const s = session(req);
    const wait = limiter.take(`pageerr|${s.wallet}`, { max: 20, windowMs: 60 * MINUTE }, now());
    if (wait !== null) return tooMany(reply, wait);
    const b = bodyOf(req);
    store().audit({
      kind: 'page.error', ok: false, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req),
      detail: { message: text(b.message, 400), where: text(b.where, 400), route: text(b.route, 80), build: text(b.build, 40), browser: text(b.browser, 200), stack: text(b.stack, 1800) },
    }, now());
    return { ok: true };
  });

  // --- the beta list (beta.valuedesk.so) ------------------------------------------------------

  /**
   * The list, and how fast a change counts where: the beta site's lock reads it every BETA_LIST_TTL_MS
   * (beta/gate.ts), the main site's page asks per wallet (routes/builder.ts /api/vs/beta/listed, kept a
   * minute in the tab), the executor asks per wallet and keeps the answer EXECUTOR_BETA_CACHE_MS.
   */
  app.post('/api/admin/beta', { bodyLimit: 1024 }, async () => ({
    ok: true,
    wallets: store().betaWallets(),
    takesEffect: { betaSiteMs: BETA_LIST_TTL_MS, mainSiteMs: 60_000, executorMs: EXECUTOR_BETA_CACHE_MS },
  }));

  app.post('/api/admin/beta/add', { bodyLimit: 4 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const address = typeof b.address === 'string' ? b.address.trim().toLowerCase() : '';
    const label = typeof b.label === 'string' ? b.label.replace(/\s+/g, ' ').trim() : '';
    if (!/^0x[0-9a-f]{40}$/.test(address)) return reply.code(400).send({ ok: false, error: 'address must be a 0x wallet address' });
    if (label.length > BETA_LABEL_MAX) return reply.code(400).send({ ok: false, error: `the name must be at most ${BETA_LABEL_MAX} characters` });
    if (!paced(req, reply)) return reply;
    const s = session(req);
    const added = store().addBetaWallet(address, label, s.wallet, now());
    store().audit({ kind: 'beta.add', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { address, label, added } }, now());
    return { ok: true, added, wallets: store().betaWallets() };
  });

  app.post('/api/admin/beta/remove', { bodyLimit: 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const address = typeof b.address === 'string' ? b.address.trim().toLowerCase() : '';
    if (!/^0x[0-9a-f]{40}$/.test(address)) return reply.code(400).send({ ok: false, error: 'address must be a 0x wallet address' });
    if (!paced(req, reply)) return reply;
    const s = session(req);
    const removed = store().removeBetaWallet(address);
    store().audit({ kind: 'beta.remove', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { address, removed } }, now());
    return { ok: true, removed, wallets: store().betaWallets() };
  });

  // --- fee programs (owner 2026-11-08: lower fees for chosen wallets, for a while) ---------------
  // A fee in tenths of a bp (0 and up) or "vip" (the lowest tier of each product), on some of perps, spot, copy and
  // bots, from a time until a time (or until ended). The lowest of tier, programs and VIP is paid; the server and the
  // executor work it out on every read, so an ended program puts the wallet back on its volume tier by itself.
  app.post('/api/admin/fees', { bodyLimit: 1024 }, async () => ({ ok: true, programs: store().feePrograms(), products: FEE_PRODUCTS }));

  app.post('/api/admin/fees/lookup', { bodyLimit: 4 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const address = typeof b.address === 'string' ? b.address.trim().toLowerCase() : '';
    if (!/^0x[0-9a-f]{40}$/.test(address)) return reply.code(400).send({ ok: false, error: 'address must be a 0x wallet address' });
    const svc = builderService();
    const cfg = svc.tiers.current();
    const t = now();
    const terms = svc.terms({ address, nonce: '0'.repeat(32), client: 'admin', hint: false });
    const vol14 = cfg ? svc.volumeUsd(cfg.builderId, address, COPY_LADDER_DAYS) : null;
    const lw = svc.loweredFor(address, t);
    const tierFee = { perps: terms.ok && 'fee' in terms ? terms.fee.perps : null, spot: terms.ok && 'fee' in terms ? terms.fee.spot : null, copy: copyLadderFee(vol14 ?? 0), bots: botLadderFee(vol14 ?? 0) };
    const pays = Object.fromEntries(FEE_PRODUCTS.map((p) => {
      const low = lw.fees[p];
      // perps/spot: the terms already carry the lowered fee (BuilderService.settle); copy/bots as the executor works it out.
      const fee = p === 'perps' || p === 'spot' ? tierFee[p] : Math.min(tierFee[p], low?.fee ?? Infinity);
      return [p, { fee, why: low && (fee === low.fee) ? low.why : 'Volume tier', until: low && fee === low.fee ? low.until : null }];
    }));
    return { ok: true, address, vip: lw.vip, vip14dUsd: svc.vipOf(address)?.volumeUsd ?? null, volume14dUsd: vol14, pays, programs: store().feePrograms().filter((g) => g.address === address) };
  });

  app.post('/api/admin/fees/add', { bodyLimit: 64 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const bad = (error: string) => reply.code(400).send({ ok: false, error });
    const raw = Array.isArray(b.addresses) ? b.addresses : [];
    const addresses = [...new Set(raw.map((x) => (typeof x === 'string' ? x.trim().toLowerCase() : '')))];
    if (!addresses.length || addresses.length > 500) return bad('give 1 to 500 wallet addresses');
    if (addresses.some((a) => !/^0x[0-9a-f]{40}$/.test(a))) return bad('every address must be a 0x wallet address');
    const products = Array.isArray(b.products) ? [...new Set(b.products.filter((p): p is FeeProduct => (FEE_PRODUCTS as readonly unknown[]).includes(p)))] : [];
    if (!products.length) return bad('choose at least one product: perps, spot, copy, bots');
    const fee = b.fee === 'vip' ? VIP_PROGRAM_FEE : Number(b.fee);
    if (fee !== VIP_PROGRAM_FEE && (!Number.isInteger(fee) || fee < 0 || fee > 2000)) return bad('fee must be "vip" or a whole number of tenths of a bp, 0 or more');
    const from = b.from === undefined || b.from === null ? now() : Number(b.from);
    const until = b.until === undefined || b.until === null ? null : Number(b.until);
    if (!Number.isSafeInteger(from) || (until !== null && (!Number.isSafeInteger(until) || until <= from))) return bad('from and until must be times in ms, until after from');
    const label = typeof b.label === 'string' ? b.label.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    const payload = { addresses, products, fee: b.fee === 'vip' ? 'vip' : fee, from, until, label };
    if (!signed(req, reply, 'fees.add', addresses.length === 1 ? addresses[0]! : `${addresses.length} wallets`, payload)) return reply;
    const s = session(req);
    const ids = store().addFeePrograms({ addresses, products, fee, from, until, label, by: s.wallet }, now());
    store().audit({ kind: 'fees.add', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { ...payload, ids } }, now());
    return { ok: true, ids, programs: store().feePrograms() };
  });

  app.post('/api/admin/fees/end', { bodyLimit: 4 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const id = Number(b.id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ ok: false, error: 'id must be a program id' });
    if (!signed(req, reply, 'fees.end', String(id), { id })) return reply;
    const s = session(req);
    const ended = store().endFeeProgram(id, now());
    store().audit({ kind: 'fees.end', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { id, ended } }, now());
    return { ok: true, ended, programs: store().feePrograms() };
  });

  // --- VIP referral codes (owner 2026-11-25) -----------------------------------------------------
  // A code upgraded here gives whoever joins with it the VIP fee for VIP_CODE_DAYS. A VIP wallet's code does so by itself.
  const codeRows = () => {
    const st = inviteService().store;
    const t = now();
    return st.vipCodes().map((c) => ({ ...c, owner: st.ownerOfCode(c.code), ...st.joinsOfCode(c.code, t) }));
  };
  app.post('/api/admin/codes', { bodyLimit: 4 * 1024 }, async (req, reply) => {
    const raw = bodyOf(req).code;
    if (raw === undefined) return { ok: true, days: VIP_CODE_DAYS, codes: codeRows() };
    const code = normCode(String(raw));
    if (!CODE_RE.test(code) || code === OURS_CODE) return reply.code(400).send({ ok: false, error: 'not a trader\'s referral code' });
    if (!paced(req, reply)) return reply;
    const svc = inviteService();
    const owner = await svc.ownerOf(code);
    if (owner === undefined) return reply.code(503).send({ ok: false, error: 'SoDEX did not answer' });
    return { ok: true, code, owner, vip: owner ? svc.isVip(owner, true) : false, upgraded: svc.store.isVipCode(code), ...svc.store.joinsOfCode(code, now()) };
  });
  app.post('/api/admin/codes/add', { bodyLimit: 4 * 1024 }, async (req, reply) => {
    const code = normCode(String(bodyOf(req).code ?? ''));
    if (!CODE_RE.test(code) || code === OURS_CODE) return reply.code(400).send({ ok: false, error: 'not a trader\'s referral code' });
    if (!signed(req, reply, 'codes.add', code, { code })) return reply;
    const svc = inviteService();
    const owner = await svc.ownerOf(code);
    if (owner === undefined) return reply.code(503).send({ ok: false, error: 'SoDEX did not answer' });
    if (owner === null) return reply.code(409).send({ ok: false, error: 'SoDEX has no such referral code' });
    const s = session(req);
    const added = svc.store.addVipCode(code, s.wallet, now());
    store().audit({ kind: 'codes.add', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { code, owner, added } }, now());
    return { ok: true, added, codes: codeRows() };
  });
  app.post('/api/admin/codes/remove', { bodyLimit: 4 * 1024 }, async (req, reply) => {
    const code = normCode(String(bodyOf(req).code ?? ''));
    if (!CODE_RE.test(code)) return reply.code(400).send({ ok: false, error: 'not a referral code' });
    if (!signed(req, reply, 'codes.remove', code, { code })) return reply;
    const s = session(req);
    const removed = inviteService().store.removeVipCode(code);
    store().audit({ kind: 'codes.remove', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { code, removed } }, now());
    return { ok: true, removed, codes: codeRows() };
  });

  // --- the kanban board (sessions write through tools/board.ts) ---------------------------------
  app.post('/api/admin/board', { bodyLimit: 1024 }, async () => ({ ok: true, cards: store().boardCards() }));

  app.post('/api/admin/board/add', { bodyLimit: 16 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const title = typeof b.title === 'string' ? b.title.replace(/\s+/g, ' ').trim() : '';
    const detail = typeof b.detail === 'string' ? b.detail.trim() : '';
    const area = typeof b.area === 'string' ? b.area.trim() : '';
    if (!title || title.length > BOARD_TITLE_MAX) return reply.code(400).send({ ok: false, error: `the title must be 1 to ${BOARD_TITLE_MAX} characters` });
    if (detail.length > BOARD_DETAIL_MAX) return reply.code(400).send({ ok: false, error: `the detail must be at most ${BOARD_DETAIL_MAX} characters` });
    const s = session(req);
    const card = store().addBoardCard({ title, detail, area }, { owner: s.wallet }, now());
    store().audit({ kind: 'board.add', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { id: card.id, title } }, now());
    return { ok: true, card, cards: store().boardCards() };
  });

  app.post('/api/admin/board/move', { bodyLimit: 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const id = Number(b.id);
    const status = b.status as BoardStatus;
    if (!Number.isSafeInteger(id) || id <= 0 || !BOARD_STATUSES.includes(status)) return reply.code(400).send({ ok: false, error: 'id and status are required' });
    if (!store().boardCard(id)) return reply.code(404).send({ ok: false, error: 'no such card' });
    const s = session(req);
    const card = store().moveBoardCard(id, status, { owner: s.wallet }, {}, now());
    store().audit({ kind: 'board.move', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { id, status } }, now());
    return { ok: true, card, cards: store().boardCards() };
  });

  app.post('/api/admin/announce', { bodyLimit: 16 * 1024 }, async (req, reply) => {
    const b = bodyOf(req);
    const title = typeof b.title === 'string' ? b.title.replace(/\s+/g, ' ').trim() : '';
    const body = typeof b.body === 'string' ? b.body.trim() : '';
    const link = typeof b.link === 'string' && /^https?:\/\//.test(b.link.trim()) ? b.link.trim().slice(0, 300) : null;
    if (!title || title.length > 200) return reply.code(400).send({ ok: false, error: 'title must be 1 to 200 characters' });
    if (body.length > 2000) return reply.code(400).send({ ok: false, error: 'body must be at most 2000 characters' });
    const s = session(req);
    const t = now();
    const r = await tgAlertService().publishAnnouncement({
      source: 'valuedesk',
      extId: `vd-admin:${t}:${Math.random().toString(36).slice(2, 8)}`,
      title,
      body,
      link,
      createdBy: s.wallet,
    });
    store().audit({ kind: 'announce.publish', ok: true, wallet: s.wallet, client: clientKey(req.ip), country: countryOf(req), detail: { id: r.item.id, title, sent: r.sent } }, t);
    return { ok: true, announcement: r.item, sent: r.sent };
  });

  app.post('/api/admin/audit', { bodyLimit: 1024 }, async (req) => {
    const b = bodyOf(req);
    const before = idOf(b.before) ?? undefined;
    const kind = typeof b.kind === 'string' && /^[a-z.]{1,40}$/.test(b.kind) ? b.kind : undefined;
    return { ok: true, rows: store().auditRows({ before, kind, limit: 200 }), chain: store().verifyAudit() };
  });
}
