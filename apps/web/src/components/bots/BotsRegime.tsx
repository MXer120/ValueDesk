/**
 * Bots > Explore: the market conditions board (owner 2026-11-09: "a market board made out of 1002 share and volatility,
 * per coin selectable or all"). Hour by hour over the last 7 days, from the market's own trades (server
 * flow/botMarkets.ts botRegime): the share of the traded volume uninformed flow took (cheap for makers to fill), the
 * share informed flow took (it picks off quotes, about 1 bp a fill), and how far the price moved. A maker's cost follows
 * these two more than any setting: on 2026-11-09 uninformed flow stopped and every maker on SoDEX paid ~$220+ per $1M.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DASH, fmtUsd } from '../../format';
import { useBotRegime, type BotWindow, type RegimeHour } from '../../bots/data';
import { WINDOW_H } from './BotsMarketMap';
import { FxSelect, type FxOption } from '../funds/ui';
import { TAKER_COLORS } from './BotNewPage';
import { niceScale, smoothPath } from './LatencyChart';
import { EmptyState, Button, Panel, Segmented, Shell, ShellHeader, Skeleton, StatCard } from './kit/kit';

const ALL = 'ALL';
const pct = (x: number | null) => (x === null ? DASH : x > 0 && x < 0.005 ? "<1%" : `${Math.round(x * 100)}%`);
/**
 * Uninformed: 1002 and the other takers classed uninformed; informed: 23342 and those classed informed (server
 * takerClass.ts: what each costs the makers it fills, 30 s on). What neither covers is unidentified.
 */
type Kind = 'uni' | 'inf' | 't1002Usd' | 't23342Usd';
const usdOf = (h: RegimeHour, k: Kind): number => (k === 'uni' ? h.t1002Usd + (h.tUniUsd ?? 0) : k === 'inf' ? h.t23342Usd + (h.tInfUsd ?? 0) : h[k]);
const shareOf = (h: RegimeHour, k: Kind) => (h.volumeUsd && h.volumeUsd > 0 ? usdOf(h, k) / h.volumeUsd : null);

/** Volume-weighted share over some hours (null when nothing traded). */
function share(hs: readonly RegimeHour[], k: Kind): number | null {
  let v = 0, x = 0;
  for (const h of hs) if (h.volumeUsd) { v += h.volumeUsd; x += usdOf(h, k); }
  return v > 0 ? x / v : null;
}
function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q);
  return a.length % 2 ? a[(a.length - 1) >> 1]! : (a[a.length / 2 - 1]! + a[a.length / 2]!) / 2;
}

/**
 * What the window means for a market maker. Good: uninformed flow took 40%+ and the volatility is at most 1.5x the
 * typical hour's (7 days); poor: under 10% uninformed or over twice the typical volatility; mixed otherwise.
 */
export function conditionOf(bs: readonly RegimeHour[], typicalBps: number | null, words = 'this window'): { label: string; tone: 'positive' | 'warning' | 'negative' | undefined; why: string } {
  const u = share(bs, 'uni');
  const vol = bs.length ? bs.reduce((a, h) => a + h.volBps, 0) / bs.length : null;
  if (u === null || vol === null) return { label: DASH, tone: undefined, why: `No trades, ${words}` };
  const rel = typicalBps && typicalBps > 0 ? vol / typicalBps : 1;
  if (u >= 0.4 && rel <= 1.5) return { label: 'Good', tone: 'positive', why: 'Uninformed flow, calm price' };
  if (u < 0.1) return { label: 'Poor', tone: 'negative', why: 'Little uninformed flow' };
  if (rel > 2) return { label: 'Poor', tone: 'negative', why: `Volatility ${rel.toFixed(1)}x usual` };
  return { label: 'Mixed', tone: 'warning', why: 'Some uninformed flow' };
}

const H_FLOW = 128, H_GAP = 38, H_MOVE = 56, PAD = { l: 2, r: 46, t: 10, b: 24 };

/**
 * Two lanes over the same buckets. Top: what share of the bucket's traded volume each kind of flow took, stacked from the
 * floor (uninformed, then informed; the rest is everyone else), 0-100% on the right. Bottom: the volatility (bp/h),
 * a smooth line over a soft area, its own scale. Hours the recorder does not hold whole are hatched (as the latency
 * chart's stretches without orders). Point at or tap a bucket: a column and a card with its figures.
 */
