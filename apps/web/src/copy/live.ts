/**
 * Live copy trading, as the UI sees it: one store over the three modes.
 *
 *   browser  the copier in this tab (browserCopier.ts)
 *   hosted   ValueDesk's executor in Tokyo (executor.ts, /api/copy/v1)
 *   self     the follower's own executor (executor.ts, a loopback URL)
 *
 * Setup is the same four steps in every mode, each one the follower's own
 * signature: accept the copy terms (once, every mode), approve the copy fee
 * ceiling on SoDEX (once per account), connect (self-hosted: pair with the
 * code the copier printed; hosted: sign in), and approve the copy key - a key
 * registered on the follower's own SoDEX account for that mode only.
 */
import { parsePrivateKey, sealForImport } from './keyImport';
import { useEffect, useSyncExternalStore } from 'react';
import {
  canonicalSettings,
  type ActivityEntry,
  type CopySettings,
  type CopyView,
  type ExecutorInfo,
  type MeResponse,
  type VipMoveView,
} from '@copy-engine';
import { tradingConfig } from '../trading/config';
import { sodexAccountId } from '../trading/session';
import type { Eip1193Provider } from '../wallet';
import { logger } from '../log';
import { pollEvery } from '../exchange/visibility';
import { BROWSER_KEY_NAME, browserCopier, type BrowserKey, type CopierRole, type PendingConfirm } from './browserCopier';
import { DEFAULT_SELF_URL, ExecutorClient, ExecutorError, HOSTED_BASE, VIP_BASE, hostedExecutor, keepSessionAt, keepVipSession, selfBase, selfUrlProblem, setVipMoved, signCopy, standardExecutor, vipMoved } from './executor';
import { wakeVip } from './vipWake';
import { MAX_BROWSER_KEY_DAYS, approveCopyFee, copyFeeApproval, copyKeyRegistered, registerCopyKey, revokeCopyKey } from './sodexSetup';
import { acceptCopyTerms, activeCopyTerms, adoptRecordedTerms, followExecutorTerms, localTerms, recordPendingTerms, sendTermsTo, type LocalTerms } from './terms';
import { requireTermsOrThrow, signedTerms as signedSiteTerms } from '../legal/acceptance';
import { track } from '../analytics/usage';

const log = logger('copy');

export type CopyModeId = 'browser' | 'hosted' | 'self';

export interface ExecutorSide {
  info: ExecutorInfo | null;
  /** Why info could not be read. */
  infoError: string | null;
  me: MeResponse | null;
  signedIn: boolean;
  /**
   * Hosted, signed out: whether the executor has this wallet's acceptance of the terms in force (public yes/no,
   * 'terms-day-key'). false: a new wallet - the setup asks for the terms first, and that signature also approves the
   * day key, so signing in takes no popup. null: not known (older executor, not read yet).
   */
  termsOnRecord?: boolean | null;
}

export interface LiveCopy {
  owner: string | null;
  /** The wallet can sign here. False for an address restored read-only (no provider): every step is a signature. */
  canSign: boolean;
  terms: LocalTerms | null;
  viewerCountry: string | null;
  fee: { checked: boolean; perps: number | null; covers: boolean; builderId: number | null };
  browser: { role: CopierRole; key: BrowserKey | null; views: CopyView[]; confirms: PendingConfirm[]; persistent: boolean; keyRegistered: boolean | null };
  hosted: ExecutorSide;
  self: ExecutorSide & { url: string };
  /** What is being waited for (a wallet prompt, a read). */
  busy: string | null;
}

export interface CopyRow {
  mode: CopyModeId;
  view: CopyView;
}

const SELF_URL_KEY = 'vd.copy.selfUrl';
const readSelfUrl = (): string => {
  try {
    return localStorage.getItem(SELF_URL_KEY) || DEFAULT_SELF_URL;
  } catch {
    return DEFAULT_SELF_URL;
  }
};

const emptySide = (): ExecutorSide => ({ info: null, infoError: null, me: null, signedIn: false });

let state: LiveCopy = {
  owner: null,
  canSign: false,
  terms: null,
  viewerCountry: null,
  fee: { checked: false, perps: null, covers: false, builderId: null },
  browser: { role: 'off', key: null, views: [], confirms: [], persistent: true, keyRegistered: null },
  hosted: emptySide(),
  self: { ...emptySide(), url: readSelfUrl() },
  busy: null,
};
let provider: Eip1193Provider | null = null;
let selfClient: ExecutorClient | null = null;
const listeners = new Set<() => void>();
/** Stops the executor-view refresh (exchange/visibility.ts pollEvery: paused while the tab is hidden). */
let poll: (() => void) | null = null;

