/**
 * User Telegram alerts routes (ops/tgAlerts.ts, ops/tgAlertsModel.ts).
 *
 *   GET  /api/vs/alerts/telegram/me      wallet's Telegram link status and alert preferences (wallet session Bearer)
 *   POST /api/vs/alerts/telegram/link    generate a 15-min deep-link / /start code to connect Telegram (wallet session)
 *   POST /api/vs/alerts/telegram/prefs   update alert toggles, quiet hours, market filters (wallet session)
 *   POST /api/vs/alerts/telegram/test    send a live test message to verify Telegram delivery (wallet session)
 *   POST /api/vs/alerts/telegram/unlink  disconnect Telegram for this wallet (wallet session)
 *   GET  /api/vs/announcements           recent ValueDesk, SoDEX, and SoDEX maintenance announcements (public)
 *   POST /api/vs/internal/tg-notice      internal executor hook (X-Internal-Token) to push real-time bot/copy notices
 */
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { clientKey } from '../hosted.js';
import { KeyedLimiter, type Limit } from '../rateLimit.js';
import { channelFrom } from '../beta/gate.js';
import { FeedbackSessions, sessionBearer } from '../ops/feedbackAuth.js';
import { feedbackDbPath } from '../ops/feedbackThreads.js';
import { StatusStore } from '../ops/status.js';
import { TgAlertService, TgAlertStore, type TgControlAction, type TgControlResult } from '../ops/tgAlerts.js';
import type { AlertNoticeInput, AnnouncementSource } from '../ops/tgAlertsModel.js';

const MINUTE = 60_000;
export const TG_ALERT_LIMITS: { read: Limit; write: Limit; test: Limit } = {
  read: { max: 120, windowMs: MINUTE },
  write: { max: 30, windowMs: MINUTE },
  test: { max: 5, windowMs: 5 * MINUTE },
};

