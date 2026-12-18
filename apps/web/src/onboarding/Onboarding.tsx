/**
 * The first-signup flow (model.ts says who sees it): a username, top traders to track, the main
 * features one per screen, every major feature at a glance, and dark or light as the last choice.
 *
 * A page of its own over the app, not a dialog. Everything on it is real: the trader table is the
 * leaderboard's own answer and Track writes the same watchlist as the search palette; the feature
 * screens' pictures are captures of the app (tools/capture-onboarding.mjs); what is not open to
 * everyone yet says so on its tile.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BrandMark } from '../components/BrandMark';
import { Avatar, Spark, useTraderPeek } from '../components/copy/TraderCard';
import { PlatformSelect } from '../components/PlatformSelect';
import { VenueLogo } from '../components/VenueLogo';
import { LB_VENUES } from '../components/leaderboard/lbState';
import { LS_WATCHLIST, readList, readTraderRefs, traderKey, writeList, type TraderRef } from '../components/palette/model';
import { DASH, fmtUsd, shortAddr } from '../format';
import { useAsync, useMediaQuery } from '../hooks';
import { setTheme, useTheme, type Theme } from '../theme';
import { VENUE_LABEL, vsApi, type TraderRow, type Venue } from '../vsApi';
import { USERNAME_MAX } from '@sign/profiles/claim';
import { VIP_CODE_DAYS } from '@sign/invites/claim';
import { track } from '../analytics/usage';
import { notify } from '../toast';
import type { Eip1193Provider } from '../wallet';
import { WATCHLIST_EVENT, stepsOf, writeProgress, type Step } from './model';
import { NameHint, useNameCheck } from './ProfileAccount';
import { ProfileError, setFirstUsername, useUsername } from './profile';
import { referralUrl, useReferral } from './referral';
import { InviteError, dropInvite, joinInvite, useInviteMe, useSodexCode } from '../invites/invites';
import { markOffered } from './referralRules';

/* ------------------------------------------------------------------ the frame ----- */

export function Onboarding({ startAt, offerReferral, address, provider, onEnd }: {
  startAt: Step | null;
  offerReferral: boolean;
  address: string;
  provider: Eip1193Provider;
  onEnd: (finished: boolean) => void;
}) {
  const username = useUsername(address);
  /* The list is fixed when the flow opens, so taking the name on the first step does not renumber the rest. */
  const [steps] = useState<readonly Step[]>(() => stepsOf(!!username && startAt !== 'username', offerReferral));
  const [index, setIndex] = useState(() => Math.max(0, startAt ? steps.indexOf(startAt) : 0));
  const step = steps[index]!;
  const root = useRef<HTMLDivElement>(null);

  /*
   * How many first signups get through it (admin Analytics, "The welcome flow"). Opened from the Dev panel
   * (startAt null) is not a signup and is not counted. Like every event, only sent after analytics consent.
   */
  const counted = startAt !== null;
  useEffect(() => {
    if (counted) track('onboarding.open', { step: steps[index]!, steps: steps.length, resumed: index > 0 });
    // Once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (counted) track('onboarding.step', { step, n: index + 1 });
  }, [counted, step, index]);

  useEffect(() => {
    writeProgress(address, { step, closed: false });
    root.current?.scrollTo({ top: 0 });
    root.current?.querySelector<HTMLElement>('[data-onb-first]')?.focus({ preventScroll: true });
  }, [address, step]);

  /* Nothing behind it scrolls while it is up, and the app's toasts wait (the wallet's "connected", the indexing card). */
  useEffect(() => {
    const body = document.body.style;
    const before = body.overflow;
    body.overflow = 'hidden';
    document.documentElement.classList.add('onb-open');
    return () => {
      body.overflow = before;
      document.documentElement.classList.remove('onb-open');
    };
  }, []);

  const next = useCallback(() => {
    if (index >= steps.length - 1) {
      if (counted) track('onboarding.done', { steps: steps.length });
      onEnd(true);
    } else setIndex(index + 1);
  }, [index, steps.length, onEnd, counted]);
  /* Every step here is optional (the terms are signed before the flow opens): Skip ends it from any step. */
  const skip = () => {
    if (counted) track('onboarding.skip', { step, n: index + 1 });
    onEnd(false);
  };
  const back = index > 0 ? () => setIndex(index - 1) : null;

  /* The next feature's pictures are in by the time it is asked for. */
  useEffect(() => { preloadAround(step); }, [step]);

  return (
    <div className="onb" ref={root} role="dialog" aria-modal="true" aria-label="Getting started" data-step={step}>
      <header className="onb__bar">
        <div className="onb__lead">
          {back
            ? <button type="button" className="onb__back" onClick={back} aria-label="Back"><Chevron /></button>
            : <span className="onb__brand"><BrandMark size={22} /><span>ValueDesk</span></span>}
        </div>
        {steps.length > 1 && (
          <ol className="onb__steps" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {steps.map((s, i) => <li key={s} className={i < index ? 'is-done' : i === index ? 'is-on' : ''} />)}
          </ol>
        )}
        <div className="onb__trail" />
      </header>
      <main className="onb__main">
        <div key={step} className="onb__view">
          {step === 'username' && <UsernameStep address={address} onDone={next} />}
          {step === 'referral' && <ReferralStep address={address} provider={provider} onNext={next} />}
          {step === 'traders' && <TradersStep onNext={next} />}
          {(step === 'copy' || step === 'heatmap' || step === 'flow') && <FeatureStep feature={step} onNext={next} />}
          {step === 'overview' && <OverviewStep onNext={next} />}
          {step === 'theme' && <ThemeStep onNext={next} />}
        </div>
      </main>
      <button type="button" className="onb__skip" onClick={skip}>Skip</button>
    </div>
  );
}