const set = (patch: Partial<LiveCopy>) => {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
};

function syncBrowser(): void {
  set({
    browser: {
      ...state.browser,
      role: browserCopier.role,
      key: browserCopier.key,
      views: browserCopier.views,
      confirms: browserCopier.confirms,
      persistent: browserCopier.persistent,
    },
  });
}
browserCopier.subscribe(syncBrowser);

function needWallet(): { owner: string; provider: Eip1193Provider } {
  if (!state.owner || !provider) throw new Error('Connect your wallet first.');
  return { owner: state.owner, provider };
}

async function busyWith<T>(what: string, fn: () => Promise<T>): Promise<T> {
  set({ busy: what });
  try {
    return await fn();
  } finally {
    set({ busy: null });
  }
}

/* ------------------------------------------------------------- wallet ----- */

/** Follow the connected wallet (App mounts this once, through useCopyLive). */
export async function setCopyWallet(owner: string | null, p: Eip1193Provider | null): Promise<void> {
  provider = p;
  const o = owner ? owner.toLowerCase() : null;
  const canSign = !!o && !!p;
  if (o === state.owner) {
    if (canSign !== state.canSign) set({ canSign });
    return;
  }
  set({
    owner: o,
    canSign,
    terms: localTerms(o),
    fee: { checked: false, perps: null, covers: false, builderId: null },
    hosted: { ...emptySide(), info: state.hosted.info, infoError: state.hosted.infoError },
    self: { ...emptySide(), url: state.self.url, info: state.self.info, infoError: state.self.infoError },
  });
  // VIP: a wallet whose bots moved talks to the VIP executor.
  pointHostedAt(o);
  // A move followed for the wallet before belongs to it only.
  if (vipFollow.owner !== o) setVip({ owner: o, job: null, error: null, following: false, stalled: false });
  await browserCopier.follow(o);
  syncBrowser();
  if (o) {
    void recordPendingTerms(o);
    void refreshFee();
    void refreshBrowserKey();
    void refreshHosted();
    if (selfClient) void refreshSelf();
  }
}

export async function refreshFee(): Promise<void> {
  if (!state.owner) return;
  try {
    const a = await copyFeeApproval(state.owner);
    set({ fee: { checked: true, perps: a.perps, covers: a.covers, builderId: a.builderId } });
  } catch (e) {
    log.warn('copy: builder approval read failed', { error: String(e) });
  }
}

async function refreshBrowserKey(): Promise<void> {
  const k = browserCopier.key;
  if (!k || !state.owner) {
    set({ browser: { ...state.browser, keyRegistered: null } });
    return;
  }
  const r = await copyKeyRegistered(state.owner, k.name, k.address).catch(() => null);
  set({ browser: { ...state.browser, keyRegistered: r ? r.ok : null } });
}

/* ---------------------------------------------------------------- VIP ----- */

/**
 * Point the hosted client at the wallet's executor (VIP when its bots moved there). A change of executor clears what
 * the page knew of the old one (its info, /me and sign-in): the next refresh reads the new one (audit A5).
 */
export function pointHostedAt(owner: string | null): void {
  const base = owner && vipMoved(owner) ? VIP_BASE : HOSTED_BASE;
  if (hostedExecutor.base === base) return;
  hostedExecutor.setBase(base);
  set({ hosted: emptySide() });
}

/**
 * The VIP move as this page follows it (audit A6): kept here, outside React, so leaving the Bots page or closing the
 * scene never stops the follow - a move that is done always switches this browser to the VIP executor.
 */
export interface VipFollow {
  owner: string | null;
  job: VipMoveView | null;
  /** Why starting or following failed (shown by the scene and the panel). */
  error: string | null;
  /** The follow loop is running. */
  following: boolean;
  /** No answer for too long, or the deadline passed: the page stopped following (the move may still finish). */
  stalled: boolean;
}
let vipFollow: VipFollow = { owner: null, job: null, error: null, following: false, stalled: false };
const vipListeners = new Set<() => void>();
function setVip(patch: Partial<VipFollow>): void {
  vipFollow = { ...vipFollow, ...patch };
  for (const fn of vipListeners) fn();
}
export const getVipFollow = (): VipFollow => vipFollow;
export function subscribeVipFollow(fn: () => void): () => void {
  vipListeners.add(fn);
  return () => vipListeners.delete(fn);
}
export const useVipFollow = (): VipFollow => useSyncExternalStore(subscribeVipFollow, getVipFollow, getVipFollow);
/** Clear an ended or stalled move from the page (the scene's Close). A move still being followed keeps going. */
export function dismissVipMove(): void {
  if (vipFollow.following) return;
  setVip({ job: null, error: null, stalled: false });
}

