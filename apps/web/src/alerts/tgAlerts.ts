/**
 * Client for User Telegram Alerts & Announcements (apps/server routes/tgAlerts.ts).
 * Uses the wallet's existing FeedbackSessions Bearer token (feedback/session.ts) - one free signature, 30 days.
 */
import type {
  AnnouncementItem,
  AnnouncementSource,
  TgAlertLinkResponse,
  TgAlertMeResponse,
  TgAlertPrefs,
} from '@sign/ops/tgAlertsModel.js';
import { heldSession } from '../feedback/session';

export type {
  AnnouncementItem,
  AnnouncementSource,
  TgAlertLinkResponse,
  TgAlertMeResponse,
  TgAlertPrefs,
};

function authHeaders(address: string): Record<string, string> | null {
  const s = heldSession(address);
  return s ? { Authorization: `Bearer ${s.token}` } : null;
}

async function reqJson<T>(url: string, init: RequestInit): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  try {
    const res = await fetch(url, init);
    const body = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
    if (!res.ok || !body || body.ok === false) {
      return { ok: false, status: res.status, error: body?.error || `Request failed (${res.status})` };
    }
    return { ok: true, data: body };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : 'Network error' };
  }
}

export async function fetchTgAlertsMe(address: string) {
  const h = authHeaders(address);
  if (!h) return { ok: false as const, status: 401, error: 'Sign in with your wallet first.' };
  return reqJson<TgAlertMeResponse>('/api/vs/alerts/telegram/me', { method: 'GET', headers: h });
}

export async function createTgAlertLink(address: string) {
  const h = authHeaders(address);
  if (!h) return { ok: false as const, status: 401, error: 'Sign in with your wallet first.' };
  return reqJson<TgAlertLinkResponse>('/api/vs/alerts/telegram/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...h },
    body: '{}',
  });
}

export async function saveTgAlertPrefs(address: string, prefs: TgAlertPrefs) {
  const h = authHeaders(address);
  if (!h) return { ok: false as const, status: 401, error: 'Sign in with your wallet first.' };
  return reqJson<{ ok: true; prefs: TgAlertPrefs }>('/api/vs/alerts/telegram/prefs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...h },
    body: JSON.stringify({ prefs }),
  });
}

export async function sendTgTestAlert(address: string) {
  const h = authHeaders(address);
  if (!h) return { ok: false as const, status: 401, error: 'Sign in with your wallet first.' };
  return reqJson<{ ok: true; sent: boolean }>('/api/vs/alerts/telegram/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...h },
    body: '{}',
  });
}

export async function unlinkTgAlerts(address: string) {
  const h = authHeaders(address);
  if (!h) return { ok: false as const, status: 401, error: 'Sign in with your wallet first.' };
  return reqJson<{ ok: true; linked: boolean }>('/api/vs/alerts/telegram/unlink', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...h },
    body: '{}',
  });
}

export async function fetchAnnouncements(limit = 20, source?: AnnouncementSource): Promise<AnnouncementItem[]> {
  const qs = new URLSearchParams({ limit: String(limit), ...(source ? { source } : {}) });
  const r = await reqJson<{ ok: true; announcements: AnnouncementItem[] }>(`/api/vs/announcements?${qs.toString()}`, { method: 'GET' });
  return r.ok ? r.data.announcements : [];
}