const Chevron = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
);

function Head({ title, line }: { title: string; line: ReactNode }) {
  return (
    <div className="onb__head">
      <h1 tabIndex={-1} data-onb-first>{title}</h1>
      <p>{line}</p>
    </div>
  );
}

/* -------------------------------------------------------------- 1: the username ----- */

function UsernameStep({ address, onDone }: { address: string; onDone: () => void }) {
  const have = useUsername(address);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hint = useId();
  const check = useNameCheck(name, address, null);

  useEffect(() => { setError(null); }, [name]);

  const ready = check.at === 'free' && !busy;
  const take = async () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await setFirstUsername(address, name);
      onDone();
    } catch (e) {
      if (e instanceof ProfileError && e.code === 'has-name') { onDone(); return; }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  /* This wallet has one already (from another tab): nothing to ask. */
  if (have) {
    return (
      <div className="onb-narrow">
        <Head title={`You are ${have}`} line="This wallet already has its username. You can change it in Settings." />
        <button type="button" className="fx-cta fx-cta--lg" onClick={onDone}>Continue</button>
      </div>
    );
  }

  return (
    <form className="onb-narrow" onSubmit={(e) => { e.preventDefault(); void take(); }}>
      <Head title="Set your username" line="It stands for this wallet on ValueDesk. You can change it later in Settings." />
      <input
        className={`fx-input onb-input${check.at === 'no' ? ' is-bad' : ''}`}
        value={name}
        onChange={(e) => setName(e.target.value.trim())}
        placeholder="Your username…"
        aria-label="Your username"
        aria-describedby={hint}
        aria-invalid={check.at === 'no'}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={USERNAME_MAX + 1}
        data-onb-first
      />
      <NameHint id={hint} check={check} error={error} idle={`3 to ${USERNAME_MAX} letters, numbers or _`} />
      <button type="submit" className="fx-cta fx-cta--lg" disabled={!ready}>{busy ? 'Saving…' : 'Continue'}</button>
    </form>
  );
}

/* --------------------------------------------------------- the SoDEX referral code ----- */

