/**
 * From when the Referrals page's numbers are (owner 2026-11-29: "a small notice somewhere that says from when the data
 * was last updated"): the volume, fees and credits of the wallet and its referrals are counted up to then - the earlier
 * of the server's `asOf.counted` and `asOf.credited`. Null before the server says it, or while none of them was read.
 */
import type { InviteMe } from '@sign/invites/claim';

export function updatedAt(me: InviteMe | null, now = Date.now()): number | null {
  const a = me?.asOf;
  if (!a) return null;
  const ts = [a.counted, a.credited].filter((t): t is number => typeof t === 'number' && t > 0);
  return ts.length ? Math.min(now, ...ts) : null;
}

/** "just now", "3 min ago", "2 h ago", "4 d ago". */
export function agoText(t: number, now: number): string {
  const m = Math.floor(Math.max(0, now - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1_440) return `${Math.floor(m / 60)} h ago`;
  return `${Math.floor(m / 1_440)} d ago`;
}