function tokenOk(want: string, given: unknown): boolean {
  if (!want || typeof given !== 'string') return false;
  const a = Buffer.from(want);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const DEFAULT_EXECUTOR_URL = 'https://13-140-77-201.sslip.io';

/** Forwards a verified Telegram inline-button action (pause/resume/stop) to Standard and/or VIP executor. */
export function createExecutorActionForwarder(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetchFn: typeof fetch = fetch,
): (action: TgControlAction) => Promise<TgControlResult> {
  return async (action) => {
    const token = env.VALUESCAN_INTERNAL_TOKEN?.trim() ?? '';
    if (!token) return { ok: false, error: 'Remote bot controls require VALUESCAN_INTERNAL_TOKEN on the API server.' };
    const urls = [
      (env.VALUESCAN_ADMIN_EXECUTOR_URL?.trim() || DEFAULT_EXECUTOR_URL).replace(/\/+$/, ''),
      ...(env.VALUESCAN_ADMIN_VIP_URL?.trim() ? [env.VALUESCAN_ADMIN_VIP_URL.trim().replace(/\/+$/, '')] : []),
    ];
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Internal-Token': token,
    };
    const originSecret = env.VALUESCAN_ORIGIN_SECRET?.trim();
    if (originSecret) headers['X-Origin-Verify'] = originSecret;

    let lastError = 'Could not reach the bot executor.';
    for (const base of urls) {
      try {
        const res = await fetchFn(`${base}/api/copy/v1/internal/tg-action`, {
          method: 'POST',
          headers,
          body: JSON.stringify(action),
          signal: AbortSignal.timeout(8_000),
        });
        const body = (await res.json().catch(() => null)) as { ok?: boolean; status?: string; label?: string; isBot?: boolean; error?: string } | null;
        if (res.ok && body?.ok) {
          return { ok: true, status: body.status, label: body.label, isBot: body.isBot };
        }
        if (res.status === 404) {
          lastError = body?.error || 'Bot or copy not found.';
          continue; // Might live on the other executor (Standard vs VIP).
        }
        return { ok: false, error: body?.error || `Executor returned HTTP ${res.status}.` };
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
    return { ok: false, error: lastError };
  };
}

let sharedService: TgAlertService | null = null;
let sharedStatus: StatusStore | null = null;

export function tgAlertService(): TgAlertService {
  if (!sharedService) {
    sharedService = new TgAlertService(new TgAlertStore(), {
      statusNotices: () => {
        try {
          return (sharedStatus ??= new StatusStore()).notices;
        } catch {
          return null;
        }
      },
      executeAction: createExecutorActionForwarder(),
      log: console as unknown as { info(o: object, m: string): void; warn(o: object, m: string): void },
    });
  }
  return sharedService;
}

export interface TgAlertRouteOptions {
  service?: TgAlertService;
  sessions?: FeedbackSessions;
  limiter?: KeyedLimiter;
  internalToken?: string;
  now?: () => number;
  /** Run SoDEX/status background watchers here (default: main API). */
  keep?: boolean;
}

export async function tgAlertRoutes(app: FastifyInstance, opts: TgAlertRouteOptions = {}): Promise<void> {
  const limiter = opts.limiter ?? new KeyedLimiter(20_000);
  const now = opts.now ?? Date.now;
  let svc: TgAlertService | null = opts.service ?? null;
  const service = (): TgAlertService => (svc ??= tgAlertService());
  let sess: FeedbackSessions | null = opts.sessions ?? null;
  const sessions = (): FeedbackSessions => (sess ??= FeedbackSessions.beside(feedbackDbPath()));

  if (opts.keep ?? channelFrom(process.env) === 'main') {
    try {
      service().start({ pollDedicatedBot: true });
    } catch (e) {
      app.log.warn({ err: e instanceof Error ? e.message : String(e) }, 'tg-alerts: background watchers could not start');
    }
  }

  const limited = (req: FastifyRequest, cls: 'tr' | 'tw' | 'tt', limit: Limit): number | null =>
    limiter.take(`${cls}|${clientKey(req.ip)}`, limit, now());
  const slow = (reply: FastifyReply, wait: number) => {
    reply.header('Retry-After', String(wait));
    return reply.code(429).send({ ok: false, error: `too many requests - wait ${wait}s` });
  };
  const walletOf = (req: FastifyRequest, reply: FastifyReply): string | null => {
    const token = sessionBearer(req.headers.authorization);
    const wallet = token ? sessions().read(token, now()) : null;
    if (!wallet) {
      void reply.code(401).send({ ok: false, code: 'wallet', error: 'sign in with your wallet first' });
      return null;
    }
    return wallet;
  };

  app.get('/api/vs/alerts/telegram/me', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const wait = limited(req, 'tr', TG_ALERT_LIMITS.read);
    if (wait !== null) return slow(reply, wait);
    const wallet = walletOf(req, reply);
    if (!wallet) return reply;
    return service().me(wallet);
  });

  app.post('/api/vs/alerts/telegram/link', { bodyLimit: 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const wait = limited(req, 'tw', TG_ALERT_LIMITS.write);
    if (wait !== null) return slow(reply, wait);
    const wallet = walletOf(req, reply);
    if (!wallet) return reply;
    return service().createLink(wallet);
  });

  app.post('/api/vs/alerts/telegram/prefs', { bodyLimit: 8 * 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const wait = limited(req, 'tw', TG_ALERT_LIMITS.write);
    if (wait !== null) return slow(reply, wait);
    const wallet = walletOf(req, reply);
    if (!wallet) return reply;
    const body = (req.body ?? {}) as { prefs?: unknown };
    const updated = service().updatePrefs(wallet, body.prefs ?? body);
    if (!updated) return reply.code(404).send({ ok: false, error: 'connect Telegram first before saving alert preferences' });
    return { ok: true, prefs: updated };
  });

  app.post('/api/vs/alerts/telegram/test', { bodyLimit: 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const wait = limited(req, 'tt', TG_ALERT_LIMITS.test);
    if (wait !== null) return slow(reply, wait);
    const wallet = walletOf(req, reply);
    if (!wallet) return reply;
    const r = await service().sendTest(wallet);
    if (!r.ok) return reply.code(400).send({ ok: false, error: r.error ?? 'test message failed' });
    return { ok: true, sent: true };
  });

  app.post('/api/vs/alerts/telegram/unlink', { bodyLimit: 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const wait = limited(req, 'tw', TG_ALERT_LIMITS.write);
    if (wait !== null) return slow(reply, wait);
    const wallet = walletOf(req, reply);
    if (!wallet) return reply;
    service().unlink(wallet);
    return { ok: true, linked: false };
  });

  app.get('/api/vs/announcements', async (req, reply) => {
    reply.header('Cache-Control', 'public, max-age=30');
    const wait = limited(req, 'tr', TG_ALERT_LIMITS.read);
    if (wait !== null) return slow(reply, wait);
    const q = (req.query ?? {}) as { source?: unknown; limit?: unknown };
    const source = q.source === 'valuedesk' || q.source === 'sodex' || q.source === 'sodex-maint'
      ? (q.source as AnnouncementSource)
      : undefined;
    const limit = Math.max(1, Math.min(50, Number(q.limit) || 30));
    return { ok: true, announcements: service().store.listAnnouncements(limit, source) };
  });

  // Internal hook from the hosted executor(s): pushes real-time bot/hedge/copy/algo notices for Telegram delivery.
  app.post('/api/vs/internal/tg-notice', { bodyLimit: 16 * 1024 }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const want = opts.internalToken ?? process.env.VALUESCAN_INTERNAL_TOKEN?.trim() ?? '';
    if (!tokenOk(want, req.headers['x-internal-token'])) {
      return reply.code(404).send({ ok: false, error: 'not found' });
    }
    const body = req.body as Partial<AlertNoticeInput> | null;
    if (
      !body || typeof body.id !== 'string' || typeof body.owner !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(body.owner)
      || (body.source !== 'algo' && body.source !== 'copy' && body.source !== 'account')
      || typeof body.kind !== 'string'
      || (body.grade !== 'info' && body.grade !== 'warn' && body.grade !== 'error')
      || typeof body.title !== 'string'
    ) {
      return reply.code(400).send({ ok: false, error: 'invalid notice payload' });
    }
    const delivered = await service().dispatchNotice({
      id: body.id.slice(0, 200),
      owner: body.owner.toLowerCase(),
      source: body.source,
      ref: typeof body.ref === 'string' ? body.ref.slice(0, 120) : '',
      kind: body.kind.slice(0, 40),
      grade: body.grade,
      title: body.title.slice(0, 200),
      body: typeof body.body === 'string' ? body.body.slice(0, 1000) : '',
      at: typeof body.at === 'number' && Number.isFinite(body.at) ? body.at : now(),
      paper: body.paper === true,
      isBot: typeof body.isBot === 'boolean' ? body.isBot : undefined,
      amountUsd: typeof body.amountUsd === 'number' && Number.isFinite(body.amountUsd) ? body.amountUsd : undefined,
    });
    return { ok: true, delivered };
  });
}