function ReferralStep({ address, provider, onNext }: { address: string; provider: Eip1193Provider; onNext: () => void }) {
  // The code of the referral link this wallet came with, else ours (invites.ts useSodexCode).
  const { code, theirs } = useSodexCode(address);
  const me = useInviteMe(address);
  const state = useReferral(address, code);
  // The first signup's step is the offer: the popup rests for this wallet after it (referralOffer.ts).
  useEffect(() => { markOffered(address); }, [address]);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vdJoined, setVdJoined] = useState(false);
  const joinedVd = vdJoined || me?.joined?.code === code;
  const needVdJoin = theirs && !joinedVd && (!me || me.canJoin || me.blocked === 'has-volume');
  const joinedSodex = state === 'bound' || state === 'pending';
  const done = (!theirs || joinedVd) && joinedSodex;

  const joinVd = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await joinInvite(provider, address, code);
      track('invite.bind', {});
      setVdJoined(true);
      notify('ok', r.vipUntil ? `Joined. You have VIP for ${VIP_CODE_DAYS} days.` : 'Joined.');
      if (joinedSodex) dropInvite();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (e instanceof InviteError && e.code && e.code !== 'sodex-silent') { notify('warn', m); dropInvite(); onNext(); }
      else if (!/reject|denied|cancel/i.test(m)) setError(m);
    } finally {
      setBusy(false);
    }
  };

  const title = done ? 'Code applied'
    : needVdJoin ? `Activate ${VIP_CODE_DAYS}-day VIP`
    : theirs ? 'Apply on SoDEX too'
    : 'Use our SoDEX code';
  const line = done ? `Your wallet is on ${code}${theirs ? ` with ${VIP_CODE_DAYS}-day VIP.` : '.'}`
    : needVdJoin ? `Sign once (free) to join with ${code} and unlock ${VIP_CODE_DAYS} days of VIP fees and servers.`
    : theirs ? `Joined on ValueDesk with ${code}. Confirm on SoDEX for +5% SoPoints.`
    : "ValueDesk's referral code on SoDEX, for wallets without one.";

  return (
    <div className="onb-narrow">
      <Head title={title} line={line} />
      <div className={`onb-code${done || (theirs && joinedVd) ? ' is-on' : ''}`}>
        <i aria-hidden="true">{(done || (theirs && joinedVd)) && <CheckIcon />}</i>
        <b>{code}</b>
      </div>
      {done ? (
        <button type="button" className="fx-cta fx-cta--lg" onClick={() => { if (theirs) dropInvite(); onNext(); }} data-onb-first>Continue</button>
      ) : needVdJoin ? (
        <>
          <button type="button" className="fx-cta fx-cta--lg" disabled={busy} onClick={() => void joinVd()} data-onb-first>{busy ? 'Check wallet…' : `Join with ${code}`}</button>
          <button type="button" className="onb-later" onClick={onNext}>Not now</button>
          {error && <p className="onb-foot" role="alert">{error}</p>}
          <p className="onb-foot">One free signature — never a transaction, no gas, no funds move.</p>
        </>
      ) : (
        <>
          <a className="fx-cta fx-cta--lg onb-code__go" href={referralUrl(code)} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)} data-onb-first>{opened ? 'Open SoDEX again' : 'Apply on SoDEX'}</a>
          <button type="button" className="onb-later" onClick={onNext}>{opened || joinedVd ? 'Continue' : 'Not now'}</button>
          <p className="onb-foot">{opened ? 'Confirm with your wallet in the SoDEX tab. This page updates when you come back.' : `SoDEX opens in a new tab and you confirm with your wallet. SoDEX rewards ${theirs ? 'your inviter' : 'ValueDesk'} for wallets that use it. No funds move.`}</p>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- 2: top traders to track ----- */

function useWatchlist(): { watched: ReadonlySet<string>; toggle: (t: { venue: Venue; address: string }) => void } {
  const [list, setList] = useState<TraderRef[]>(() => readTraderRefs(readList<unknown>(LS_WATCHLIST)));
  const toggle = useCallback((t: { venue: Venue; address: string }) => {
    setList((l) => {
      const k = traderKey(t);
      const next = l.some((x) => traderKey(x) === k)
        ? l.filter((x) => traderKey(x) !== k)
        : [{ venue: t.venue, address: t.address.toLowerCase(), at: Date.now() }, ...l].slice(0, 50);
      writeList(LS_WATCHLIST, next);
      window.dispatchEvent(new Event(WATCHLIST_EVENT));
      return next;
    });
  }, []);
  return { watched: useMemo(() => new Set(list.map(traderKey)), [list]), toggle };
}

const TargetIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
    <circle cx="8" cy="8" r="5" /><path d="M8 1.5V4M8 12v2.5M1.5 8H4M12 8h2.5" />
  </svg>
);
const CheckIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>
);

