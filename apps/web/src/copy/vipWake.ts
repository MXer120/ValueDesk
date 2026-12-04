/**
 * The VIP box on demand (owner 2026-12-04: "make the vip box only start when someone is using it").
 *
 * The VIP executor's machine powers off after 30 minutes with nothing running on it (deploy/aws/vip-box/vip-idle.sh).
 * A request to the VIP servers that finds it down (no connection, or the site's 502 for an upstream that does not
 * answer) asks the API to start it (GET /api/vs/vip/wake, apps/server ops/vipBox.ts), waits until the VIP executor
 * answers - about a minute from cold - and the request is sent once more (copy/executor.ts ExecutorClient.call).
 * A move to VIP wakes it first (live.ts startVipMove). Every caller in the tab shares one wait.
 */
/** The toast module draws (coin icons, styles): loaded only when there is something to say (as algo/limitNotices.ts). */
const say = (severity: 'info' | 'ok', text: string) => void import('../toast').then((t) => t.notify(severity, text)).catch(() => {});

export type VipWakeState = 'ready' | 'starting' | 'stopping' | 'stopped' | 'off' | 'unknown';

/** How long a wait for the box may take before the request fails as before: a cold start measured ~60-70 s. */
export const VIP_WAKE_DEADLINE_MS = 180_000;
export const VIP_WAKE_POLL_MS = 3_000;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

let waiting: Promise<boolean> | null = null;

/** Tests: a fresh tab. */
export function _resetVipWakeForTests(): void {
  waiting = null;
}

async function ask(fetchFn: Fetch): Promise<VipWakeState> {
  try {
    const res = await fetchFn('/api/vs/vip/wake', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15_000) });
    const j = (await res.json()) as { state?: VipWakeState };
    return j.state ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Make sure the VIP servers run; true once they answer ('ready'), or when they are not started on demand ('off':
 * nothing to wait for, the request's own failure stands). False after VIP_WAKE_DEADLINE_MS.
 */
export function wakeVip(o: { fetchFn?: Fetch; sleep?: (ms: number) => Promise<void>; now?: () => number; quiet?: boolean } = {}): Promise<boolean> {
  const fetchFn = o.fetchFn ?? ((u, i) => fetch(u, i));
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  waiting ??= (async () => {
    const start = now();
    let told = false;
    let unknown = 0;
    try {
      for (;;) {
        const s = await ask(fetchFn);
        // The API cannot tell (EC2 or the API itself does not answer): a few more looks, then the request fails as before.
        if (s === 'unknown' && ++unknown >= 5) return false;
        if (s === 'ready' || s === 'off') {
          if (told) say('ok', 'The VIP servers are up.');
          return true;
        }
        if (!told && !o.quiet && (s === 'starting' || s === 'stopping')) {
          told = true;
          say('info', 'Starting the VIP servers. This takes about a minute.');
        }
        if (now() - start >= VIP_WAKE_DEADLINE_MS) return false;
        await sleep(VIP_WAKE_POLL_MS);
      }
    } finally {
      waiting = null;
    }
  })();
  return waiting;
}