/** Where the time axis is marked per window (minutes of the viewer's own clock) and how a mark reads. */
const TICK_MIN: Record<BotWindow, number> = { '1h': 15, '6h': 60, '24h': 360, '7d': 1440 };

/** A moment drawn on the chart (a bot's start and stop): a dashed line through both lanes and its label. */
export interface RegimeMark { t: number; label: string }

function Chart({ hours, win, stepMs, marks = [] }: { hours: readonly RegimeHour[]; win: BotWindow; stepMs: number; marks?: readonly RegimeMark[] }) {
  const [at, setAt] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  // Measured before the first paint, so the first frame is never drawn at the default width (wider than a phone).
  useLayoutEffect(() => { const el = wrap.current; if (el && el.clientWidth > 0) setW(Math.max(240, el.clientWidth)); }, []);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const grouped = useMemo(() => {
    if (w >= 500 || hours.length <= 96) return { rows: hours, effStepMs: stepMs };
    const bucket = 4;
    const rows: RegimeHour[] = [];
    for (let i = 0; i < hours.length; i += bucket) {
      const slice = hours.slice(i, i + bucket);
      const valid = slice.filter((h) => h.volumeUsd !== null);
      if (!valid.length) {
        rows.push({ ...slice[0]!, volumeUsd: null, volBps: slice.reduce((a, h) => a + h.volBps, 0) / slice.length });
        continue;
      }
      const volSum = valid.reduce((a, h) => a + (h.volumeUsd ?? 0), 0);
      const sum = (f: (h: RegimeHour) => number) => valid.reduce((a, h) => a + f(h), 0);
      const avgVolBps = volSum > 0
        ? valid.reduce((a, h) => a + h.volBps * (h.volumeUsd ?? 0), 0) / volSum
        : valid.reduce((a, h) => a + h.volBps, 0) / valid.length;
      rows.push({
        t: slice[0]!.t,
        volumeUsd: volSum,
        t1002Usd: sum((h) => h.t1002Usd),
        t23342Usd: sum((h) => h.t23342Usd),
        tUniUsd: valid.some((h) => h.tUniUsd !== undefined) ? sum((h) => h.tUniUsd ?? 0) : undefined,
        tInfUsd: valid.some((h) => h.tInfUsd !== undefined) ? sum((h) => h.tInfUsd ?? 0) : undefined,
        volBps: avgVolBps,
      });
    }
    return { rows, effStepMs: stepMs * bucket };
  }, [hours, w, stepMs]);
  const shownHours = grouped.rows;
  const effStepMs = grouped.effStepMs;
  const n = shownHours.length;
  const H = PAD.t + H_FLOW + H_GAP + H_MOVE + PAD.b;
  const plotW = w - PAD.l - PAD.r;
  const step = plotW / Math.max(1, n);
  const bw = Math.max(1, step - (step > 5 ? 1.5 : step > 3 ? 1 : 0.4));
  const x0 = (i: number) => PAD.l + i * step;
  const flowY = (v: number) => PAD.t + (1 - v) * H_FLOW;
  const moveTop = PAD.t + H_FLOW + H_GAP;
  const scale = niceScale(Math.max(10, ...shownHours.map((h) => h.volBps)) * 1.1);
  const moveY = (v: number) => moveTop + (1 - Math.min(v, scale.top) / scale.top) * H_MOVE;
  const movePts = shownHours.map((h, i) => [x0(i) + step / 2, moveY(h.volBps)] as [number, number]);
  const moveLine = smoothPath(movePts);
  const moveArea = movePts.length ? `${moveLine}L${movePts[movePts.length - 1]![0].toFixed(1)} ${moveTop + H_MOVE}L${movePts[0]![0].toFixed(1)} ${moveTop + H_MOVE}Z` : '';
  // Time marks on the viewer's own clock (days for 7 d, 6 h for 24 h, hours for 6 h, quarters for 1 h); a midnight
  // reads as its day. On a narrow chart every other one is labelled.
  const days = useMemo(() => shownHours.map((h, i) => ({ i, d: new Date(h.t) })).filter(({ d }) => (d.getHours() * 60 + d.getMinutes()) % TICK_MIN[win] === 0), [shownHours, win]);
  const everyDay = plotW / Math.max(1, days.length) > 70;
  const tickWords = (d: Date) => (win === '7d' || (d.getHours() === 0 && d.getMinutes() === 0)
    ? d.toLocaleDateString([], { weekday: 'short', day: 'numeric' })
    : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    if (!n) return;
    const i = Math.floor((e.clientX - r.left - PAD.l) / step);
    setAt(i < 0 || i >= n ? null : i);
  };
  const h = at === null ? null : shownHours[at] ?? null;
  const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const when = (t: number) => `${new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}, ${hm(t)}${effStepMs !== 3_600_000 ? `–${hm(t + effStepMs)}` : ''}`;
  const tipLeft = h && at !== null ? Math.min(Math.max(x0(at) + step / 2, 110), w - 110) : 0;
  return (
    <div className="bots-rg" ref={wrap}>
      <div className="bots-rg__head">
        <span className="bots-rg__lane">Who took the volume</span>
      </div>
      <div className="bots-rg__plot">
        <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} className="bots-rg__svg" role="img"
          aria-label="Share of traded volume taken by uninformed and informed flow, and how far the price moved, per hour over 7 days"
          onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)}>
          <defs>
            <linearGradient id="bots-rg-u" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--pos)" stopOpacity="0.95" />
              <stop offset="1" stopColor="var(--pos)" stopOpacity="0.6" />
            </linearGradient>
            <linearGradient id="bots-rg-f" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--neg)" stopOpacity="0.95" />
              <stop offset="1" stopColor="var(--neg)" stopOpacity="0.65" />
            </linearGradient>
            <linearGradient id="bots-rg-m" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--warn)" stopOpacity="0.32" />
              <stop offset="1" stopColor="var(--warn)" stopOpacity="0.02" />
            </linearGradient>
            <pattern id="bots-rg-idle" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="rgb(var(--ink) / 0.025)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="rgb(var(--ink) / 0.08)" strokeWidth="2" />
            </pattern>
          </defs>
          {[0, 0.5, 1].map((v) => (
            <g key={`f${v}`}>
              <line x1={PAD.l} x2={w - PAD.r} y1={flowY(v)} y2={flowY(v)} className={v === 0 ? 'bots-rg__base' : 'bots-rg__grid'} />
              <text x={w - PAD.r + 8} y={flowY(v) + 3.5} className="bots-rg__ax">{Math.round(v * 100)}%</text>
            </g>
          ))}
          {shownHours.map((x, i) => {
            const u = shareOf(x, 'uni'), f = shareOf(x, 'inf');
            if (u === null || f === null) return <rect key={x.t} x={x0(i)} y={PAD.t} width={step} height={H_FLOW} fill="url(#bots-rg-idle)" />;
            const rx = Math.min(1.5, bw / 3);
            return (
              <g key={x.t} opacity={at === null || at === i ? 1 : 0.55}>
                <rect x={x0(i)} y={flowY(1)} width={bw} height={H_FLOW} rx={rx} className="bots-rg__rest" />
                {u > 0 && <rect x={x0(i)} y={flowY(u)} width={bw} height={u * H_FLOW} rx={rx} fill="url(#bots-rg-u)" />}
                {f > 0 && <rect x={x0(i)} y={flowY(u + f)} width={bw} height={f * H_FLOW} rx={rx} fill="url(#bots-rg-f)" />}
              </g>
            );
          })}
          <text x={PAD.l} y={moveTop - 14} className="bots-rg__lanet">Volatility <tspan className="bots-rg__unit">bp/h</tspan></text>
          {[0, scale.top / 2, scale.top].map((v) => (
            <g key={`m${v}`}>
              <line x1={PAD.l} x2={w - PAD.r} y1={moveY(v)} y2={moveY(v)} className={v === 0 ? 'bots-rg__base' : 'bots-rg__grid'} />
              <text x={w - PAD.r + 8} y={moveY(v) + 3.5} className="bots-rg__ax">{Math.round(v)}</text>
            </g>
          ))}
          <path d={moveArea} fill="url(#bots-rg-m)" />
          <path d={moveLine} className="bots-rg__move" />
          {days.map(({ i, d }, k) => (
            <g key={i}>
              <line x1={x0(i)} x2={x0(i)} y1={PAD.t} y2={moveTop + H_MOVE} className="bots-rg__day" />
              {(everyDay || k % 2 === 0) && <text x={x0(i) + 4} y={H - 6} className="bots-rg__ax">{tickWords(d)}</text>}
            </g>
          ))}
          {marks.map((mk) => {
            const t0 = shownHours[0]?.t, t1 = (shownHours[n - 1]?.t ?? 0) + effStepMs;
            if (t0 === undefined || mk.t < t0 || mk.t > t1) return null;
            const x = PAD.l + ((mk.t - t0) / (t1 - t0)) * plotW;
            return (
              <g key={`${mk.label}${mk.t}`} pointerEvents="none">
                <line x1={x} x2={x} y1={PAD.t} y2={moveTop + H_MOVE} className="bots-rg__mark" />
                <text x={Math.min(x + 4, w - PAD.r - 60)} y={PAD.t + 10} className="bots-rg__markt">{mk.label}</text>
              </g>
            );
          })}
          {h && at !== null && (
            <g pointerEvents="none">
              <rect x={x0(at) - 1} y={PAD.t - 2} width={step + 2} height={moveTop + H_MOVE - PAD.t + 2} rx={3} className="bots-rg__cur" />
              <circle cx={x0(at) + step / 2} cy={moveY(h.volBps)} r={3.5} className="bots-rg__dot" />
            </g>
          )}
        </svg>
        {h && (
          <div className="bots-rg__tip" style={{ left: tipLeft }}>
            <b>{when(h.t)}</b>
            {h.volumeUsd === null ? <span className="dim">Not fully recorded</span> : (
              <>
                <span><i style={{ background: TAKER_COLORS.patient }} />Uninformed<b>{pct(shareOf(h, 'uni'))}</b></span>
                <span><i style={{ background: TAKER_COLORS.fast }} />Informed<b>{pct(shareOf(h, 'inf'))}</b></span>
                <span><i className="is-rest" />Unidentified<b>{pct(Math.max(0, 1 - (shareOf(h, 'uni') ?? 0) - (shareOf(h, 'inf') ?? 0)))}</b></span>
                <span><i className="is-move" />Volatility<b>{Math.round(h.volBps)} bp/h</b></span>
                <span className="dim">Traded<b>{fmtUsd(h.volumeUsd, 0)}</b></span>
              </>
            )}
          </div>
        )}
      </div>
      <div className="bots-rg__key">
        <span><i style={{ background: TAKER_COLORS.patient }} />Uninformed flow</span>
        <span><i style={{ background: TAKER_COLORS.fast }} />Informed flow</span>
        <span><i className="is-rest" />Unidentified</span>
        <span><i className="is-move" />Volatility</span>
        <span><i className="is-gap" />Not recorded</span>
      </div>
    </div>
  );
}