function TraderLine({ row, watched, onToggle }: { row: TraderRow; watched: boolean; onToggle: () => void }) {
  const { ref, peek, loading } = useTraderPeek(row, '30d');
  const who = shortAddr(row.address);
  const pnl = row.pnl?.['30d'];
  return (
    <div className="onb-tr" role="row" ref={ref}>
      <span className="onb-tr__who" role="cell">
        <Avatar address={row.address} size={28} />
        <b>{who}</b>
        <span className="onb-tr__venues">{(row.venues?.length ? row.venues : [row.venue]).map((v) => <VenueLogo key={v} venue={v} size={14} />)}</span>
      </span>
      <span className="onb-tr__eq" role="cell">
        <span>{row.accountValue != null ? fmtUsd(row.accountValue, 0) : DASH}</span>
        <Spark values={peek?.spark ?? null} loading={loading} className="onb-tr__spark" />
      </span>
      <span className={`onb-tr__pnl ${pnl != null && pnl < 0 ? 'neg' : 'pos'}`} role="cell">
        {pnl == null ? DASH : `${pnl >= 0 ? '+' : '−'}${fmtUsd(Math.abs(pnl), 0)}`}
      </span>
      <span className="onb-tr__act" role="cell">
        <button type="button" className={`onb-track${watched ? ' is-on' : ''}`} aria-pressed={watched} onClick={onToggle} aria-label={`${watched ? 'Stop tracking' : 'Track'} ${who}`}>
          {watched ? <CheckIcon /> : <TargetIcon />}
          <span>{watched ? 'Tracking' : 'Track'}</span>
        </button>
      </span>
    </div>
  );
}

function TradersStep({ onNext }: { onNext: () => void }) {
  const [venues, setVenues] = useState<Venue[]>([...LB_VENUES]);
  const all = venues.length === LB_VENUES.length;
  const { data, error, loading, refresh } = useAsync(
    () => vsApi.leaderboard({ ...(all ? {} : { venues: venues.join(',') }), view: 'net', window: '30d', sort: 'pnl', side: 'top', limit: 10, minTrades: 2 }),
    [venues.join(',')],
  );
  const rows = data?.rows ?? [];
  const { watched, toggle } = useWatchlist();
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <div className="onb-wide">
      <Head title="Track top traders" line="The biggest earners of the last 30 days, live from the leaderboard. Keep them on your watchlist and copy any of them later." />
      <div className="onb-table" role="table" aria-label="Top traders by 30-day PnL">
        <div className="onb-tr onb-tr--head" role="row">
          <span className="onb-tr__who" role="columnheader">Trader</span>
          <span className="onb-tr__eq" role="columnheader">Equity</span>
          <span className="onb-tr__pnl" role="columnheader">30D PnL</span>
          <span className="onb-tr__act" role="columnheader">
            <PlatformSelect options={LB_VENUES} value={venues} onChange={setVenues} align="end" label="Platforms" className="onb-venues" />
          </span>
        </div>
        {rows.map((r) => (
          <TraderLine key={`${r.venue}:${r.address}`} row={r} watched={watched.has(traderKey(r))} onToggle={() => toggle(r)} />
        ))}
        {!rows.length && loading && Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="onb-tr onb-tr--skeleton" aria-hidden="true"><i /><i /><i /><i /></div>
        ))}
        {!rows.length && !loading && (
          <div className="onb-empty">
            <b>{error ? 'The leaderboard did not answer' : 'No traders on this platform yet'}</b>
            {error && <button type="button" className="onb-track" onClick={() => refresh()}>Try again</button>}
          </div>
        )}
      </div>
      <p className="onb-foot onb-foot--left">
        Your watchlist is in search: press <kbd>{mac ? '⌘' : 'Ctrl'}</kbd> <kbd>K</kbd> any time. {VENUE_LABEL.sodex} and Hyperliquid traders can be copied from the Copy page.
      </p>
      <div className="onb-cta"><button type="button" className="fx-cta fx-cta--lg" onClick={onNext}>Continue</button></div>
    </div>
  );
}

/* ---------------------------------------------------------- 3: the main features ----- */

type FeatureId = 'copy' | 'heatmap' | 'flow';

