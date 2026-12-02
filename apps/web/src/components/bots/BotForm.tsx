/**
 * Create a bot, or change one that runs: the strategy, the market, a preset, the few settings that matter in
 * plain words, its limits, practice or live, and what it costs per $10k before it starts. The same window
 * edits a running bot: only what the executor lets change (runtime BOT_UPDATABLE) is open there.
 */
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { checkSizes, type AlgoView, type MarketInfo } from '@copy-engine';
import { fmtUsd } from '../../format';
import { useSymbols } from '../../hooks';
import { toInputText } from '../../numStyle';
import { decimalInput } from '../numberInput';
import { Modal } from '../Modal';
import { DlgFoot, DlgRow, DlgSection, DlgSeg, DlgSwitch } from '../dialogParts';
import { MarketSelect } from '../algo/MarketSelect';
import { marketOf } from '../algo/draft';
import { useHistory } from '../algo/liveData';
import { useTickers } from '../../hooks';
import { BotIcon } from './BotIcon';
import {
  PRESET_NAMES,
  cheapestMakerMarkets,
  DEFAULT_BOT_LEVERAGE,
  PRESET_VALUES,
  STRATEGIES,
  STRATEGY_INFO,
  costPerMillion,
  draftFor,
  draftOfSpec,
  gridRange,
  isMaker,
  minBalanceUsd,
  patchOf,
  presetOf,
  specOf,
  type BotDraft,
  type PresetId,
  type Strategy,
} from '../../bots/presets';
import { parseAlgoSpec } from '@copy-engine';