const WIN_WORDS: Record<BotWindow, string> = { '1h': 'last hour', '6h': 'last 6 hours', '24h': 'last 24 hours', '7d': 'last 7 days' };
const STEP_WORDS = (ms: number) => (ms >= 3_600_000 ? 'hour' : `${Math.round(ms / 60_000)} min`);

/**
 * `symbol`: one market only (a bot's page: no market dropdown). `initialWindow`: the window it opens on. `marks`: moments
 * drawn on the chart (the bot's start and stop). `title` / `subtitle`: a bot's page says whose market it is.
 */
export function MarketConditions({ symbol, initialWindow = '24h', marks, title = 'Market conditions', subtitle }: { symbol?: string; initialWindow?: BotWindow; marks?: readonly RegimeMark[]; title?: string; subtitle?: string } = {}) {
  const [symPicked, setSym] = useState<string>(ALL);
  const sym = symbol ?? symPicked;
  const [win, setWin] = useState<BotWindow>(initialWindow);
  const r = useBotRegime(sym, win);
  // The answer for the market and window picked; while a new pick loads, the last one that matched stays on screen
  // (dimmed), so a change never blanks the board to a skeleton and back (owner 2026-11-10: "it flickers").
  const fits = (x: typeof r.data, s: string, w: BotWindow) => !!x && x.symbol.toUpperCase() === s.toUpperCase() && (x.window === undefined || x.window === w);
  const kept = useRef<{ d: NonNullable<typeof r.data>; win: BotWindow } | null>(null);
  if (r.data && fits(r.data, sym, win)) kept.current = { d: r.data, win };
  const stale = !fits(r.data, sym, win) && !!kept.current;
  const d = kept.current?.d ?? null;
  const shownWin = kept.current?.win ?? win;
  const options: FxOption[] = useMemo(() => [{ value: ALL, label: 'All markets', icon: undefined }, ...(d?.markets ?? []).map((m) => ({ value: m, label: m.replace(/-USD$/i, ''), icon: m.replace(/-USD$/i, '') }))], [d?.markets]);
  // A server from before the windows answers 7 days by the hour to every window: cut it to the window here.
  const legacy = !!d && d.window === undefined;
  const stepMs = d?.stepMs ?? 3_600_000;
  const hours = useMemo(() => {
    if (!d) return [];
    if (!legacy) return d.hours;
    const from = (d.hours[d.hours.length - 1]?.t ?? 0) - (WINDOW_H[shownWin] - 1) * 3_600_000;
    return d.hours.filter((h) => h.t >= from);
  }, [d, shownWin, legacy]);
  const held = hours.filter((h) => h.volumeUsd !== null);
  const last = held.slice(-1);
  const vol = held.length ? held.reduce((a, h) => a + h.volBps * (h.volumeUsd ?? 0), 0) / Math.max(1, held.reduce((a, h) => a + (h.volumeUsd ?? 0), 0)) : null;
  const typical = d?.typicalVolBps ?? median(held.map((h) => h.volBps));
  const cond = conditionOf(held, typical, WIN_WORDS[shownWin]);
  const loading = !d;
  const lastWords = `Latest ${STEP_WORDS(legacy ? 3_600_000 : stepMs)}`;
  return (
    <Shell className="bots-regime">
      <ShellHeader
        icon="pulse"
        title={title}
        subtitle={subtitle ?? `Who takes makers' quotes and how volatile the price is, ${WIN_WORDS[win]}`}
        aside={
          <div className="bots-rg__ctl">
            {!symbol && <FxSelect value={sym} options={options} onChange={setSym} label="Market" searchable searchPlaceholder="Search markets" triggerClassName="bots-rg__pick" listMinWidth={220} listAlign="end" />}
            <Segmented value={win} label="Window" onChange={setWin} options={[{ value: '1h', label: '1h' }, { value: '6h', label: '6h' }, { value: '24h', label: '24h' }, { value: '7d', label: '7d' }]} />
          </div>
        }
      />
      <div className={`bots-kpigrid is-4 bots-rg__kpis${stale ? ' is-stale' : ''}`} aria-busy={stale || undefined}>
        <StatCard index={0} label="Uninformed flow" value={pct(share(held, 'uni'))} valueTone={(share(held, 'uni') ?? 0) >= 0.4 ? 'positive' : undefined} hint={`${lastWords}: ${pct(share(last, 'uni'))}`} />
        <StatCard index={1} label="Informed flow" value={pct(share(held, 'inf'))} valueTone={(share(held, 'inf') ?? 0) >= 0.5 ? 'negative' : undefined} hint={`${lastWords}: ${pct(share(last, 'inf'))}`} />
        <StatCard index={2} label="Volatility" value={vol !== null ? `${Math.round(vol)} bp/h` : DASH} hint={typical !== null ? `Typical hour: ${Math.round(typical)} bp/h` : undefined} />
        <StatCard index={3} label="For market makers" value={cond.label} valueTone={cond.tone === 'warning' ? undefined : cond.tone} hint={cond.why} />
      </div>
      <Panel className={`bots-rg__panel${stale ? ' is-stale' : ''}`} aria-busy={stale || undefined}>
        {r.error && !d ? (
          <EmptyState compact tone="error" icon="warning" title="Conditions unavailable" description={`The data service did not answer (${r.error}).`} actions={<Button onClick={r.refresh}>Retry</Button>} />
        ) : loading ? (
          <Skeleton className="bots-rg__skel" />
        ) : !hours.length ? (
          <EmptyState compact icon="search" title="No trades recorded here" description="Pick another market, another window or All markets." />
        ) : legacy && shownWin !== '7d' && shownWin !== '24h' ? (
          <EmptyState compact icon="clock" title={`Not by the ${shownWin === '1h' ? 'minute' : 'quarter hour'} yet`} description="The data service still answers by the hour; this window fills in once it is updated." />
        ) : (
          <Chart hours={hours} win={shownWin} stepMs={legacy ? 3_600_000 : stepMs} marks={marks} />
        )}
      </Panel>
    </Shell>
  );
}