const FEATURES: Record<FeatureId, { title: string; line: string; alt: { main: string; back: string; front: string } }> = {
  copy: {
    title: 'Copy the best traders',
    line: 'Follow a trader, or trade against one. Every trade lands in your own SoDEX account, within the limits you set.',
    alt: {
      main: 'The Copy page: trader cards with 30-day PnL, equity and a score',
      back: 'A trader list with PnL and win rate',
      front: 'The copy setup window: how much, how fast and an expected PnL chart',
    },
  },
  heatmap: {
    title: 'See where liquidations sit',
    line: 'Every tracked position mapped to the price it gets liquidated at, live, down to the wallets behind a level.',
    alt: {
      main: 'The liquidation heatmap for a market: levels by price over time',
      back: 'The levels now, per price, as a profile',
      front: 'Longs and shorts at risk near the current price',
    },
  },
  flow: {
    title: 'Know who traded every candle',
    line: 'Click a candle and read the wallets behind it: who bought, who sold, how much, on every timeframe.',
    alt: {
      main: 'A price chart with the trade flow panel beside it',
      back: 'Wallets on one candle, sorted by size',
      front: 'The top wallets of the picked candle',
    },
  },
};

const picture = (id: string, part: 'main' | 'back' | 'front', theme: Theme): string => `/onboarding/${id}-${part}-${theme}.webp`;

/*
 * THE MAIN PICTURE AT THE WIDTH IT IS DRAWN (phone pass, 2026-11-18). It is 74% of a stage of at most 1440 px, and on
 * a phone 170% of the stage (onboarding.css): a 1200 px copy (tools/capture-onboarding.mjs) covers a desktop at 1x
 * and a phone at 2x, the 1680 px file the rest. `sizes` says those widths, so the browser takes the copy only where
 * it has at least one image pixel per screen pixel - nothing drawn gets softer.
 */
const MAIN_SIZES = '(max-width: 760px) calc(170vw - 54px), min(1066px, 74vw)';
const mainSrcSet = (id: string, theme: Theme): string =>
  `/onboarding/${id}-main-${theme}-1200.webp 1200w, ${picture(id, 'main', theme)} 1680w`;
/** The phone layout (onboarding.css @media max-width 760px) hides the back picture: it is neither drawn nor fetched there. */
const PHONE_STAGE = '(max-width: 760px)';
const phoneStage = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(PHONE_STAGE).matches;

/* Each picture is fetched once, the first time the flow comes near it - the main one at the width this screen takes. */
const preloaded = new Set<string>();
function preloadAround(step: Step): void {
  const order: FeatureId[] = ['copy', 'heatmap', 'flow'];
  const want = step === 'traders' ? order.slice(0, 1) : step === 'copy' ? order.slice(1, 2) : step === 'heatmap' ? order.slice(2) : [];
  const theme: Theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const parts = phoneStage() ? (['main', 'front'] as const) : (['main', 'back', 'front'] as const);
  for (const id of want) {
    for (const part of parts) {
      const src = picture(id, part, theme);
      if (preloaded.has(src)) continue;
      preloaded.add(src);
      const img = new Image();
      if (part === 'main') {
        img.sizes = MAIN_SIZES;
        img.srcset = mainSrcSet(id, theme);
      }
      img.src = src;
    }
  }
}

