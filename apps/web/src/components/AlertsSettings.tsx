/**
 * Settings > Telegram alerts.
 * Clean ValueDesk Settings grammar with Telegram Blue accents:
 *   - Auto-generates QR code + deep-link immediately when signed in and unlinked (1-scan / 1-click setup)
 *   - Connected single-line status bar + quiet underline switch between Alert preferences and Announcements
 *   - ValueDesk-native alerts: Bots & hedges, Copy trading & algos, Deposits & withdrawals, Announcements & maintenance
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DEFAULT_TG_PREFS,
  TG_PRESETS,
  parseMarkets,
  type AlertMinGrade,
  type AnnouncementItem,
  type TgAlertLinkResponse,
  type TgAlertMeResponse,
  type TgAlertPrefs,
} from '@sign/ops/tgAlertsModel.js';
import {
  createTgAlertLink,
  fetchAnnouncements,
  fetchTgAlertsMe,
  saveTgAlertPrefs,
  sendTgTestAlert,
  unlinkTgAlerts,
} from '../alerts/tgAlerts';
import { heldSession, signInFeedback } from '../feedback/session';
import { openConnectDialog } from './account/connect';
import { useWalletSnapshot } from './account/useWallet';
import { toQrDataUrl } from '../walletconnect';
import { notify } from '../toast';
import { Head, Row, Toggle } from './SettingsWindow';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const fmtHour = (h: number) => `${String(h).padStart(2, '0')}:00 UTC`;

const MIN_TRANSFER_USD: Array<[number, string]> = [
  [0, 'Any amount'],
  [100, '$100+'],
  [500, '$500+'],
  [1_000, '$1,000+'],
  [5_000, '$5,000+'],
  [10_000, '$10,000+'],
];

type PaneView = 'prefs' | 'announcements';
type AnnFilter = 'all' | AnnouncementItem['source'];
type DevPreview = 'real' | 'qr' | 'connected';

const SOURCE_META: Record<AnnouncementItem['source'], { label: string; cls: string }> = {
  valuedesk: { label: 'ValueDesk', cls: 'is-vd' },
  sodex: { label: 'SoDEX', cls: 'is-sdx' },
  'sodex-maint': { label: 'Maintenance', cls: 'is-maint' },
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtRelTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff >= 0 && diff < 60_000) return 'Just now';
  if (diff >= 60_000 && diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff >= 3_600_000 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

type PresetId = keyof typeof TG_PRESETS;

function matchingPreset(p: TgAlertPrefs): PresetId | null {
  for (const id of ['default', 'critical', 'all'] as const) {
    const t = TG_PRESETS[id].apply(p);
    const sameBots = (Object.keys(t.bots) as Array<keyof TgAlertPrefs['bots']>).every((k) => t.bots[k] === p.bots[k]);
    const sameTrading = (Object.keys(t.trading) as Array<keyof TgAlertPrefs['trading']>).every((k) => t.trading[k] === p.trading[k]);
    const sameAcc = t.account.deposit === p.account.deposit && t.account.withdraw === p.account.withdraw;
    const sameAnn = (Object.keys(t.announcements) as Array<keyof TgAlertPrefs['announcements']>).every((k) => t.announcements[k] === p.announcements[k]);
    if (sameBots && sameTrading && sameAcc && sameAnn && t.custom.minGrade === p.custom.minGrade && t.custom.includePaper === p.custom.includePaper) {
      return id;
    }
  }
  return null;
}

const TelegramMark = ({ size = 18 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
    <path d="M20.665 3.717 2.935 10.554c-1.21.486-1.203 1.161-.222 1.462l4.552 1.42 10.532-6.645c.498-.303.953-.14.579.192l-8.533 7.701h-.002l.002.001-.314 4.692c.46 0 .663-.211.921-.46l2.211-2.15 4.599 3.397c.848.467 1.457.227 1.668-.785l3.019-14.228c.309-1.239-.473-1.8-1.282-1.434Z" />
  </svg>
);

const CopyIcon = () => (
  <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="7" y="7" width="9.5" height="9.5" rx="2" />
    <path d="M13 7V5.5A2 2 0 0 0 11 3.5H5.5a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m4.5 10.5 3.6 3.5L15.5 6" />
  </svg>
);

export function AlertsSection({ address }: { address: string | null }) {
  const wallet = useWalletSnapshot();
  const owner = address?.toLowerCase() ?? null;
  const [sessionTick, setSessionTick] = useState(0);
  const session = owner ? heldSession(owner) : null;
  const [signing, setSigning] = useState(false);

  const [me, setMe] = useState<TgAlertMeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [link, setLink] = useState<TgAlertLinkResponse | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [copied, setCopied] = useState(false);

  const [view, setView] = useState<PaneView>('prefs');
  const [prefs, setPrefs] = useState<TgAlertPrefs>(DEFAULT_TG_PREFS);
  const [marketDraft, setMarketDraft] = useState('');
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [annLoading, setAnnLoading] = useState(true);
  const [annFilter, setAnnFilter] = useState<AnnFilter>('all');

  // Localhost-only preview switcher outside the modal (stripped from prod builds).
  const [devMode, setDevMode] = useState<DevPreview>('real');
  const [devQr, setDevQr] = useState<string | null>(null);

  const savedTimer = useRef(0);
  const copyTimer = useRef(0);
  const autoLinkedOwner = useRef<string | null>(null);

  const isDevConnected = import.meta.env.DEV && devMode === 'connected';
  const isDevQr = import.meta.env.DEV && devMode === 'qr';

  const loadMe = useCallback(async (quiet = false) => {
    if (!owner || !heldSession(owner)) {
      setMe(null);
      return;
    }
    if (!quiet) setLoading(true);
    const r = await fetchTgAlertsMe(owner);
    if (!quiet) setLoading(false);
    if (r.ok) {
      setMe(r.data);
      setError(null);
      if (r.data.subscriber) {
        setPrefs(r.data.subscriber.prefs);
        setLink(null);
        setQrUrl(null);
      }
    } else if (!quiet) {
      setError(r.error);
    }
  }, [owner]);

  const startLink = useCallback(async () => {
    if (!owner || !heldSession(owner)) return;
    setLinking(true);
    setError(null);
    const r = await createTgAlertLink(owner);
    setLinking(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setLink(r.data);
    if (r.data.deepLink) {
      void toQrDataUrl(r.data.deepLink).then(setQrUrl).catch(() => setQrUrl(null));
    }
  }, [owner]);

  useEffect(() => {
    autoLinkedOwner.current = null;
    void loadMe(false);
  }, [loadMe, sessionTick, session?.token]);

  // Auto-generate QR code & deep link as soon as a signed-in user opens Alerts while unlinked.
  useEffect(() => {
    if (!owner || !session || !me || me.linked || !me.configured || link || linking) return;
    if (autoLinkedOwner.current === owner) return;
    autoLinkedOwner.current = owner;
    void startLink();
  }, [owner, session, me, link, linking, startLink]);

  useEffect(() => {
    let alive = true;
    setAnnLoading(true);
    void fetchAnnouncements(16)
      .then((items) => { if (alive) setAnnouncements(items); })
      .catch(() => {})
      .finally(() => { if (alive) setAnnLoading(false); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV || devMode !== 'qr' || devQr) return;
    void toQrDataUrl('https://t.me/ValueDeskAlertsbot?start=link_preview').then(setDevQr).catch(() => {});
  }, [devMode, devQr]);

  // Poll every 2s while waiting for the user to tap Start in Telegram.
  useEffect(() => {
    if (!link || !owner || me?.linked) return;
    const id = window.setInterval(() => {
      if (Date.now() > link.expiresAt) {
        setLink(null);
        setQrUrl(null);
        autoLinkedOwner.current = null;
        return;
      }
      void loadMe(true);
    }, 2_000);
    return () => window.clearInterval(id);
  }, [link, owner, me?.linked, loadMe]);

  useEffect(() => () => {
    window.clearTimeout(savedTimer.current);
    window.clearTimeout(copyTimer.current);
  }, []);

  const signIn = async () => {
    if (!owner || !wallet.provider) return;
    setSigning(true);
    setError(null);
    try {
      const r = await signInFeedback(wallet.provider, owner, null);
      if (!r.ok) setError(r.error);
      else setSessionTick((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSigning(false);
    }
  };

  const persist = async (next: TgAlertPrefs) => {
    setPrefs(next);
    if (isDevConnected) {
      setSaving('saved');
      window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaving('idle'), 1_600);
      return;
    }
    if (!owner || !me?.linked) return;
    setSaving('saving');
    const r = await saveTgAlertPrefs(owner, next);
    if (r.ok) {
      setPrefs(r.data.prefs);
      setSaving('saved');
      window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaving('idle'), 1_800);
    } else {
      setSaving('idle');
      setError(r.error);
    }
  };

  const sendTest = async () => {
    if (isDevConnected) {
      setTesting(true);
      window.setTimeout(() => {
        setTesting(false);
        setTestResult({ ok: true, text: 'Test alert sent.' });
        notify('ok', 'Test alert sent (preview).');
      }, 280);
      return;
    }
    if (!owner) return;
    setTesting(true);
    setTestResult(null);
    const r = await sendTgTestAlert(owner);
    setTesting(false);
    if (r.ok) {
      setTestResult({ ok: true, text: 'Test alert sent — check Telegram.' });
      notify('ok', 'Test alert sent to Telegram.');
    } else {
      setTestResult({ ok: false, text: r.error });
    }
  };

  const disconnect = async () => {
    if (isDevConnected) {
      setDevMode('qr');
      setTestResult(null);
      return;
    }
    if (!owner) return;
    setUnlinking(true);
    const r = await unlinkTgAlerts(owner);
    setUnlinking(false);
    if (r.ok) {
      autoLinkedOwner.current = null;
      setMe((cur) => (cur ? { ...cur, linked: false, subscriber: null } : cur));
      setLink(null);
      setQrUrl(null);
      setTestResult(null);
      notify('ok', 'Telegram disconnected.');
    } else {
      setError(r.error);
    }
  };

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2_000);
      notify('ok', 'Command copied.');
    } catch {
      notify('warn', 'Could not copy — select and copy manually.');
    }
  };

  const addMarkets = () => {
    const added = parseMarkets(marketDraft);
    if (!added.length) { setMarketDraft(''); return; }
    const merged = Array.from(new Set([...prefs.custom.markets, ...added])).slice(0, 20);
    setMarketDraft('');
    void persist({ ...prefs, custom: { ...prefs.custom, markets: merged } });
  };

  const removeMarket = (coin: string) => {
    void persist({ ...prefs, custom: { ...prefs.custom, markets: prefs.custom.markets.filter((m) => m !== coin) } });
  };

  const linked = isDevConnected || (!!me?.linked && !!me.subscriber);
  const botUnavailable = !isDevConnected && !isDevQr && me !== null && !me.configured;
  const activeLink: TgAlertLinkResponse | null = isDevQr
    ? {
        ok: true,
        configured: true,
        botUsername: 'ValueDeskAlertsbot',
        code: 'link_preview',
        deepLink: 'https://t.me/ValueDeskAlertsbot?start=link_preview',
        command: '/start link_preview',
        expiresAt: Date.now() + 15 * 60_000,
      }
    : link;
  const activeQr = isDevQr ? devQr : qrUrl;
  const handle = isDevConnected ? 'lutz_trader' : me?.subscriber?.username;
  const firstName = isDevConnected ? 'Lutz' : me?.subscriber?.firstName;
  const muted = !linked || !prefs.enabled;

  const activePreset = useMemo(() => matchingPreset(prefs), [prefs]);

  const botsKeys = Object.keys(prefs.bots) as Array<keyof TgAlertPrefs['bots']>;
  const botsAllOn = botsKeys.every((k) => prefs.bots[k]);
  const setAllBots = (on: boolean) => {
    const bots = { ...prefs.bots };
    for (const k of botsKeys) bots[k] = on;
    void persist({ ...prefs, bots });
  };

  const tradingKeys = Object.keys(prefs.trading) as Array<keyof TgAlertPrefs['trading']>;
  const tradingAllOn = tradingKeys.every((k) => prefs.trading[k]);
  const setAllTrading = (on: boolean) => {
    const trading = { ...prefs.trading };
    for (const k of tradingKeys) trading[k] = on;
    void persist({ ...prefs, trading });
  };

  const annKeys = Object.keys(prefs.announcements) as Array<keyof TgAlertPrefs['announcements']>;
  const annAllOn = annKeys.every((k) => prefs.announcements[k]);
  const setAllAnn = (on: boolean) => {
    const announcementsNext = { ...prefs.announcements };
    for (const k of annKeys) announcementsNext[k] = on;
    void persist({ ...prefs, announcements: announcementsNext });
  };

  const visibleAnnouncements = useMemo(
    () => (annFilter === 'all' ? announcements : announcements.filter((a) => a.source === annFilter)).slice(0, 8),
    [announcements, annFilter],
  );

  const needsWallet = !owner && !isDevConnected && !isDevQr;
  const needsSignIn = !!owner && !session && !isDevConnected && !isDevQr;

  const renderAnnouncements = () => (
    <>
      <div className="stg__label tg-annlabel">
        <span>Recent announcements</span>
        {announcements.length > 0 && (
          <div className="tg-annfilt" role="tablist" aria-label="Filter announcements">
            {([['all', 'All'], ['valuedesk', 'ValueDesk'], ['sodex', 'SoDEX'], ['sodex-maint', 'Maintenance']] as Array<[AnnFilter, string]>).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={annFilter === val}
                className={`tg-annfilt__btn${annFilter === val ? ' is-on' : ''}`}
                onClick={() => setAnnFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {annLoading && announcements.length === 0 ? (
        <p className="stg__note">Loading announcements…</p>
      ) : visibleAnnouncements.length === 0 ? (
        <p className="stg__note">
          {announcements.length === 0
            ? 'ValueDesk updates, SoDEX listings, and maintenance notices appear here automatically.'
            : 'No announcements in this category.'}
        </p>
      ) : (
        <ul className="tg-annlist">
          {visibleAnnouncements.map((a) => {
            const meta = SOURCE_META[a.source];
            return (
              <li key={a.id} className="tg-ann">
                <div className="tg-ann__top">
                  <span className={`tg-src ${meta.cls}`}>{meta.label}</span>
                  <span className="tg-ann__time">{fmtRelTime(a.createdAt)}</span>
                </div>
                <div className="tg-ann__body">
                  <b>{a.title}</b>
                  {a.body && <p>{a.body}</p>}
                  {a.link && (
                    <a href={a.link} target="_blank" rel="noopener noreferrer">
                      Open <span aria-hidden="true">↗</span>
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  return (
    <div className="tg-pane">
      <Head
        title="Telegram alerts"
        line="Direct Telegram pings for your bots, copy trading, deposits, withdrawals, ValueDesk updates, and SoDEX maintenance."
      />

      {/* =============================================== CONNECT / QR / STATUS STAGE ===== */}
      {linked ? (
        <div className="tg-bar">
          <div className="tg-bar__who">
            <span className={`tg-mark${prefs.enabled ? ' is-live' : ''}`} aria-hidden="true">
              <TelegramMark size={16} />
            </span>
            <div className="tg-bar__copy">
              <span className="tg-bar__title">
                <b>{prefs.enabled ? 'Connected' : 'Muted'}</b>
                {(handle || firstName) && <span className="tg-bar__handle">{handle ? `@${handle}` : firstName}</span>}
                {saving !== 'idle' && <span className="tg-bar__save">{saving === 'saving' ? 'Saving…' : 'Saved'}</span>}
              </span>
              <small>{prefs.enabled ? 'Alerts deliver straight to your Telegram chat.' : 'Delivery is paused — your choices below are kept.'}</small>
            </div>
          </div>
          <div className="tg-bar__acts">
            <button type="button" className="stg__btn tg-btn-sm" disabled={testing} onClick={() => void sendTest()}>
              {testing ? 'Sending…' : 'Send test'}
            </button>
            <button type="button" className="stg__link" disabled={unlinking} onClick={() => void disconnect()}>
              {unlinking ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </div>
        </div>
      ) : activeLink ? (
        <section className="tg-stage is-pair" aria-label="Connect Telegram">
          <div className="tg-stage__glow" aria-hidden="true" />
          <div className="tg-pair__left">
            <span className="tg-eyebrow">
              <span className="tg-mark is-sm is-live" aria-hidden="true"><TelegramMark size={12} /></span>
              @{activeLink.botUsername ?? 'ValueDeskAlertsbot'}
            </span>
            <h4>Connect Telegram</h4>
            <p className="tg-stage__sub">Scan the QR code on your phone or open the bot and tap <b>Start</b>. Connects automatically.</p>
            <div className="tg-pair__acts">
              {activeLink.deepLink && (
                <a className="tg-cta" href={activeLink.deepLink} target="_blank" rel="noopener noreferrer">
                  <TelegramMark size={15} />
                  Open in Telegram
                  <span aria-hidden="true">↗</span>
                </a>
              )}
              <button type="button" className="stg__btn tg-btn-sm" onClick={() => void copyCommand(activeLink.command)}>
                {copied ? <CheckIcon /> : <CopyIcon />}
                {copied ? 'Copied' : 'Copy /start'}
              </button>
            </div>
            <div className="tg-pair__foot">
              <span className="tg-wait">
                <i className="tg-pulse" aria-hidden="true" />
                Waiting for Start…
              </span>
              <code className="tg-cmd">{activeLink.command}</code>
            </div>
          </div>
          <div className="tg-pair__qr">
            <div className="tg-qr">
              {activeQr
                ? <img src={activeQr} alt="Telegram link QR code" width={120} height={120} />
                : <div className="tg-qr__ph" aria-hidden="true" />}
            </div>
            <span>Scan on phone</span>
          </div>
        </section>
      ) : (
        <section className="tg-stage" aria-label="Connect Telegram">
          <div className="tg-stage__glow" aria-hidden="true" />
          <div className="tg-stage__main">
            <span className="tg-mark is-lg is-live" aria-hidden="true">
              <TelegramMark size={20} />
            </span>
            <div className="tg-stage__copy">
              <h4>
                {needsWallet
                  ? 'Connect your wallet'
                  : needsSignIn
                    ? 'Sign in to get your Telegram QR'
                    : botUnavailable
                      ? 'Telegram alerts temporarily unavailable'
                      : 'Preparing your Telegram QR…'}
              </h4>
              <p className="tg-stage__sub">
                {needsWallet
                  ? 'Alerts follow your wallet address — no account, password, or email.'
                  : needsSignIn
                    ? 'One free wallet signature generates your personal QR code and deep link.'
                    : botUnavailable
                      ? 'The alerts bot is offline right now. Try again in a moment.'
                      : 'Generating your one-time QR code and Telegram deep link.'}
              </p>
              <div className="tg-stage__acts">
                {needsWallet ? (
                  <button type="button" className="tg-cta" onClick={() => void openConnectDialog()}>
                    Connect wallet
                  </button>
                ) : needsSignIn ? (
                  <button type="button" className="tg-cta" disabled={!wallet.provider || signing} onClick={() => void signIn()}>
                    {signing ? 'Confirm in wallet…' : 'Sign in with wallet'}
                  </button>
                ) : !botUnavailable && !linking && !loading ? (
                  <button type="button" className="tg-cta" onClick={() => void startLink()}>
                    <TelegramMark size={15} />
                    Show QR &amp; link
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <ul className="tg-covers" aria-label="What Telegram alerts cover">
            <li><b>Bots &amp; hedges</b><span>Stops, errors, key expiry</span></li>
            <li><b>Copy &amp; algos</b><span>Halts, delistings, fills</span></li>
            <li><b>Transfers</b><span>Deposits &amp; withdrawals</span></li>
            <li><b>Status</b><span>ValueDesk &amp; SoDEX notices</span></li>
          </ul>
        </section>
      )}

      {testResult && (
        <p className={`stg__msg ${testResult.ok ? 'is-ok' : 'is-err'}`} role="status">{testResult.text}</p>
      )}
      {error && (
        <p className="stg__msg is-err" role="alert">{error}</p>
      )}

      {/* ============================================ CONNECTED: QUIET 2-VIEW SWITCH ===== */}
      {linked ? (
        <>
          <div className="tg-subnav" role="tablist" aria-label="Telegram alerts views">
            <button type="button" role="tab" aria-selected={view === 'prefs'} className={view === 'prefs' ? 'is-on' : undefined} onClick={() => setView('prefs')}>
              Alert settings
            </button>
            <button type="button" role="tab" aria-selected={view === 'announcements'} className={view === 'announcements' ? 'is-on' : undefined} onClick={() => setView('announcements')}>
              Announcements
            </button>
          </div>

          {view === 'announcements' ? renderAnnouncements() : (
            <>
              <div className="stg__card tg-card">
                <Row title="Telegram delivery" line="Pause or resume every alert without disconnecting">
                  <Toggle checked={prefs.enabled} onChange={(enabled) => void persist({ ...prefs, enabled })} label="Telegram delivery" words={['Active', 'Muted']} />
                </Row>
              </div>

              <div className="stg__label"><span>Preset</span></div>
              <div className="stg__choices is-three tg-choices">
                {(['default', 'critical', 'all'] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    disabled={muted}
                    aria-pressed={activePreset === id}
                    className={`stg__choice${activePreset === id ? ' is-on' : ''}`}
                    onClick={() => void persist(TG_PRESETS[id].apply(prefs))}
                  >
                    <b>{TG_PRESETS[id].label}</b>
                    <small>{TG_PRESETS[id].hint}</small>
                  </button>
                ))}
              </div>

              <div className="stg__label">
                <span>Bots &amp; hedges</span>
                <button type="button" className="stg__link" disabled={muted} onClick={() => setAllBots(!botsAllOn)}>
                  {botsAllOn ? 'Mute all' : 'Enable all'}
                </button>
              </div>
              <div className="stg__card tg-card">
                <Row title="Errors &amp; failures" line="Unexpected errors or repeated order refusals" off={muted}>
                  <Toggle checked={prefs.bots.failed} disabled={muted} onChange={(failed) => void persist({ ...prefs, bots: { ...prefs.bots, failed } })} label="Bot errors" />
                </Row>
                <Row title="Loss limits &amp; auto-stops" line="Stopped by loss limit, price range, or safety guard" off={muted}>
                  <Toggle checked={prefs.bots.stopped} disabled={muted} onChange={(stopped) => void persist({ ...prefs, bots: { ...prefs.bots, stopped } })} label="Bot auto-stops" />
                </Row>
                <Row title="Liquidations &amp; external closes" line="Liquidations, ADL, or manual closes affecting a bot" off={muted}>
                  <Toggle checked={prefs.bots.closedOutside} disabled={muted} onChange={(closedOutside) => void persist({ ...prefs, bots: { ...prefs.bots, closedOutside } })} label="External closes" />
                </Row>
                <Row title="Paused or held" line="Held by margin, oracle outage, or market check" off={muted}>
                  <Toggle checked={prefs.bots.paused} disabled={muted} onChange={(paused) => void persist({ ...prefs, bots: { ...prefs.bots, paused } })} label="Bot paused" />
                </Row>
                <Row title="Completed runs" line="Reached its volume target or scheduled end time" off={muted}>
                  <Toggle checked={prefs.bots.ended} disabled={muted} onChange={(ended) => void persist({ ...prefs, bots: { ...prefs.bots, ended } })} label="Bot completed" />
                </Row>
                <Row title="Trading key expiring" line="Reminders at 14d, 3d, 24h, and 1h before expiry" off={muted}>
                  <Toggle checked={prefs.bots.keyExpiry} disabled={muted} onChange={(keyExpiry) => void persist({ ...prefs, bots: { ...prefs.bots, keyExpiry } })} label="Key expiry" />
                </Row>
                <Row title="VIP &amp; server moves" line="VIP status changes and automatic server transitions" off={muted}>
                  <Toggle checked={prefs.bots.vip} disabled={muted} onChange={(vip) => void persist({ ...prefs, bots: { ...prefs.bots, vip } })} label="VIP & server moves" />
                </Row>
              </div>

              <div className="stg__label">
                <span>Copy trading &amp; algos</span>
                <button type="button" className="stg__link" disabled={muted} onClick={() => setAllTrading(!tradingAllOn)}>
                  {tradingAllOn ? 'Mute all' : 'Enable all'}
                </button>
              </div>
              <div className="stg__card tg-card">
                <Row title="Copy critical" line="Copy halted, liquidated, or closed outside the copier" off={muted}>
                  <Toggle checked={prefs.trading.copyCritical} disabled={muted} onChange={(copyCritical) => void persist({ ...prefs, trading: { ...prefs.trading, copyCritical } })} label="Copy critical" />
                </Row>
                <Row title="Copy status &amp; delistings" line="Paused, blocked, reduced, or leader market delisted" off={muted}>
                  <Toggle checked={prefs.trading.copyStatus} disabled={muted} onChange={(copyStatus) => void persist({ ...prefs, trading: { ...prefs.trading, copyStatus } })} label="Copy status" />
                </Row>
                <Row title="Algo orders" line="TWAP, VWAP, Chase, and DCA stops or completions" off={muted}>
                  <Toggle checked={prefs.trading.algo} disabled={muted} onChange={(algo) => void persist({ ...prefs, trading: { ...prefs.trading, algo } })} label="Algo orders" />
                </Row>
              </div>

              <div className="stg__label"><span>Deposits &amp; withdrawals</span></div>
              <div className="stg__card tg-card">
                <Row title="Deposits" line="When a deposit credits to your SoDEX account" off={muted}>
                  <Toggle checked={prefs.account.deposit} disabled={muted} onChange={(deposit) => void persist({ ...prefs, account: { ...prefs.account, deposit } })} label="Deposit alerts" />
                </Row>
                <Row title="Withdrawals" line="When a withdrawal completes or fails" off={muted}>
                  <Toggle checked={prefs.account.withdraw} disabled={muted} onChange={(withdraw) => void persist({ ...prefs, account: { ...prefs.account, withdraw } })} label="Withdrawal alerts" />
                </Row>
                <Row title="Minimum transfer" line="Ignore small deposits and withdrawals below this amount" off={muted || (!prefs.account.deposit && !prefs.account.withdraw)}>
                  <select
                    className="tg-select"
                    aria-label="Minimum transfer amount"
                    disabled={muted || (!prefs.account.deposit && !prefs.account.withdraw)}
                    value={prefs.account.minUsd}
                    onChange={(e) => void persist({ ...prefs, account: { ...prefs.account, minUsd: Number(e.target.value) } })}
                  >
                    {MIN_TRANSFER_USD.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </select>
                </Row>
              </div>

              <div className="stg__label">
                <span>Announcements &amp; maintenance</span>
                <button type="button" className="stg__link" disabled={muted} onClick={() => setAllAnn(!annAllOn)}>
                  {annAllOn ? 'Mute all' : 'Enable all'}
                </button>
              </div>
              <div className="stg__card tg-card">
                <Row title="ValueDesk announcements" line="New features, fee promos, and team updates" off={muted}>
                  <Toggle checked={prefs.announcements.valuedesk} disabled={muted} onChange={(valuedesk) => void persist({ ...prefs, announcements: { ...prefs.announcements, valuedesk } })} label="ValueDesk announcements" />
                </Row>
                <Row title="SoDEX announcements" line="Listings, delistings, SoPoints rounds, and rule updates" off={muted}>
                  <Toggle checked={prefs.announcements.sodex} disabled={muted} onChange={(sodex) => void persist({ ...prefs, announcements: { ...prefs.announcements, sodex } })} label="SoDEX announcements" />
                </Row>
                <Row title="SoDEX maintenance &amp; status" line="Scheduled upgrades, live maintenance, and outages" off={muted}>
                  <Toggle checked={prefs.announcements.sodexMaint} disabled={muted} onChange={(sodexMaint) => void persist({ ...prefs, announcements: { ...prefs.announcements, sodexMaint } })} label="SoDEX maintenance" />
                </Row>
              </div>

              <div className="stg__label"><span>Delivery rules</span></div>
              <div className="stg__card tg-card tg-card--rules">
                <Row title="Minimum severity" line="Filter bot and trading alerts by severity" off={muted}>
                  <div className="tg-seg" role="radiogroup" aria-label="Minimum severity">
                    {([['info', 'All'], ['warn', 'Warn + Error'], ['error', 'Errors only']] as Array<[AlertMinGrade, string]>).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        role="radio"
                        aria-checked={prefs.custom.minGrade === val}
                        disabled={muted}
                        className={`tg-seg__btn${prefs.custom.minGrade === val ? ' is-on' : ''}`}
                        onClick={() => void persist({ ...prefs, custom: { ...prefs.custom, minGrade: val } })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Row>
                <Row title="Quiet hours (UTC)" line="Silence non-critical alerts while you sleep" off={muted}>
                  <Toggle
                    checked={prefs.custom.quietHours.enabled}
                    disabled={muted}
                    onChange={(enabled) => void persist({ ...prefs, custom: { ...prefs.custom, quietHours: { ...prefs.custom.quietHours, enabled } } })}
                    label="Quiet hours"
                  />
                </Row>
                {prefs.custom.quietHours.enabled && (
                  <>
                    <Row title="Quiet window" line="Hours in UTC when non-critical alerts stay silent" off={muted}>
                      <div className="tg-qh">
                        <select
                          className="tg-select"
                          aria-label="Quiet hours start"
                          disabled={muted}
                          value={prefs.custom.quietHours.startHourUtc}
                          onChange={(e) => void persist({ ...prefs, custom: { ...prefs.custom, quietHours: { ...prefs.custom.quietHours, startHourUtc: Number(e.target.value) } } })}
                        >
                          {HOURS.map((h) => <option key={h} value={h}>{fmtHour(h)}</option>)}
                        </select>
                        <span className="tg-qh__sep" aria-hidden="true">→</span>
                        <select
                          className="tg-select"
                          aria-label="Quiet hours end"
                          disabled={muted}
                          value={prefs.custom.quietHours.endHourUtc}
                          onChange={(e) => void persist({ ...prefs, custom: { ...prefs.custom, quietHours: { ...prefs.custom.quietHours, endHourUtc: Number(e.target.value) } } })}
                        >
                          {HOURS.map((h) => <option key={h} value={h}>{fmtHour(h)}</option>)}
                        </select>
                      </div>
                    </Row>
                    <Row title="Break through for critical" line="Still wake for errors, liquidations, key expiry, withdrawals, and live maintenance" off={muted}>
                      <Toggle
                        checked={prefs.custom.quietHours.allowCritical}
                        disabled={muted}
                        onChange={(allowCritical) => void persist({ ...prefs, custom: { ...prefs.custom, quietHours: { ...prefs.custom.quietHours, allowCritical } } })}
                        label="Allow critical during quiet hours"
                      />
                    </Row>
                  </>
                )}
                <div className={`stg__row tg-row--stack${muted ? ' is-off' : ''}`}>
                  <span className="stg__rowtext">
                    <b>Only specific markets</b>
                    <small>Optional · Restrict bot and copy alerts to these coins (leave empty for all)</small>
                  </span>
                  <div className="tg-mktwrap">
                    <div className="tg-mkt">
                      <input
                        type="text"
                        className="tg-input"
                        value={marketDraft}
                        disabled={muted}
                        placeholder="All markets (e.g. BTC, ETH, SOL)"
                        onChange={(e) => setMarketDraft(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addMarkets(); } }}
                      />
                      <button type="button" className="stg__btn tg-btn-sm" disabled={muted || !marketDraft.trim()} onClick={addMarkets}>Add</button>
                    </div>
                    {prefs.custom.markets.length > 0 && (
                      <div className="tg-tags">
                        {prefs.custom.markets.map((coin) => (
                          <span key={coin} className="tg-tag">
                            {coin}
                            <button type="button" disabled={muted} aria-label={`Remove ${coin}`} onClick={() => removeMarket(coin)}>×</button>
                          </span>
                        ))}
                        <button type="button" className="stg__link" disabled={muted} onClick={() => void persist({ ...prefs, custom: { ...prefs.custom, markets: [] } })}>
                          Clear
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <Row title="Practice / paper runs" line="Also send alerts for simulated practice bots and copies" off={muted}>
                  <Toggle
                    checked={prefs.custom.includePaper}
                    disabled={muted}
                    onChange={(includePaper) => void persist({ ...prefs, custom: { ...prefs.custom, includePaper } })}
                    label="Include practice runs"
                  />
                </Row>
              </div>
            </>
          )}
        </>
      ) : (
        renderAnnouncements()
      )}

      {/* Localhost-only preview switch outside the Settings modal (stripped from prod builds). */}
      {import.meta.env.DEV && typeof document !== 'undefined' && createPortal(
        <div className="tg-devfloat" role="group" aria-label="Local Telegram preview">
          {([['real', 'Live'], ['qr', 'QR'], ['connected', 'Connected']] as Array<[DevPreview, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={devMode === mode ? 'is-on' : undefined}
              onClick={() => { setDevMode(mode); setTestResult(null); }}
            >
              {label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
