/**
 * User Telegram alerts: shared preferences, defaults, validation, and filtering rules.
 * Pure TypeScript so both apps/server and apps/web (via @sign/ops/tgAlertsModel) use one contract.
 */

export type AlertMinGrade = 'info' | 'warn' | 'error';
export type AnnouncementSource = 'valuedesk' | 'sodex' | 'sodex-maint';

export interface QuietHoursPrefs {
  enabled: boolean;
  /** 0..23 UTC */
  startHourUtc: number;
  /** 0..23 UTC */
  endHourUtc: number;
  /** Still deliver critical errors, liquidations, and live maintenance during quiet hours. */
  allowCritical: boolean;
}

export interface TgAlertPrefs {
  enabled: boolean;
  bots: {
    failed: boolean;
    stopped: boolean;
    paused: boolean;
    ended: boolean;
    closedOutside: boolean;
    keyExpiry: boolean;
    vip: boolean;
  };
  trading: {
    copyCritical: boolean;
    copyStatus: boolean;
    algo: boolean;
  };
  account: {
    deposit: boolean;
    withdraw: boolean;
    /** Minimum USD amount for deposit/withdrawal alerts (0 = any amount). */
    minUsd: number;
  };
  announcements: {
    valuedesk: boolean;
    sodex: boolean;
    sodexMaint: boolean;
  };
  custom: {
    minGrade: AlertMinGrade;
    includePaper: boolean;
    /** Uppercase base coins (e.g. ['BTC', 'ETH']); empty means all markets. */
    markets: string[];
    quietHours: QuietHoursPrefs;
  };
}

export const DEFAULT_TG_PREFS: TgAlertPrefs = {
  enabled: true,
  bots: {
    failed: true,
    stopped: true,
    paused: true,
    ended: true,
    closedOutside: true,
    keyExpiry: true,
    vip: true,
  },
  trading: {
    copyCritical: true,
    copyStatus: true,
    algo: true,
  },
  account: {
    deposit: true,
    withdraw: true,
    minUsd: 0,
  },
  announcements: {
    valuedesk: true,
    sodex: true,
    sodexMaint: true,
  },
  custom: {
    minGrade: 'info',
    includePaper: false,
    markets: [],
    quietHours: {
      enabled: false,
      startHourUtc: 22,
      endHourUtc: 7,
      allowCritical: true,
    },
  },
};

export interface AlertNoticeInput {
  id: string;
  owner: string;
  source: 'algo' | 'copy' | 'account';
  ref: string;
  kind: string;
  grade: 'info' | 'warn' | 'error';
  title: string;
  body: string;
  at: number;
  paper: boolean;
  /** True when the algo is a bot (market maker, grid, hedge); inferred from title/kind when absent. */
  isBot?: boolean;
  /** USD value for deposit/withdrawal notices (optional). */
  amountUsd?: number;
}

export interface AnnouncementItem {
  id: number;
  source: AnnouncementSource;
  extId: string;
  title: string;
  body: string;
  link: string | null;
  createdAt: number;
}

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const hour = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? Math.floor(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 23 ? n : fallback;
};
const nonNegUsd = (v: unknown, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? Math.floor(n) : fallback;
};
const MARKET_RE = /^[A-Z0-9]{1,16}$/;

/** Normalizes a user-supplied market filter list into up to 20 unique uppercase coins. */
export function parseMarkets(raw: unknown): string[] {
  const items = Array.isArray(raw)
    ? raw.map((x) => String(x ?? ''))
    : typeof raw === 'string'
      ? raw.split(/[,\s]+/)
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const clean = item.trim().toUpperCase().replace(/-USD$/i, '').replace(/_VUSDC$/i, '').replace(/^V(?=[A-Z]{2,})/, '');
    if (!clean || !MARKET_RE.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 20) break;
  }
  return out;
}