/** How often, how long and how many empty reads in a row the follow takes before it stops and says so. */
export const VIP_POLL_MS = 250;
export const VIP_DEADLINE_MS = 3 * 60_000;
export const VIP_MAX_NULLS = 20;

/** Move this wallet's bots to the VIP executor: one signature; the standard executor runs it (apps/executor vip.ts). */
export async function startVipMove(): Promise<VipMoveView> {
  const { owner, provider: p } = needWallet();
  const info = state.hosted.info;
  if (!info?.vip?.canMove) throw new Error('The VIP servers are not set up yet.');
  if (vipFollow.following && vipFollow.owner === owner) throw new Error('A move is already running.');
  setVip({ owner, job: null, error: null, stalled: false });
  try {
    // The VIP servers start on demand (copy/vipWake.ts): up and answering before anything is signed or paused.
    if (!(await wakeVip())) throw new Error('The VIP servers did not start. Your bots stay here; try again in a few minutes.');
    // Followed with a read token from the standard executor: one now, if this tab has none.
    await hostedExecutor.session(p, owner, info.executorId);
    const { job } = await hostedExecutor.vipMove(await signCopy(p, owner, info.executorId, 'vip-move', { to: 'vip' }));
    setVip({ job });
    if (job.state === 'done') finishVipMove(job);
    else if (job.state === 'running') void followVipMove(owner);
    else setVip({ error: job.error ?? 'The move stopped.' });
    return job;
  } catch (e) {
    setVip({ error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

/** The move as it stands (the standard executor's answer, whatever the hosted client points at now). */
export async function readVipMove(owner = state.owner): Promise<VipMoveView | null> {
  const t = owner ? standardExecutor.token(owner) : null;
  if (!t) return null;
  return (await standardExecutor.vipJob(t)).job;
}

/**
 * Follow a move to its end: every quarter second until it is done or failed; a done move switches the page to the
 * VIP executor. Stops (stalled) after VIP_DEADLINE_MS, or VIP_MAX_NULLS empty or failed reads in a row.
 */
export async function followVipMove(owner: string): Promise<void> {
  if (vipFollow.following && vipFollow.owner === owner) return;
  setVip({ owner, following: true, stalled: false });
  const until = Date.now() + VIP_DEADLINE_MS;
  let nulls = 0;
  try {
    for (;;) {
      if (state.owner !== owner) return;
      const j = await readVipMove(owner).catch(() => null);
      if (state.owner !== owner) return;
      if (j) {
        nulls = 0;
        setVip({ job: j });
        if (j.state === 'done') { finishVipMove(j); return; }
        if (j.state === 'failed') { setVip({ error: j.error ?? 'The move stopped.' }); return; }
      } else if (++nulls >= VIP_MAX_NULLS) {
        setVip({ stalled: true });
        return;
      }
      if (Date.now() > until) { setVip({ stalled: true }); return; }
      await new Promise((r) => setTimeout(r, VIP_POLL_MS));
    }
  } finally {
    if (vipFollow.owner === owner) setVip({ following: false });
  }
}

/**
 * On page load (and after each hosted refresh): a move this wallet started before, maybe in a tab that closed - a
 * running one is followed again, a done one switches the page to VIP (the standard executor keeps the job in memory).
 */
export async function resumeVipMove(): Promise<void> {
  const owner = state.owner;
  if (!owner || vipMoved(owner) || vipFollow.following) return;
  const j = await readVipMove(owner).catch(() => null);
  if (!j || state.owner !== owner || vipFollow.following) return;
  if (j.state === 'running') {
    setVip({ owner, job: j, error: null, stalled: false });
    void followVipMove(owner);
  } else if (j.state === 'done' && j.direction !== 'down' && state.hosted.me?.movedTo === 'vip') {
    // Only while the standard server still says the wallet's bots are on VIP: after a move back its last job is still
    // the old move up, and following that sent the page to VIP again, and back, until both servers rate-limited it
    // (live run 2026-11-09).
    setVip({ owner, job: j });
    finishVipMove(j);
  }
}

/** A move that finished: the page talks to the VIP executor from now on, with the token it issued. */
export function finishVipMove(job: VipMoveView): void {
  const owner = state.owner;
  if (!owner || job.state !== 'done') return;
  if (job.session) keepVipSession(owner, job.session);
  setVipMoved(owner, true);
  pointHostedAt(owner);
  void refreshHosted();
}

/* ------------------------------------------------------------- hosted ----- */

export async function refreshHosted(): Promise<void> {
  try {
    const info = await hostedExecutor.info();
    browserCopier.viewerCountry = info.viewerCountry;
    // The terms in force are the executor's version (never this build's when they differ): what the setup signs.
    const termsMoved = await followExecutorTerms(info);
    set({ hosted: { ...state.hosted, info, infoError: null }, viewerCountry: info.viewerCountry, ...(termsMoved ? { terms: localTerms(state.owner) } : {}) });
  } catch (e) {
    set({ hosted: { ...state.hosted, infoError: e instanceof Error ? e.message : String(e) } });
    return;
  }
  const token = state.owner ? hostedExecutor.token(state.owner) : null;
  // No token (it expired, the executor refused it, another executor): signed out, so the page offers Sign in again
  // instead of showing an empty list (audit A5).
  if (!token) {
    markSignedOut('hosted');
    await readTermsOnRecord();
    return;
  }
  await loadMe('hosted', token);
  // A VIP move started before (another tab, a closed page): followed to its end.
  if (hostedExecutor.base === HOSTED_BASE) void resumeVipMove();
}

/** The executor's sign-in for this wallet is gone: the page says so (Sign in) rather than showing nothing. */
/** Signed out of the hosted executor: read whether it has this wallet's terms (setup order; see termsOnRecord). */
async function readTermsOnRecord(): Promise<void> {
  const owner = state.owner;
  if (!owner || state.terms || !state.hosted.info?.features?.includes('terms-day-key')) return;
  if (state.hosted.termsOnRecord != null) return;
  const r = await hostedExecutor.termsStatus(owner).catch(() => null);
  if (r && state.owner === owner) set({ hosted: { ...state.hosted, termsOnRecord: r.accepted } });
}

export function markSignedOut(mode: 'hosted' | 'self'): void {
  const side = state[mode];
  if (!side.signedIn && !side.me) return;
  set({ [mode]: { ...side, me: null, signedIn: false } } as Partial<LiveCopy>);
}

async function loadMe(mode: 'hosted' | 'self', token: string): Promise<void> {
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  if (!client) return;
  // The answer counts only for the wallet and the executor it was asked for (a switch meanwhile drops it).
  const owner = state.owner;
  const base = client.base;
  const current = () => state.owner === owner && client.base === base && (mode === 'hosted' ? hostedExecutor : selfClient) === client;
  try {
    const me = await client.me(token);
    if (!current()) return;
    // The standard executor says this wallet moved to VIP (another browser moved it): go there.
    if (mode === 'hosted' && me.movedTo === 'vip' && state.owner && hostedExecutor.base !== VIP_BASE) {
      setVipMoved(state.owner, true);
      pointHostedAt(state.owner);
      void refreshHosted();
      return;
    }
    // The VIP executor says the bots moved back to standard (VIP ended): go back there, with the read token the move
    // brought from the standard side when it has one (else one signature there, as for any sign-in).
    if (mode === 'hosted' && me.movedTo === 'standard' && state.owner && hostedExecutor.base === VIP_BASE) {
      const owner2 = state.owner;
      try {
        const j = (await hostedExecutor.vipJob(token)).job;
        if (j?.direction === 'down' && j.session) keepSessionAt(HOSTED_BASE, owner2, hostedExecutor.executorIdNow(), j.session);
      } catch {
        /* no token: a sign-in there */
      }
      if (!current()) return;
      setVipMoved(owner2, false);
      pointHostedAt(owner2);
      void refreshHosted();
      return;
    }
    set({ [mode]: { ...state[mode], me, signedIn: true } } as Partial<LiveCopy>);
    // Accepted in another browser: ValueDesk's record of the current terms counts here too.
    if (mode === 'hosted' && !state.terms && state.owner === me.owner.toLowerCase()) {
      const t = adoptRecordedTerms(me.owner, me.terms);
      if (t) set({ terms: t });
    }
  } catch (e) {
    if (!current()) return;
    if (e instanceof ExecutorError && (e.status === 401 || e.status === 403)) set({ [mode]: { ...state[mode], me: null, signedIn: false } } as Partial<LiveCopy>);
    else log.warn(`copy: ${mode} executor read failed`, { error: String(e) });
  }
}

/** Sign in to an executor (one signature) and read this wallet's copies there. */
export async function signIn(mode: 'hosted' | 'self', pairing?: string): Promise<void> {
  const { owner, provider: p } = needWallet();
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const info = state[mode].info;
  if (!client || !info) throw new Error(mode === 'self' ? 'Connect your copier first.' : 'The ValueDesk executor is not reachable right now.');
  await busyWith('wallet', async () => {
    const token = await client.session(p, owner, info.executorId, pairing ?? null);
    await loadMe(mode, token);
  });
  if (mode === 'self') {
    const info2 = await client.info();
    set({ self: { ...state.self, info: info2 } });
    // The copier needs the same signed acceptance of the terms (one signature, made once).
    if (state.terms) await sendTermsTo(client, owner).catch((e) => log.warn('copy: terms not sent to the copier', { error: String(e) }));
  }
}

/* --------------------------------------------------------------- self ----- */

export async function connectSelf(url: string): Promise<ExecutorInfo> {
  const problem = selfUrlProblem(url);
  if (problem) throw new Error(problem);
  const client = new ExecutorClient(selfBase(url), 'self');
  const info = await client.info();
  if (info.kind !== 'self') throw new Error('That address answers as a hosted executor, not a self-hosted copier.');
  if (info.network !== tradingConfig().network) throw new Error(`Your copier trades on ${info.network}, this site on ${tradingConfig().network}. Set SODEX_NETWORK to match.`);
  if (info.owner && state.owner && info.owner !== state.owner) throw new Error('This copier is paired with another wallet.');
  selfClient = client;
  try {
    localStorage.setItem(SELF_URL_KEY, url.trim());
  } catch {
    /* private mode */
  }
  set({ self: { ...emptySide(), url: url.trim(), info } });
  const token = state.owner ? client.token(state.owner) : null;
  if (token) await loadMe('self', token);
  return info;
}

export async function refreshSelf(): Promise<void> {
  if (!selfClient) return;
  try {
    const info = await selfClient.info();
    set({ self: { ...state.self, info, infoError: null } });
  } catch (e) {
    set({ self: { ...state.self, infoError: e instanceof Error ? e.message : String(e) } });
    return;
  }
  const token = state.owner ? selfClient.token(state.owner) : null;
  if (!token) { markSignedOut('self'); return; }
  await loadMe('self', token);
}

/* --------------------------------------------------------------- steps ----- */

/**
 * Sign the copy terms. `withSiteTerms`: ValueDesk's own terms are in the same form and the same signature (a wallet that
 * never signed them, on an executor with 'terms-day-key'), so the separate site terms popup is not asked for.
 */
export async function acceptTerms(country: string, o: { withSiteTerms?: boolean } = {}): Promise<void> {
  const { owner, provider: p } = needWallet();
  const withSiteTerms = !!o.withSiteTerms && !signedSiteTerms(owner);
  // ValueDesk's own terms first (the popup, as a gate): copy trading adds to them.
  if (!withSiteTerms) await requireTermsOrThrow({ owner, reason: 'start copy trading' });
  const t = await busyWith('wallet', () => acceptCopyTerms({ provider: p, owner, country, withSiteTerms }));
  set({ terms: t });
  // The executor's answer carried a session: this wallet is signed in already, no second signature.
  if (!state.hosted.signedIn) {
    const token = hostedExecutor.token(owner);
    if (token) await loadMe('hosted', token);
  }
  if (selfClient && state.self.signedIn) await sendTermsTo(selfClient, owner).catch((e) => log.warn('copy: terms not sent to the copier', { error: String(e) }));
  if (state.hosted.signedIn) await refreshHosted();
}

export async function approveFee(): Promise<void> {
  const { owner, provider: p } = needWallet();
  // ValueDesk's own terms first (the popup, as a gate): copy trading adds to them.
  await requireTermsOrThrow({ owner, reason: 'approve the copy fee' });
  await busyWith('wallet', () => approveCopyFee({ owner, provider: p }));
  await refreshFee();
}

/** Approve the copy key of `mode` for `days`. For an executor: its request (the day key signs it where the executor has terms-day-key, else the wallet), then SoDEX's registration (the wallet). One for this browser. */
/**
 * `onStep` hears which wallet request is out (1: the executor makes the key, 2: SoDEX registers it), so a page can say
 * "2 of 2" (owner 2026-11-10: a renewal waited on the second request with nothing saying a second one was coming).
 */
export async function approveKey(mode: CopyModeId, days: number, onStep?: (step: 1 | 2) => void): Promise<void> {
  const { owner, provider: p } = needWallet();
  // ValueDesk's own terms first (the popup, as a gate): copy trading adds to them.
  await requireTermsOrThrow({ owner, reason: 'set up the copy key' });
  if (mode === 'browser') {
    await busyWith('wallet', async () => {
      const k = browserCopier.newKey();
      try {
        const reg = await registerCopyKey({ owner, provider: p, address: k.address, name: BROWSER_KEY_NAME, days: Math.min(days, MAX_BROWSER_KEY_DAYS) });
        await browserCopier.adoptKey(owner, k, reg);
      } finally {
        k.privateKey.fill(0);
      }
    });
    syncBrowser();
    await refreshBrowserKey();
    return;
  }
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const info = state[mode].info;
  if (!client || !info) throw new Error('Connect to the executor first.');
  if (mode === 'self') await sendTermsTo(client, owner);
  await busyWith('wallet', async () => {
    const id = await sodexAccountId(owner);
    if (!id) throw new Error('This wallet has no SoDEX account yet. Deposit first; the first deposit opens it.');
    onStep?.(1);
    const created = await client.createKey(await signCopy(p, owner, info.executorId, 'create-key', { accountId: id, days }));
    onStep?.(2);
    await registerCopyKey({ owner, provider: p, address: created.address, name: created.name, days: created.days });
  });
  // SoDEX lists a new key after a moment: ask the executor to look until it does.
  const token = client.token(owner);
  if (token) {
    for (const wait of [500, 1000, 1500, 2500, 4000, 6000]) {
      await new Promise((r) => setTimeout(r, wait));
      const r = await client.verifyKey(token).catch(() => null);
      if (r?.key?.registered) break;
    }
    await loadMe(mode, token);
  }
}

/**
 * Use a SoDEX API key the follower made themselves (sodex.com -> API keys) on an
 * executor, instead of one the executor makes. The private key is sealed to the
 * executor here, in the browser (keyImport.ts), and sent with the session: only
 * the executor can open it. It must be listed on this wallet's SoDEX account
 * under `name`, valid for at most the executor's longest key lifetime.
 */
export async function importKey(mode: 'hosted' | 'self', name: string, privateKeyText: string): Promise<void> {
  const { owner, provider: p } = needWallet();
  await requireTermsOrThrow({ owner, reason: 'set up the copy key' });
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const info = state[mode].info;
  if (!client || !info) throw new Error('Connect to the executor first.');
  if (!info.keyImport) throw new Error(mode === 'self' ? 'This copier is too old to take a key of your own: download the current one and start it again.' : 'The ValueDesk executor does not take keys of your own yet.');
  const pk = parsePrivateKey(privateKeyText);
  if (!pk) throw new Error("Paste the API key's private key: 64 hexadecimal characters, as sodex.com showed it when you made the key.");
  try {
    if (mode === 'self') await sendTermsTo(client, owner);
    const token = await busyWith('wallet', () => client.session(p, owner, info.executorId));
    const envelope = await sealForImport(info.keyImport.publicKey, info.keyImport.info.replace('<owner>', owner), pk);
    await client.importKey(token, name.trim(), envelope);
    await loadMe(mode, token);
  } finally {
    pk.fill(0);
  }
}

/** Revoke a mode's copy key on SoDEX (the hard stop) and forget it there. Every copy of that mode stops. */
/**
 * Make room on a full futures key list (KeyLimitError): remove the EXPIRED key `name` on SoDEX (it trades for nobody).
 * The same revocation as revokeKey's, on another key of the wallet: a switch to ValueChain and a signature per engine.
 */
export async function removeExpiredKey(name: string): Promise<void> {
  const { owner, provider: p } = needWallet();
  await busyWith('wallet', () => revokeCopyKey({ owner, provider: p, name }));
}

export async function revokeKey(mode: CopyModeId, closePositions: boolean): Promise<void> {
  const { owner, provider: p } = needWallet();
  if (mode === 'browser') {
    await browserCopier.stopAll(closePositions).catch(() => {});
    const name = browserCopier.key?.name ?? BROWSER_KEY_NAME;
    await busyWith('wallet', () => revokeCopyKey({ owner, provider: p, name }));
    await browserCopier.dropKey();
    syncBrowser();
    return;
  }
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const info = state[mode].info;
  if (!client || !info) throw new Error('Connect to the executor first.');
  const name = state[mode].me?.key?.name ?? info.keyName;
  await busyWith('wallet', async () => {
    const me = await client.deleteKey(await signCopy(p, owner, info.executorId, 'delete-key', { close: closePositions }));
    set({ [mode]: { ...state[mode], me } } as Partial<LiveCopy>);
    await revokeCopyKey({ owner, provider: p, name });
  });
}

/* -------------------------------------------------------------- copies ----- */

/**
 * Whether a mode can run a counter-trade. The browser runs this build's engine;
 * an executor must say so in its info ('counter' in features): one from before
 * counter-trading ignores the direction and would COPY the trader instead.
 */
export function supportsCounter(s: LiveCopy, mode: CopyModeId): boolean {
  if (mode === 'browser') return true;
  return !!s[mode].info?.features?.includes('counter');
}

/**
 * Whether a mode can size by a multiple of the trader (settings.multiplier other than 1). An
 * executor from before it ('multiplier' not in its features) ignores the field and would copy
 * at 1x, and its signature check would not match the rules signed here.
 */
export function supportsMultiplier(s: LiveCopy, mode: CopyModeId): boolean {
  if (mode === 'browser') return true;
  return !!s[mode].info?.features?.includes('multiplier');
}

const multiplierRefusal = (mode: CopyModeId): string => (mode === 'self'
  ? 'Your copier is older than the size multiplier: download the current copier and start it again, or copy at 1x.'
  : 'This executor does not size by a multiplier yet: copy at 1x, or run it in this browser.');

export async function startCopy(mode: CopyModeId, settings: CopySettings): Promise<void> {
  const { owner, provider: p } = needWallet();
  // ValueDesk's own terms first (the popup, as a gate): copy trading adds to them.
  await requireTermsOrThrow({ owner, reason: 'start this copy' });
  const t = state.terms;
  if (!t) throw new Error('Accept the copy trading terms first.');
  if (settings.direction === 'counter' && !supportsCounter(state, mode)) {
    throw new Error(mode === 'self'
      ? 'Your copier is older than counter-trading: download the current copier and start it again.'
      : 'This executor does not run counter-trades yet.');
  }
  if ((settings.multiplier ?? 1) !== 1 && !supportsMultiplier(state, mode)) throw new Error(multiplierRefusal(mode));
  if (mode === 'browser') {
    await browserCopier.start({ owner, settings, country: t.country, termsVersion: t.termsVersion });
    syncBrowser();
    track('copy.start', { mode, direction: settings.direction });
    return;
  }
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const info = state[mode].info;
  if (!client || !info) throw new Error('Connect to the executor first.');
  if (mode === 'self') await sendTermsTo(client, owner);
  await busyWith('wallet', async () => {
    await client.subscribe(await signCopy(p, owner, info.executorId, 'subscribe', { settings: canonicalSettings(settings), termsVersion: state.terms?.termsVersion ?? activeCopyTerms().termsVersion }));
  });
  const token = client.token(owner);
  if (token) await loadMe(mode, token);
  track('copy.start', { mode, direction: settings.direction });
}

export type CopyCommand = 'pause' | 'resume' | 'stop' | 'stop-close';

export async function commandCopy(mode: CopyModeId, id: string, cmd: CopyCommand): Promise<void> {
  // Resuming copies again: the terms first. Pausing and stopping never wait for them.
  if (cmd === 'resume' && state.owner) await requireTermsOrThrow({ owner: state.owner, reason: 'resume this copy' });
  if (cmd === 'stop' || cmd === 'stop-close') track('copy.stop', { mode });
  if (mode === 'browser') {
    if (cmd === 'pause') await browserCopier.pause(id);
    else if (cmd === 'resume') await browserCopier.resume(id);
    else await browserCopier.stop(id, cmd === 'stop-close');
    syncBrowser();
    return;
  }
  const { owner, provider: p } = needWallet();
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const info = state[mode].info;
  if (!client || !info) throw new Error('The executor is not connected.');
  const action = cmd === 'stop-close' ? 'stop' : cmd;
  const payload = cmd === 'stop' || cmd === 'stop-close' ? { id, close: cmd === 'stop-close' } : { id };
  await busyWith('wallet', async () => {
    await client.act(await signCopy(p, owner, info.executorId, action, payload));
  });
  const token = client.token(owner);
  if (token) await loadMe(mode, token);
}

export async function updateCopy(mode: CopyModeId, id: string, settings: CopySettings): Promise<void> {
  if (state.owner) await requireTermsOrThrow({ owner: state.owner, reason: 'change this copy' });
  if ((settings.multiplier ?? 1) !== 1 && !supportsMultiplier(state, mode)) throw new Error(multiplierRefusal(mode));
  if (mode === 'browser') {
    await browserCopier.update(id, settings);
    syncBrowser();
    return;
  }
  const { owner, provider: p } = needWallet();
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const info = state[mode].info;
  if (!client || !info) throw new Error('The executor is not connected.');
  await busyWith('wallet', async () => {
    await client.act(await signCopy(p, owner, info.executorId, 'update', { id, settings: canonicalSettings(settings) }));
  });
  const token = client.token(owner);
  if (token) await loadMe(mode, token);
}

/** The kill switch: every copy in every mode stops (optionally closing copied positions). */
export async function stopAllCopies(close: boolean): Promise<string[]> {
  const failed: string[] = [];
  if (state.browser.views.some((v) => v.subscription.status !== 'stopped')) {
    await browserCopier.stopAll(close).catch((e) => failed.push(`This browser: ${e instanceof Error ? e.message : String(e)}`));
  }
  for (const mode of ['hosted', 'self'] as const) {
    const live = state[mode].me?.copies.some((v) => v.subscription.status !== 'stopped');
    if (!live) continue;
    const client = mode === 'hosted' ? hostedExecutor : selfClient;
    const info = state[mode].info;
    if (!client || !info || !provider || !state.owner) continue;
    try {
      await busyWith('wallet', async () => client.act(await signCopy(provider!, state.owner!, info.executorId, 'stop-all', { close })));
      const token = client.token(state.owner);
      if (token) await loadMe(mode, token);
    } catch (e) {
      failed.push(`${mode === 'hosted' ? 'ValueDesk executor' : 'Your copier'}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  syncBrowser();
  return failed;
}

export async function copyActivity(mode: CopyModeId, id: string): Promise<ActivityEntry[]> {
  if (mode === 'browser') return browserCopier.activity(id);
  const client = mode === 'hosted' ? hostedExecutor : selfClient;
  const token = client && state.owner ? client.token(state.owner) : null;
  if (!client || !token) throw new Error('Sign in to the executor to see this copy’s activity.');
  return (await client.activity(token, id)).entries;
}

export const answerConfirm = (id: string, yes: boolean): void => browserCopier.answer(id, yes);

/* ---------------------------------------------------------------- view ----- */

/** Every copy of this wallet, newest first, across the modes. */
export function copyRows(s: LiveCopy): CopyRow[] {
  const rows: CopyRow[] = [
    ...s.browser.views.map((view) => ({ mode: 'browser' as const, view })),
    ...(s.hosted.me?.copies ?? []).map((view) => ({ mode: 'hosted' as const, view })),
    ...(s.self.me?.copies ?? []).map((view) => ({ mode: 'self' as const, view })),
  ];
  return rows.sort((a, b) => b.view.subscription.createdAt - a.view.subscription.createdAt);
}

/** Where a mode stands in its setup. */
export interface ModeReadiness {
  terms: boolean;
  fee: boolean;
  connected: boolean;
  key: boolean;
  /** Everything a live copy needs. Paper copies need only terms and connection. */
  ready: boolean;
}

export function readiness(s: LiveCopy, mode: CopyModeId): ModeReadiness {
  const terms = !!s.terms;
  const fee = !tradingConfig().builder || s.fee.covers;
  if (mode === 'browser') {
    const key = !!s.browser.key && s.browser.key.expiresAt > Date.now() && s.browser.keyRegistered !== false;
    return { terms, fee, connected: true, key, ready: terms && fee && key };
  }
  const side = s[mode];
  const connected = !!side.info && side.signedIn && (mode === 'hosted' || side.info.owner === s.owner);
  const key = !!side.me?.key?.registered;
  return { terms, fee, connected, key, ready: terms && fee && connected && key };
}

export function getLiveCopy(): LiveCopy {
  return state;
}

export function subscribeLiveCopy(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The live copy state, following the connected wallet. Refreshes executor views every 15 s while mounted. */
export function useLiveCopy(owner: string | null, p: Eip1193Provider | null): LiveCopy {
  const s = useSyncExternalStore(subscribeLiveCopy, getLiveCopy, getLiveCopy);
  useEffect(() => {
    void setCopyWallet(owner, p);
  }, [owner, p]);
  useEffect(() => {
    // Where the executor is and which country it sees: shown before any wallet connects.
    if (!state.hosted.info && !state.hosted.infoError) void refreshHosted();
  }, []);
  useEffect(() => {
    if (poll) return;
    // Views only (the executors run on their own): nothing is read while the tab is
    // hidden, and a refresh that fell due meanwhile runs the moment it is shown.
    poll = pollEvery(15_000, () => {
      if (!state.owner) return;
      const th = hostedExecutor.token(state.owner);
      if (th) void loadMe('hosted', th);
      else markSignedOut('hosted');
      if (selfClient) {
        const ts = selfClient.token(state.owner);
        if (ts) void loadMe('self', ts);
        else markSignedOut('self');
      }
    });
    return () => {
      poll?.();
      poll = null;
    };
  }, []);
  return s;
}