function FeatureStep({ feature, onNext }: { feature: FeatureId; onNext: () => void }) {
  const f = FEATURES[feature];
  const theme = useTheme();
  const phone = useMediaQuery(PHONE_STAGE);
  return (
    <div className="onb-feature">
      <Head title={f.title} line={f.line} />
      <button type="button" className="onb-go" onClick={onNext}>Continue</button>
      <div className={`onb-stage onb-stage--${feature}`}>
        {!phone && <img className="onb-stage__back" src={picture(feature, 'back', theme)} alt={f.alt.back} />}
        <img className="onb-stage__main" src={picture(feature, 'main', theme)} srcSet={mainSrcSet(feature, theme)} sizes={MAIN_SIZES} alt={f.alt.main} />
        <img className="onb-stage__front" src={picture(feature, 'front', theme)} alt={f.alt.front} />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- 4: every major feature ----- */

const Ic = ({ d }: { d: ReactNode }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

/** What is on the site today. A tile says when it is not open to everyone yet. */
const MAJORS: ReadonlyArray<{ title: string; line: string; pill?: string; icon: ReactNode }> = [
  { title: 'Trade', line: 'Perpetuals and spot on SoDEX, on a layout you arrange.', icon: <><path d="M6 3v14M14 3v14" /><rect x="4" y="6" width="4" height="7" rx="1" /><rect x="12" y="5" width="4" height="6" rx="1" /></> },
  { title: 'Copy trading', line: 'Copy or counter a trader into your own account, with your limits.', icon: <><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" /></> },
  { title: 'Leaderboard', line: 'Top traders across SoDEX, Hyperliquid, trade.xyz, Lighter and Arcus.', icon: <path d="M4 17V9m6 8V4m6 13v-6" /> },
  { title: 'Explore', line: 'Markets, funding rates and what wallet cohorts are holding.', icon: <><circle cx="10" cy="10" r="7" /><path d="m13 7-1.8 4.2L7 13l1.8-4.2Z" /></> },
  { title: 'Liquidation heatmap', line: 'Where open positions get liquidated, live and back in time.', icon: <><rect x="3" y="3" width="14" height="14" rx="2" /><path d="M3 8h14M3 13h14M8 3v14M13 3v14" /></> },
  { title: 'Trade flow', line: 'The wallets behind any candle, on every timeframe.', icon: <><circle cx="8" cy="7" r="3" /><path d="M2.5 17c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5M13.5 4.2a3 3 0 0 1 0 5.6M15 12.8c1.4.6 2.2 2 2.5 4.2" /></> },
  { title: 'Scan', line: 'Look up any wallet across five venues: positions, fills and PnL.', icon: <><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.8 3.8" /></> },
  { title: 'Portfolio', line: 'Balances, open positions, PnL and your full history.', icon: <><path d="M3 7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M13 11h4M3 8h14" /></> },
  { title: 'Terminals', line: 'Arrange panels into layouts of your own and switch between them.', icon: <><rect x="3" y="3" width="6" height="14" rx="1.5" /><rect x="11" y="3" width="6" height="6" rx="1.5" /><rect x="11" y="11" width="6" height="6" rx="1.5" /></> },
  { title: 'News and calendar', line: 'Market news, the economic calendar with results, and the Fed live.', icon: <><rect x="3" y="4" width="14" height="13" rx="2" /><path d="M3 8h14M7 2.5v3M13 2.5v3" /></> },
  { title: 'Algo orders', line: 'TWAP, VWAP, chase and more, previewed before they run.', pill: 'Practice', icon: <><path d="M3 15c3 0 3-8 6-8s3 5 5 5 2-4 3-6" /></> },
  { title: 'Bots', line: 'Automated market-making and grid strategies.', pill: 'Beta', icon: <><rect x="4" y="7" width="12" height="9" rx="2" /><path d="M10 7V4M8 11v1M12 11v1" /></> },
];

function OverviewStep({ onNext }: { onNext: () => void }) {
  return (
    <div className="onb-wide onb-wide--xl">
      <Head title="Everything in one terminal" line="The whole desk, one rail away. Every page reads the same live data." />
      <ul className="onb-grid">
        {MAJORS.map((m) => (
          <li key={m.title} className="onb-tile">
            <span className="onb-tile__ic"><Ic d={m.icon} /></span>
            <b>{m.title}{m.pill && <em>{m.pill}</em>}</b>
            <span>{m.line}</span>
          </li>
        ))}
      </ul>
      <div className="onb-cta"><button type="button" className="fx-cta fx-cta--lg" onClick={onNext}>Continue</button></div>
    </div>
  );
}

/* --------------------------------------------------------------- 5: dark or light ----- */

function ThemeStep({ onNext }: { onNext: () => void }) {
  const theme = useTheme();
  const options: Array<{ id: Theme; label: string }> = [{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }];
  const onKey = (e: KeyboardEvent) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      setTheme(theme === 'dark' ? 'light' : 'dark');
    }
  };
  return (
    <div className="onb-wide">
      <Head title="Dark or light?" line="Pick how the terminal looks. You can change it any time in Settings." />
      <div className="onb-themes" role="radiogroup" aria-label="Theme" onKeyDown={onKey}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={theme === o.id}
            tabIndex={theme === o.id ? 0 : -1}
            className={`onb-theme${theme === o.id ? ' is-on' : ''}`}
            onClick={() => setTheme(o.id)}
            data-onb-first={theme === o.id ? '' : undefined}
          >
            <img src={`/onboarding/terminal-${o.id}.webp`} alt={`The trading terminal in the ${o.label.toLowerCase()} theme`} />
            <span className="onb-theme__label">
              <i aria-hidden="true">{theme === o.id && <CheckIcon />}</i>
              {o.label}
            </span>
          </button>
        ))}
      </div>
      <div className="onb-cta"><button type="button" className="fx-cta fx-cta--lg" onClick={onNext}>Start trading</button></div>
    </div>
  );
}