/** Merges arbitrary untrusted JSON with DEFAULT_TG_PREFS, clamping every field safely. */
export function parseTgPrefs(raw: unknown): TgAlertPrefs {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const bots = r.bots && typeof r.bots === 'object' ? (r.bots as Record<string, unknown>) : {};
  const trading = r.trading && typeof r.trading === 'object' ? (r.trading as Record<string, unknown>) : {};
  const account = r.account && typeof r.account === 'object' ? (r.account as Record<string, unknown>) : {};
  const ann = r.announcements && typeof r.announcements === 'object' ? (r.announcements as Record<string, unknown>) : {};
  const custom = r.custom && typeof r.custom === 'object' ? (r.custom as Record<string, unknown>) : {};
  const qh = custom.quietHours && typeof custom.quietHours === 'object' ? (custom.quietHours as Record<string, unknown>) : {};
  const minGrade: AlertMinGrade = custom.minGrade === 'warn' || custom.minGrade === 'error' ? custom.minGrade : 'info';
  return {
    enabled: bool(r.enabled, DEFAULT_TG_PREFS.enabled),
    bots: {
      failed: bool(bots.failed, DEFAULT_TG_PREFS.bots.failed),
      stopped: bool(bots.stopped, DEFAULT_TG_PREFS.bots.stopped),
      paused: bool(bots.paused, DEFAULT_TG_PREFS.bots.paused),
      ended: bool(bots.ended, DEFAULT_TG_PREFS.bots.ended),
      closedOutside: bool(bots.closedOutside, DEFAULT_TG_PREFS.bots.closedOutside),
      keyExpiry: bool(bots.keyExpiry, DEFAULT_TG_PREFS.bots.keyExpiry),
      vip: bool(bots.vip, DEFAULT_TG_PREFS.bots.vip),
    },
    trading: {
      copyCritical: bool(trading.copyCritical, DEFAULT_TG_PREFS.trading.copyCritical),
      copyStatus: bool(trading.copyStatus, DEFAULT_TG_PREFS.trading.copyStatus),
      algo: bool(trading.algo, DEFAULT_TG_PREFS.trading.algo),
    },
    account: {
      deposit: bool(account.deposit, DEFAULT_TG_PREFS.account.deposit),
      withdraw: bool(account.withdraw, DEFAULT_TG_PREFS.account.withdraw),
      minUsd: nonNegUsd(account.minUsd, DEFAULT_TG_PREFS.account.minUsd),
    },
    announcements: {
      valuedesk: bool(ann.valuedesk, DEFAULT_TG_PREFS.announcements.valuedesk),
      sodex: bool(ann.sodex, DEFAULT_TG_PREFS.announcements.sodex),
      sodexMaint: bool(ann.sodexMaint, DEFAULT_TG_PREFS.announcements.sodexMaint),
    },
    custom: {
      minGrade,
      includePaper: bool(custom.includePaper, DEFAULT_TG_PREFS.custom.includePaper),
      markets: parseMarkets(custom.markets),
      quietHours: {
        enabled: bool(qh.enabled, DEFAULT_TG_PREFS.custom.quietHours.enabled),
        startHourUtc: hour(qh.startHourUtc, DEFAULT_TG_PREFS.custom.quietHours.startHourUtc),
        endHourUtc: hour(qh.endHourUtc, DEFAULT_TG_PREFS.custom.quietHours.endHourUtc),
        allowCritical: bool(qh.allowCritical, DEFAULT_TG_PREFS.custom.quietHours.allowCritical),
      },
    },
  };
}

/** Whether `utcHour` (0..23) falls inside a configured quiet-hours window (supports overnight wrap like 22 -> 7). */
export function inQuietHours(q: QuietHoursPrefs, utcHour: number): boolean {
  if (!q.enabled) return false;
  const h = ((Math.floor(utcHour) % 24) + 24) % 24;
  if (q.startHourUtc === q.endHourUtc) return false;
  if (q.startHourUtc < q.endHourUtc) return h >= q.startHourUtc && h < q.endHourUtc;
  return h >= q.startHourUtc || h < q.endHourUtc;
}

const GRADE_RANK: Record<AlertMinGrade, number> = { info: 0, warn: 1, error: 2 };

/** Whether text mentions any of the configured base coins (empty filter always passes). */
export function matchesMarkets(markets: readonly string[], text: string): boolean {
  if (!markets.length) return true;
  const up = text.toUpperCase();
  return markets.some((coin) => new RegExp(`(?:^|[^A-Z0-9])V?${coin}(?:-USD|_VUSDC|[^A-Z0-9]|$)`).test(up));
}

/** Infers whether an algo-sourced notice came from a bot (vs a one-shot algo order like TWAP/VWAP). */
export function isBotNotice(n: AlertNoticeInput): boolean {
  if (typeof n.isBot === 'boolean') return n.isBot;
  if (n.source !== 'algo') return false;
  if (n.kind === 'key-expiry' || n.kind === 'vip-back') return true;
  return /\b(market maker|maker|grid|hedge|bot)\b/i.test(`${n.title} ${n.body}`);
}

