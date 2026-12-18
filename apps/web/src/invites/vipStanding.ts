/**
 * A wallet's VIP standing (server routes/builder.ts /api/vs/bots/vip): $1M of its own 14-day volume, a VIP program, or
 * a VIP invite's days. One read per wallet shared by every screen that shows a fee, again every minute while the page
 * is shown. Owner 2026-12-07: "referred users always see standard not vip" - the fee schedule and the copy setup
 * worked the fee out from volume alone, so a VIP invite's wallet read as the first step there.
 */
import { useEffect, useSyncExternalStore } from 'react';

export interface Eligibility { eligible: boolean; volumeUsd: number; minUsd: number; days: number; promo?: { until: number | null; label: string } | null; byVolume?: boolean }

const EVERY_MS = 60_000;

let missing = false;
const held = new Map<string, Eligibility>();
const readAt = new Map<string, number>();
const inFlight = new Set<string>();
const pendingRefresh = new Set<string>();
const users = new Map<string, number>();
const listeners = new Set<() => void>();
let rev = 0;
const bump = () => { rev++; for (const l of listeners) l(); };

/** Set when the server has no VIP read yet (an API older than this page answers 404): said, not shown as dashes. */
export const vipReadMissing = (): boolean => missing;

function read(address: string, force = false): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (inFlight.has(address)) { if (force) pendingRefresh.add(address); return; }
  if (!force && Date.now() - (readAt.get(address) ?? 0) < EVERY_MS - 1_000) return;
  inFlight.add(address);
  readAt.set(address, Date.now());
  fetch(`/api/vs/bots/vip?address=${address}`, { cache: 'no-store', headers: { Accept: 'application/json' } })
    .then((r) => {
      const was = missing;
      missing = r.status === 404;
      if (was !== missing) bump();
      return r.ok ? r.json() : null;
    })
    .then((b: (Eligibility & { ok?: boolean }) | null) => {
      if (b?.ok) { held.set(address, b); bump(); }
    })
    .catch(() => undefined)
    .finally(() => {
      inFlight.delete(address);
      if (pendingRefresh.delete(address)) read(address, true);
    });
}

/** Force a fresh VIP standing read (e.g. right after joining with an invite code). */
export function refreshVipStanding(address: string): void {
  const a = address.toLowerCase();
  readAt.delete(a);
  read(a, true);
}

let timer: number | null = null;
function ensureTimer(): void {
  if (timer !== null || typeof window === 'undefined') return;
  timer = window.setInterval(() => { for (const a of users.keys()) read(a); }, EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') for (const a of users.keys()) read(a);
  });
}

/** The standing as last read (null: not read yet, or no wallet). */
export function vipStandingOf(address: string | null): Eligibility | null {
  return address ? held.get(address.toLowerCase()) ?? null : null;
}

/** The wallet's VIP standing, null while unknown or unreadable. Never another wallet's while the new one's read is out. */
export function useVipStanding(address: string | null): Eligibility | null {
  const a = address ? address.toLowerCase() : null;
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => rev, () => rev);
  useEffect(() => {
    if (!a) return;
    users.set(a, (users.get(a) ?? 0) + 1);
    ensureTimer();
    read(a);
    return () => {
      const n = (users.get(a) ?? 1) - 1;
      if (n > 0) users.set(a, n); else users.delete(a);
    };
  }, [a]);
  return a ? held.get(a) ?? null : null;
}

/** Is the wallet VIP now (false while unknown)? */
export const isVipStanding = (e: Eligibility | null): boolean => e?.eligible === true;