/** One number, drawn like the ticket's Price and Amount boxes (AlgoTicket's Field): name left, value right, unit. */
function NumField({ label, value, onChange, unit, placeholder, disabled, err, optional }: {
  label: string; value: number | null; onChange: (v: number | null) => void; unit?: string; placeholder?: string; disabled?: boolean; err?: string | null;
  /** Empty means none (a limit that is off). */
  optional?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : String(value));
  // Follow the value when it changes from outside (a preset), not while it is being typed.
  useEffect(() => {
    if (value === null ? text !== '' : Number(text) !== value) setText(value === null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <>
      <div className={`oe-inputrow algo-in${err ? ' is-bad' : ''}${disabled ? ' is-off' : ''}`}>
        <label className="oe-inlabel" htmlFor={id}>{label}</label>
        <input
          id={id}
          className="oe-input"
          autoComplete="off"
          inputMode="decimal"
          disabled={disabled}
          value={toInputText(text)}
          placeholder={placeholder ?? (optional ? 'Off' : '')}
          aria-invalid={err ? true : undefined}
          onChange={(e) => {
            const t = decimalInput(e.target.value, { prev: text });
            setText(t);
            if (t === '' && optional) onChange(null);
            else if (Number.isFinite(Number(t)) && t !== '') onChange(Number(t));
          }}
        />
        {unit && <span className="oe-suffix">{unit}</span>}
      </div>
      {err && <p className="oe-hint algo-ferr">{err}</p>}
    </>
  );
}

/**
 * Visual only: every setting this page offers is already a safe one (clamped to SoDEX's rules, post-only,
 * capped, with a loss limit), so there is nothing to press - the chip says it where Sodextra's button would be.
 */
export function SafeChip() {
  return (
    <span
      className="bots-safe"
      title="Every setting here is a safe one: sizes are clamped to SoDEX's rules, every order rests post-only, an inventory cap and a loss limit are always on."
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path d="M8 1.5 13 3.5v4c0 3.2-2.1 5.4-5 6.5-2.9-1.1-5-3.3-5-6.5v-4L8 1.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="m5.9 7.7 1.5 1.5 2.8-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Safe settings only
    </span>
  );
}

/**
 * The strategy chooser, Sodextra-style: one short line each, and what a new user picks on - the least it
 * starts on and what it costs per $10k - colored inline below. The volume maker (tagged Main, highlighted)
 * and the grid are the two up front; the Binance-led maker sits under Advanced. With a wallet connected
 * (stats) each card also says what it traded and how many runs it has, like Sodextra's row.
 */
const MAIN_STRATEGIES: Strategy[] = ['maker', 'grid'];
/** What the user's own bots did on a strategy: volume traded and runs so far. */
export type StrategyLiveStats = Partial<Record<Strategy, { traded: number; runs: number }>>;
/** Sodextra's compact volume: $71.14K, $1.20M, $789. */
const fmtTraded = (v: number): string => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(2)}K` : fmtUsd(v, 2));
export function StrategyCards({ onPick, compact, leverage, stats }: { onPick: (s: Strategy) => void; compact?: boolean; /** The market's leverage the min balance is read as margin at (its default when unknown). */ leverage?: number | null; stats?: StrategyLiveStats }) {
  const cost = costPerMillion(draftFor('maker'), null, null);
  const lev = leverage ?? null;
  const card = (s: Strategy) => {
    const info = STRATEGY_INFO[s];
    const live = stats?.[s];
    return (
      <button key={s} type="button" className={`bots-strat${s === 'maker' ? ' is-main' : ''}`} onClick={() => onPick(s)}>
        <span className="bots-strat__top">
          <BotIcon strategy={s} size={20} />
          <b>{info.name}</b>
          {s === 'maker' && <span className="bots-tag">Main</span>}
        </span>
        <span className="bots-strat__line">{info.line}</span>
        <span className="bots-strat__stats">
          <span className="bots-stat--min">Min balance <b>{fmtUsd(minBalanceUsd(s, lev), 2)}</b></span>
          <span className="bots-stat--cost"><b>{fmtUsd(cost.fees / 100, 2)}</b> cost per $10k</span>
          {live && live.runs > 0 && <span className="bots-stat--live"><b>{fmtTraded(live.traded)}</b> traded · {live.runs} {live.runs === 1 ? 'run' : 'runs'}</span>}
          <SafeChip />
        </span>
      </button>
    );
  };
  return (
    <div className={`bots-strats${compact ? ' is-compact' : ''}`}>
      {MAIN_STRATEGIES.map(card)}
      <details className="bots-advanced">
        <summary>Advanced <small>the Binance-led maker</small></summary>
        {STRATEGIES.filter((s) => !MAIN_STRATEGIES.includes(s)).map(card)}
      </details>
    </div>
  );
}

/** What the bot will do, in one sentence. */
export function describe(d: BotDraft, range: { low: number; high: number } | null): string {
  const m = d.symbol;
  const stop = [d.maxLossUsd !== null ? `stops at a loss of ${fmtUsd(d.maxLossUsd, 0)}` : null, d.volumeTargetUsd !== null ? `stops after ${fmtUsd(d.volumeTargetUsd, 0)} traded` : null].filter(Boolean).join(' or ');
  if (d.strategy === 'maker') return `Quotes ${fmtUsd(d.orderUsd, 0)} on each side of ${m} at the best price, holds at most ${fmtUsd(d.maxInventoryUsd, 0)} either way${stop ? ` and ${stop}` : ''}.`;
  if (d.strategy === 'lead') {
    const where = d.refBps > 0 ? `${d.refBps} bp from Binance's price` : `at the best price while it is at least ${d.pullBps} bp from Binance's`;
    return `Quotes ${fmtUsd(d.orderUsd, 0)} on each side of ${m} ${where}, holds at most ${fmtUsd(d.maxInventoryUsd, 0)} either way${stop ? ` and ${stop}` : ''}.`;
  }
  return `Rests ${fmtUsd(d.orderUsd, 0)} orders on ${d.levels} levels of ${m} between ${range ? `${fmtUsd(range.low)} and ${fmtUsd(range.high)}` : 'two prices'}${stop ? ` and ${stop}` : ''}.`;
}

export function BotForm({ open, onClose, strategy: initial, editing, liveAllowed, botFeeTenths, onStart, onSave, setupWhy, onSetup, onArmStart, stats }: {
  open: boolean;
  onClose: () => void;
  /** The strategy to open on; null: choose one first. */
  strategy: Strategy | null;
  /** A running bot to change (Edit), or null to create one. */
  editing: AlgoView | null;
  /** Real orders may start for this wallet (liveAlgos.ts). */
  liveAllowed: boolean;
  botFeeTenths: number;
  onStart: (spec: Record<string, unknown>) => Promise<void>;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
  /** The step of the executor setup still missing, in words, for practice or live. */
  setupWhy: (paper: boolean) => string | null;
  onSetup: (paper: boolean) => void;
  /**
   * "Set up and start" pressed with the setup unfinished: the spec waits while the guided setup runs, and
   * the bot starts the moment the last step lands (one walk through the wallet).
   */
  onArmStart?: (spec: Record<string, unknown>, paper: boolean) => void;
  /** What the user's own bots did on each strategy (traded, runs), for the chooser's stats row. */
  stats?: StrategyLiveStats;
}) {
  const before = useMemo(() => (editing ? draftOfSpec(editing.algo.spec) : null), [editing]);
  const [strategy, setStrategy] = useState<Strategy | null>(initial);
  const [d, setD] = useState<BotDraft>(() => before ?? draftFor(initial ?? 'maker'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setStrategy(editing ? before!.strategy : initial);
    setD(before ?? draftFor(initial ?? 'maker'));
    setError(null);
  }, [open, initial, editing, before]);

  const { byName } = useSymbols('perps');
  const sym = byName.get(d.symbol);
  const market: MarketInfo | null = sym ? marketOf(sym) : null;
  const hist = useHistory(open && strategy ? d.symbol : null, open, 10);
  const mark = hist?.length ? hist[hist.length - 1]!.p : null;
  const range = d.strategy === 'grid' ? gridRange(d, mark) : null;
  const cost = costPerMillion(d, market, mark, botFeeTenths);
  /** The leverage the min balance is read as margin at: SoDEX's own on this market, else the default. */
  const lev = market?.initLeverage ?? null;
  const preset = presetOf(d);
  // Where a volume maker costs least now (one shared tickers poll): the markets whose spread pays for the fees.
  const tickers = useTickers('perps', { enabled: open && isMaker(d.strategy) && !editing, pollMs: 30_000 });
  const cheapest = useMemo(
    () => cheapestMakerMarkets(tickers.data?.tickers ?? [], (n) => { const t = Number(byName.get(n)?.tickSize); return t > 0 ? t : null; }, { botFeeTenths, limit: 4 }),
    [tickers.data, byName, botFeeTenths],
  );
  const spreadNow = (tickers.data?.tickers ?? []).find((t) => t.symbol === d.symbol);
  const set = (p: Partial<BotDraft>) => setD((x) => ({ ...x, ...p }));

  // The spec the wallet will sign, checked as the executor checks it: the parser, then SoDEX's sizes at the mark.
  const check = useMemo(() => {
    if (editing) return { errors: [] as string[] };
    try {
      const spec = parseAlgoSpec(specOf(d, mark));
      if (!market) return { errors: [] };
      return { errors: checkSizes(spec, market, { price: mark, seed: 1, now: Date.now() }).errors };
    } catch (e) {
      return { errors: [e instanceof Error ? e.message : String(e)] };
    }
  }, [d, mark, market, editing]);

  const paper = editing ? editing.algo.spec.paper : !liveAllowed || d.paper;
  const why = setupWhy(paper);
  const patch = before ? patchOf(before, d) : null;
  // A missing setup step no longer blocks the button: it arms the bot, and the guided setup takes over.
  const can = editing ? !!patch && Object.keys(patch).length > 0 : !check.errors.length && (d.strategy !== 'grid' || !!range);
  const locked = !!editing;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (editing) await onSave(patch!);
      else {
        const spec = specOf({ ...d, paper }, mark);
        // The setup still misses a step: arm the bot and let the guided setup finish first. The form
        // stays open behind the sheet; BotsPage starts the armed bot when the setup lands.
        if (why) {
          if (onArmStart) { onArmStart(spec, paper); return; }
          onSetup(paper);
          return;
        }
        await onStart(spec);
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const title = editing ? `Edit ${STRATEGY_INFO[d.strategy].name.toLowerCase()}` : strategy ? `New ${STRATEGY_INFO[strategy].name.toLowerCase()}` : 'New bot';

  let body: ReactNode;
  if (!strategy) {
    body = (
      <>
        <p className="bots-sub">Pick a strategy. Every one rests its orders on the book, so you pay the maker fee and never the spread.</p>
        <StrategyCards compact leverage={lev} stats={stats} onPick={(s) => { setStrategy(s); setD(draftFor(s, 'balanced', d.symbol)); }} />
      </>
    );
  } else {
    const info = STRATEGY_INFO[d.strategy];
    body = (
      <>
        <div className="bots-formhead">
          <BotIcon strategy={d.strategy} size={22} />
          <span>
            <b>{info.name}</b>
            <small>{info.line}</small>
          </span>
          <SafeChip />
          {!editing && <button type="button" className="bots-link" onClick={() => setStrategy(null)}>Change</button>}
        </div>

        <DlgSection label="Market">
          <DlgRow title="Market" line={locked ? 'A running bot keeps its market.' : info.best}>
            {locked ? <span className="bots-fixed">{d.symbol}</span> : <MarketSelect value={d.symbol} onChange={(v) => set({ symbol: v, low: null, high: null })} compact />}
          </DlgRow>
          {!locked && isMaker(d.strategy) && cheapest.length > 0 && (
            <DlgRow title="Lowest cost now" line="Markets whose spread pays for the fees: quoting one tick inside it earns most of the spread on every round trip. Per $10k, before price moves." stack>
              <DlgSeg
                label="Lowest cost now"
                value={d.symbol}
                options={cheapest.map((c) => ({
                  value: c.symbol,
                  label: <span className="bots-cheap"><b>{c.symbol.replace(/-USD$/, '')}</b><small>{c.costPerMillion < 0 ? `earns ${fmtUsd(-c.costPerMillion / 100, 2)}` : fmtUsd(c.costPerMillion / 100, 2)}</small></span>,
                  title: `${c.symbol}: spread ${c.spreadBps.toFixed(1)} bp, 24 h volume ${fmtUsd(c.volumeUsd, 0)}, cost per $10k`,
                }))}
                onChange={(v) => set({ symbol: v, low: null, high: null })}
              />
              {spreadNow && <span className="oe-hint">Spread on {d.symbol} now: {(((Number(spreadNow.askPx) - Number(spreadNow.bidPx)) / ((Number(spreadNow.askPx) + Number(spreadNow.bidPx)) / 2)) * 10_000).toFixed(1)} bp.</span>}
            </DlgRow>
          )}
          {!locked && (
            <DlgRow title="Preset" line={preset ? 'Change any setting below to make it your own.' : 'Your own settings.'}>
              <DlgSeg<PresetId | 'custom'>
                label="Preset"
                value={preset ?? 'custom'}
                options={[
                  { value: 'steady' as PresetId | 'custom', label: PRESET_NAMES.steady },
                  { value: 'balanced' as PresetId | 'custom', label: <>{PRESET_NAMES.balanced} <span className="bots-tag">Main</span></> },
                  ...(preset === 'active' ? [{ value: 'active' as const, label: PRESET_NAMES.active }] : []),
                  ...(preset ? [] : [{ value: 'custom' as const, label: 'Custom' }]),
                ]}
                onChange={(p) => p !== 'custom' && set({ ...PRESET_VALUES[d.strategy][p], low: null, high: null })}
              />
              {preset !== 'active' && (
                <details className="bots-advanced bots-advanced--preset">
                  <summary>Advanced</summary>
                  <button type="button" className="pf-ctl" onClick={() => set({ ...PRESET_VALUES[d.strategy].active, low: null, high: null })}>Active</button>
                </details>
              )}
            </DlgRow>
          )}
        </DlgSection>

        <DlgSection label="How it trades">
          {d.strategy === 'lead' && (
            <>
              <DlgRow title="Order size" line="Each buy and each sell it keeps resting." stack>
                <NumField label="Each side" value={d.orderUsd} onChange={(v) => v !== null && set({ orderUsd: v })} unit="USD" />
              </DlgRow>
              <DlgRow title="Inventory cap" line="The most it holds either way. At the cap it only unwinds." stack>
                <NumField label="Up to" value={d.maxInventoryUsd} onChange={(v) => v !== null && set({ maxInventoryUsd: v })} unit="USD" />
              </DlgRow>
              <DlgRow title="Pull distance" line="A quote that would add to what it holds is pulled, and not placed, while Binance's price is within this many bp of it: the move that is about to reach it on SoDEX. Higher: fewer fills, fewer bad ones." stack>
                <NumField label="Within" value={d.pullBps} onChange={(v) => set({ pullBps: Math.max(0, Math.min(20, v ?? 0)) })} unit="bp" />
              </DlgRow>
              <DlgRow title="Distance from Binance" line="0: rests at SoDEX's best price while that is far enough from Binance's. Above 0: rests this far from Binance's price instead, inside a wide spread or behind the best price. What it holds unwinds at a quarter of it." stack>
                <NumField label="At" value={d.refBps} onChange={(v) => set({ refBps: Math.max(0, Math.min(50, v ?? 0)) })} unit="bp" />
              </DlgRow>
              <DlgRow title="Unwind first" line="While it holds, the side that would add more steps back this many ticks at the cap." stack>
                <NumField label="Skew" value={d.skewTicks} onChange={(v) => v !== null && set({ skewTicks: Math.round(v) })} unit="ticks" />
              </DlgRow>
              <DlgRow title="Follow the price" line="Moves a quote once the best price is this far away, at most every few seconds. Binance moves pull at once, whatever this says." stack>
                <div className="bots-pair">
                  <NumField label="After" value={d.chaseTicks} onChange={(v) => v !== null && set({ chaseTicks: Math.max(1, Math.round(v)) })} unit="ticks" />
                  <NumField label="Every" value={d.minRepriceMs / 1000} onChange={(v) => v !== null && set({ minRepriceMs: Math.round(v * 1000) })} unit="s" />
                </div>
              </DlgRow>
            </>
          )}
          {d.strategy === 'maker' && (
            <>
              <DlgRow title="Order size" line="Each buy and each sell it keeps resting." stack>
                <NumField label="Each side" value={d.orderUsd} onChange={(v) => v !== null && set({ orderUsd: v })} unit="USD" />
              </DlgRow>
              <DlgRow title="Inventory cap" line="The most it holds either way. At the cap it only unwinds." stack>
                <NumField label="Up to" value={d.maxInventoryUsd} onChange={(v) => v !== null && set({ maxInventoryUsd: v })} unit="USD" />
              </DlgRow>
              <DlgRow title="Distance from the mid" line="Each quote rests at least this far from the mid. At 1.3 bp every round trip pays its own fees: fewer fills, lower cost. 0: at the best price." stack>
                <NumField label="At least" value={d.edgeBps} onChange={(v) => set({ edgeBps: v ?? 0 })} unit="bp" />
              </DlgRow>
              <DlgRow title="Keep queue place" line="Quotes the price moved away from stay resting, up to this many ticks back, while a new one joins the best price: when the price comes back they are near the front of the queue. 1: one quote, moved with the price." stack>
                <NumField label="Levels" value={d.ladder} onChange={(v) => set({ ladder: Math.max(1, Math.min(5, Math.round(v ?? 1))) })} />
              </DlgRow>
              <DlgRow title="Fast-move guard" line="While the price moved this many ticks in 2 seconds, the side it runs into waits (when it would add to what the bot holds). 0: off." stack>
                <NumField label="After" value={d.moveGuard} onChange={(v) => set({ moveGuard: Math.max(0, Math.round(v ?? 0)) })} unit="ticks" />
              </DlgRow>
              <DlgRow title="Thin-queue guard" line="The side that would add waits while the queue at its best price is under this share of both best prices: a thin queue is about to be traded through, and that fill is the price running against it. 0: off." stack>
                <NumField label="Under" value={Math.round(d.queueGuard * 100)} onChange={(v) => set({ queueGuard: Math.max(0, Math.min(50, v ?? 0)) / 100 })} unit="%" />
              </DlgRow>
              <DlgRow title="Unwind first" line="While it holds, the side that would add more steps back this many ticks at the cap." stack>
                <NumField label="Skew" value={d.skewTicks} onChange={(v) => v !== null && set({ skewTicks: Math.round(v) })} unit="ticks" />
              </DlgRow>
              <DlgRow title="Follow the price" line="Moves a quote once the best price is this far away, at most every few seconds." stack>
                <div className="bots-pair">
                  <NumField label="After" value={d.chaseTicks} onChange={(v) => v !== null && set({ chaseTicks: Math.max(1, Math.round(v)) })} unit="ticks" />
                  <NumField label="Every" value={d.minRepriceMs / 1000} onChange={(v) => v !== null && set({ minRepriceMs: Math.round(v * 1000) })} unit="s" />
                </div>
              </DlgRow>
            </>
          )}
          {d.strategy === 'grid' && (
            <>
              <DlgRow title="Range" line={locked ? 'A running grid keeps its range.' : `±${(d.rangePct * 100).toFixed(1)}% around the price now${mark ? ` (${fmtUsd(mark)})` : ''}, or your own prices.`} stack>
                <div className="bots-pair">
                  <NumField label="Low" value={range?.low ?? null} disabled={locked} onChange={(v) => set({ low: v, high: d.high ?? range?.high ?? null })} unit="USD" />
                  <NumField label="High" value={range?.high ?? null} disabled={locked} onChange={(v) => set({ high: v, low: d.low ?? range?.low ?? null })} unit="USD" />
                </div>
              </DlgRow>
              <DlgRow title="Levels" line="More levels: smaller steps, more round trips." stack>
                <NumField label="Levels" value={d.levels} disabled={locked} onChange={(v) => v !== null && set({ levels: Math.round(v) })} />
              </DlgRow>
              <DlgRow title="Order size" line="Each level's order." stack>
                <NumField label="Each level" value={d.orderUsd} onChange={(v) => v !== null && set({ orderUsd: v })} unit="USD" />
              </DlgRow>
              <DlgRow title="Out of the range" line="Keep its orders and wait for the price to come back, or stop.">
                <DlgSeg label="Out of the range" value={d.outOfRange} options={[{ value: 'wait', label: 'Wait' }, { value: 'stop', label: 'Stop' }]} onChange={(v) => set({ outOfRange: v })} />
              </DlgRow>
            </>
          )}
        </DlgSection>

        <DlgSection label="Limits">
            <DlgRow title="Loss limit" line="Stops once its net PnL, after every fee, is this far below zero." stack>
              <NumField label="Stop at" value={d.maxLossUsd} optional onChange={(v) => set({ maxLossUsd: v })} unit="USD" />
            </DlgRow>
            <DlgRow title="Volume target" line="Stops once it traded this much. Empty: runs until you stop it." stack>
              <NumField label="Stop after" value={d.volumeTargetUsd} optional onChange={(v) => set({ volumeTargetUsd: v })} unit="USD" />
            </DlgRow>
            <DlgRow title="When it stops" line="Close what it holds (resting first, a capped taker after a minute), or keep it.">
              <DlgSeg label="When it stops" value={d.onStop} options={[{ value: 'close', label: 'Close' }, { value: 'keep', label: 'Keep' }]} onChange={(v) => set({ onStop: v })} />
            </DlgRow>
          </DlgSection>

        <DlgSection label="Run">
          <DlgRow title="Name" line="Optional." stack>
            <div className="oe-inputrow algo-in">
              <input className="oe-input bots-name" maxLength={40} placeholder={info.name} value={d.label} onChange={(e) => set({ label: e.target.value })} aria-label="Name" />
            </div>
          </DlgRow>
          {!editing && (
            <DlgRow
              title="Practice"
              line={liveAllowed ? 'Runs against the real book and sends nothing. Turn off to trade with real orders.' : 'Live bots open soon. A practice bot runs against the real book and sends nothing.'}
            >
              <DlgSwitch on={paper} disabled={!liveAllowed} onChange={(on) => set({ paper: on })} label="Practice" />
            </DlgRow>
          )}
        </DlgSection>

        <div className="bots-cost" aria-label="What it costs per $10k traded">
          <div className="bots-cost__row"><span>Min balance</span><span>{fmtUsd(minBalanceUsd(d.strategy, lev, Number(market?.minNotional ?? 10) || 10), 2)} <small>margin at {lev ?? DEFAULT_BOT_LEVERAGE}x, the least it starts on</small></span></div>
          <div className="bots-cost__row is-total"><span>Cost per $10k traded{cost.edge !== null ? ', before price moves' : ', before price moves and spread earned'}</span><span className={cost.net < 0 ? 'pos' : ''}>{cost.net < 0 ? `earns ${fmtUsd(-cost.net / 100, 2)}` : fmtUsd(cost.net / 100, 2)}</span></div>
        </div>

        <p className="bots-summary">{describe(d, range)}</p>
        {check.errors.map((e) => <p key={e} className="fx-note fx-note--err" role="alert">{e}</p>)}
        {why && (
          <p className="fx-note">
            {why} <button type="button" className="bots-link" onClick={() => onSetup(paper)}>Set up</button>
          </p>
        )}
        {error && <p className="fx-note fx-note--err" role="alert">{error}</p>}
      </>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="md"
      className="fx bots-form"
      dismissOnBackdrop={!busy}
      footer={
        <DlgFoot left={strategy && !editing ? <span className="bots-foot-note">{why ? 'Your wallet walks through the setup, then the bot starts. Stop it any time.' : 'One wallet signature. Stop it any time.'}</span> : undefined}>
          <button type="button" className="dlg-btn" disabled={busy} onClick={onClose}>Cancel</button>
          {strategy && (
            <button type="button" className="dlg-btn is-go" disabled={!can || busy} onClick={() => void submit()}>
              {busy ? (editing ? 'Saving…' : 'Starting…') : editing ? 'Save changes' : why ? 'Set up and start' : paper ? 'Start practice bot' : 'Start bot'}
            </button>
          )}
        </DlgFoot>
      }
    >
      <div className="dlg bots-dlg">{body}</div>
    </Modal>
  );
}