/** Pure delivery decision for a ValueDesk notice (bot, hedge, copy, algo, deposit, or withdrawal). */
export function shouldDeliverNotice(prefs: TgAlertPrefs, n: AlertNoticeInput, nowMs = Date.now()): boolean {
  if (!prefs.enabled) return false;
  if (n.paper && !prefs.custom.includePaper) return false;

  const isTransfer = n.source === 'account' || n.kind === 'deposit' || n.kind === 'withdraw';
  if (!isTransfer && GRADE_RANK[n.grade] < GRADE_RANK[prefs.custom.minGrade]) return false;

  const critical = n.grade === 'error' || n.kind === 'key-expiry' || n.kind === 'halted' || n.kind === 'closed' || n.kind === 'withdraw';
  const utcHour = new Date(nowMs).getUTCHours();
  if (inQuietHours(prefs.custom.quietHours, utcHour) && !(prefs.custom.quietHours.allowCritical && critical)) {
    return false;
  }

  if (isTransfer) {
    if (n.kind === 'deposit' && !prefs.account.deposit) return false;
    if (n.kind === 'withdraw' && !prefs.account.withdraw) return false;
    if (prefs.account.minUsd > 0 && typeof n.amountUsd === 'number' && n.amountUsd < prefs.account.minUsd) return false;
    return true;
  }

  // Account-level notices (key expiry, VIP) ignore market filters.
  const accountWide = n.kind === 'key-expiry' || n.kind === 'vip-back';
  if (!accountWide && !matchesMarkets(prefs.custom.markets, `${n.title} ${n.body} ${n.ref}`)) {
    return false;
  }

  if (n.source === 'copy') {
    if (n.kind === 'halted' || n.kind === 'closed' || n.grade === 'error') return prefs.trading.copyCritical;
    return prefs.trading.copyStatus;
  }

  if (isBotNotice(n)) {
    switch (n.kind) {
      case 'key-expiry': return prefs.bots.keyExpiry;
      case 'vip-back': return prefs.bots.vip;
      case 'failed': return prefs.bots.failed;
      case 'stopped': return prefs.bots.stopped;
      case 'held':
      case 'paused': return prefs.bots.paused;
      case 'closed': return prefs.bots.closedOutside;
      case 'ended':
      case 'done': return prefs.bots.ended;
      default: return prefs.bots.failed || prefs.bots.stopped;
    }
  }

  return prefs.trading.algo;
}

/** Pure delivery decision for a ValueDesk, SoDEX, or SoDEX maintenance announcement. */
export function shouldDeliverAnnouncement(prefs: TgAlertPrefs, ann: Pick<AnnouncementItem, 'source' | 'title' | 'body'>, nowMs = Date.now()): boolean {
  if (!prefs.enabled) return false;
  if (ann.source === 'valuedesk' && !prefs.announcements.valuedesk) return false;
  if (ann.source === 'sodex' && !prefs.announcements.sodex) return false;
  if (ann.source === 'sodex-maint' && !prefs.announcements.sodexMaint) return false;

  const critical = ann.source === 'sodex-maint';
  const utcHour = new Date(nowMs).getUTCHours();
  if (inQuietHours(prefs.custom.quietHours, utcHour) && !(prefs.custom.quietHours.allowCritical && critical)) {
    return false;
  }
  return true;
}

/** Presets for one-click customization in the UI. */
export const TG_PRESETS: Record<'default' | 'critical' | 'all', { label: string; hint: string; apply: (cur: TgAlertPrefs) => TgAlertPrefs }> = {
  default: {
    label: 'Recommended',
    hint: 'Bots, copy, transfers, and exchange notices; practice off',
    apply: () => parseTgPrefs(DEFAULT_TG_PREFS),
  },
  critical: {
    label: 'Critical only',
    hint: 'Failures, liquidations, key expiry, withdrawals, and maintenance',
    apply: (cur) => ({
      ...parseTgPrefs(cur),
      enabled: true,
      bots: { failed: true, stopped: true, paused: false, ended: false, closedOutside: true, keyExpiry: true, vip: false },
      trading: { copyCritical: true, copyStatus: false, algo: false },
      account: { ...cur.account, deposit: false, withdraw: true },
      announcements: { valuedesk: false, sodex: false, sodexMaint: true },
      custom: { ...cur.custom, minGrade: 'warn', includePaper: false },
    }),
  },
  all: {
    label: 'Everything',
    hint: 'Every bot, copy, transfer, ValueDesk, and SoDEX notice',
    apply: (cur) => ({
      ...parseTgPrefs(cur),
      enabled: true,
      bots: { failed: true, stopped: true, paused: true, ended: true, closedOutside: true, keyExpiry: true, vip: true },
      trading: { copyCritical: true, copyStatus: true, algo: true },
      account: { deposit: true, withdraw: true, minUsd: 0 },
      announcements: { valuedesk: true, sodex: true, sodexMaint: true },
      custom: { ...cur.custom, minGrade: 'info', markets: [] },
    }),
  },
};

export interface TgAlertMeResponse {
  ok: true;
  configured: boolean;
  botUsername: string | null;
  linked: boolean;
  subscriber: {
    username: string | null;
    firstName: string | null;
    linkedAt: number;
    prefs: TgAlertPrefs;
  } | null;
}

export interface TgAlertLinkResponse {
  ok: true;
  configured: boolean;
  botUsername: string | null;
  code: string;
  deepLink: string | null;
  command: string;
  expiresAt: number;
}
