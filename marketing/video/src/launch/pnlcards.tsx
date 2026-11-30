/**
 * PnL share cards, one design in four sizes: wide 1200x675 (X, Telegram, Discord), square 1080x1080, portrait
 * 1080x1350 (Instagram feed) and story 1080x1920. The same parts in the same order in every size: the name and what
 * this is on top, the subject, one big number, the other unit under it, a chart, the figures, a foot. Wide puts the
 * chart beside the number; the others stack it under.
 *
 * The figures are one panel the way the app shows facts (dialog.css .dlg-facts: a soft ink fill, small dim labels,
 * Asap values), not a box per number. A PnL chart starts at zero at the window's start: above it green, below it red.
 * The copy chart is the trader against my copy, the gap hatched. Bots chart volume with the cost in bp as a second
 * line by default, or their PnL.
 *
 * Kinds: trade, portfolio (the SoDEX account, as on the portfolio page), copy, bot (PnL chart) and botvol (volume +
 * cost chart). Each in a gain and a loss, led by dollars or by percent (botvol: volume or bp). Placeholder numbers.
 */
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { FONT_DISPLAY, FONT_NUM, FONT_TEXT, INK, MUTED, SIGNAL, URL, WHITE } from './brand';
import { Lockup } from './kit';

export type Ratio = 'wide' | 'square' | 'portrait' | 'story';
export type Kind = 'trade' | 'portfolio' | 'copy' | 'bot' | 'botvol';
export type Dir = 'up' | 'down';
export type Lead = 'usd' | 'pct';
export interface PnlProps { kind: Kind; dir: Dir; lead: Lead; [k: string]: unknown }

export const SIZES: Record<Ratio, [number, number]> = { wide: [1200, 675], square: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920] };

const RED = '#f0616d';
const DIM = '#7b7b7b';
const BLUE = '#7fb0ff';

type Chart = 'pnl' | 'copy' | 'volume';
interface Facts {
  label: string;
  when: string;
  title: string;
  over?: string;
  pills: Array<{ text: string; tone?: boolean }>;
  usd: string;
  pct: string;
  usdRest: string;
  pctRest: string;
  /** Labels over the big number, per lead (a volume, a cost). */
  usdLabel?: string;
  pctLabel?: string;
  /** Neutral big number: white, not green or red. */
  neutral?: boolean;
  facts: Array<[string, string]>;
  foot: string;
  chart: Chart;
  /** The second line's end value (the cost in bp) for the volume chart. */
  costEnd?: string;
}

const FACTS: Record<Kind, Record<Dir, Facts>> = {
  trade: {
    up: { label: 'Trade', when: '8 Nov 2026', title: 'BTC-USD', pills: [{ text: 'Long', tone: true }, { text: '20x' }], usd: '+$12,480.20', pct: '+184.6%', usdRest: 'return on margin', pctRest: 'PnL', facts: [['Entry', '94,210.5'], ['Exit', '102,905.0'], ['Held', '2d 6h'], ['Venue', 'SoDEX']], foot: 'Closed position · fees included', chart: 'pnl' },
    down: { label: 'Trade', when: '8 Nov 2026', title: 'ETH-USD', pills: [{ text: 'Short', tone: true }, { text: '10x' }], usd: '−$842.10', pct: '−12.4%', usdRest: 'return on margin', pctRest: 'PnL', facts: [['Entry', '3,412.6'], ['Exit', '3,455.1'], ['Held', '3h 12m'], ['Venue', 'SoDEX']], foot: 'Closed position · fees included', chart: 'pnl' },
  },
  portfolio: {
    up: { label: 'Portfolio', when: 'Last 30 days', title: 'SoDEX account', pills: [{ text: '30D' }], usd: '+$48,210', pct: '+21.4%', usdRest: 'on $225,300', pctRest: 'PnL', facts: [['Win rate', '61%'], ['Trades', '184'], ['Best day', '+$6,920'], ['Volume', '$3.82M']], foot: 'SoDEX · fees and funding included', chart: 'pnl' },
    down: { label: 'Portfolio', when: 'Last 30 days', title: 'SoDEX account', pills: [{ text: '30D' }], usd: '−$7,340', pct: '−6.8%', usdRest: 'on $108,200', pctRest: 'PnL', facts: [['Win rate', '44%'], ['Trades', '96'], ['Worst day', '−$2,110'], ['Volume', '$1.07M']], foot: 'SoDEX · fees and funding included', chart: 'pnl' },
  },
  copy: {
    up: { label: 'Copy trading', when: 'Since 12 Oct 2026', over: 'Copying', title: '0x7a3f…91c2', pills: [{ text: '1.5x' }], usd: '+$3,920', pct: '+39.2%', usdRest: 'my return', pctRest: 'my PnL', facts: [['Trades copied', '212'], ['Trader', '+46.1%'], ['Kept', '85%'], ['Venues', 'HL → SoDEX']], foot: 'My copy against the trader · fees included', chart: 'copy' },
    down: { label: 'Copy trading', when: 'Since 28 Oct 2026', over: 'Copying', title: '0x41bc…07ea', pills: [{ text: '1x' }], usd: '−$610', pct: '−8.3%', usdRest: 'my return', pctRest: 'my PnL', facts: [['Trades copied', '58'], ['Trader', '−7.1%'], ['Kept', '117%'], ['Venues', 'HL → SoDEX']], foot: 'My copy against the trader · fees included', chart: 'copy' },
  },
  bot: {
    up: { label: 'Bot', when: 'Running 6d 4h', title: 'Grid bot', pills: [{ text: 'ETH-USD' }], usd: '+$1,284', pct: '+8.6%', usdRest: 'on $15,000', pctRest: 'PnL', facts: [['Volume', '$2.14M'], ['Cost', '1.84 bp'], ['Fills', '3,412'], ['Maker share', '94%']], foot: 'Cost = fees per volume', chart: 'pnl' },
    down: { label: 'Bot', when: 'Running 2d 9h', title: 'Grid bot', pills: [{ text: 'SOL-USD' }], usd: '−$212', pct: '−1.4%', usdRest: 'on $15,000', pctRest: 'PnL', facts: [['Volume', '$640K'], ['Cost', '2.96 bp'], ['Fills', '1,108'], ['Maker share', '91%']], foot: 'Cost = fees per volume', chart: 'pnl' },
  },
  // the default bot card: volume as the line, the cost in bp as the second line
  botvol: {
    up: { label: 'Bot', when: '7 Nov 2026', title: 'Volume bot', pills: [{ text: 'ETH-USD' }], usdLabel: 'Volume', pctLabel: 'Cost', usd: '$62,923', pct: '1.60 bp', usdRest: 'cost', pctRest: 'volume', neutral: true, facts: [['Cost', '1.60 bp'], ['PnL', '−$10.09'], ['Trades', '92'], ['Maker share', '100%']], foot: 'Cost = fees and price PnL per volume', chart: 'volume', costEnd: '1.60 bp' },
    down: { label: 'Bot', when: 'Running 6d 4h', title: 'Grid bot', pills: [{ text: 'ETH-USD' }], usdLabel: 'Volume', pctLabel: 'Cost', usd: '$2.14M', pct: '1.84 bp', usdRest: 'cost', pctRest: 'volume', neutral: true, facts: [['Cost', '1.84 bp'], ['PnL', '+$1,284'], ['Fills', '3,412'], ['Maker share', '94%']], foot: 'Cost = fees per volume', chart: 'volume', costEnd: '1.84 bp' },
  },
};

/** A deterministic walk from zero. */
const walk = (n: number, drift: number, wobble: number, seed: number) => {
  const out: number[] = [0];
  let v = 0;
  for (let i = 1; i < n; i++) {
    v += drift + Math.sin(i * 0.9 + seed) * wobble + Math.sin(i * 0.37 + seed * 2) * wobble * 0.8;
    out.push(v);
  }
  return out;
};
const SERIES: Record<Kind, Record<Dir, number[]>> = {
  trade: { up: walk(44, 0.8, 1.6, 0.8), down: walk(44, -0.55, 1.6, 2.4) },
  portfolio: { up: walk(60, 0.7, 2.6, 1.3), down: walk(60, -0.45, 2.4, 3.1) },
  copy: { up: walk(48, 1.0, 1.8, 0.4), down: walk(48, -0.6, 1.5, 1.7) },
  bot: { up: walk(56, 0.45, 1.3, 2.1), down: walk(56, -0.25, 1.1, 0.6) },
  botvol: { up: walk(40, 1.6, 0.4, 1.1), down: walk(56, 1.5, 0.5, 2.8) },
};
/** The cost in bp as the run goes: noisy at the start, settling. */
const costLine = (n: number, end: number, seed: number) => Array.from({ length: n }, (_, i) => end + (Math.sin(i * 0.8 + seed) * 1.6 + Math.sin(i * 0.31 + seed) * 1.1) * Math.exp(-i / (n / 3.2)));

const pts = (ys: number[], w: number, h: number, lo: number, hi: number) =>
  ys.map((y, i) => [(i / (ys.length - 1)) * w, h - ((y - lo) / (hi - lo || 1)) * h] as const);
const smooth = (p: ReadonlyArray<readonly [number, number]>) => {
  let d = `M${p[0]![0]},${p[0]![1]}`;
  for (let i = 1; i < p.length; i++) {
    const [x0, y0] = p[i - 1]!;
    const [x1, y1] = p[i]!;
    const mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return d;
};

const Legend: React.FC<{ items: Array<[string, string, boolean?]>; s: number }> = ({ items, s }) => (
  <div style={{ marginTop: 16 * s, display: 'flex', gap: 26 * s, fontFamily: FONT_TEXT, fontSize: 18 * s, color: MUTED }}>
    {items.map(([l, c, dash]) => (
      <span key={l} style={{ display: 'flex', alignItems: 'center', gap: 9 * s }}>
        <span style={{ width: 22 * s, height: 3 * s, borderRadius: 2, background: dash ? `repeating-linear-gradient(90deg, ${c} 0 ${6 * s}px, transparent ${6 * s}px ${10 * s}px)` : c }} />{l}
      </span>
    ))}
  </div>
);

/** PnL from the window's start: green above zero, red below, the zero line dashed. */
const PnlChart: React.FC<{ ys: number[]; w: number; h: number; id: string; s: number }> = ({ ys, w, h, id, s }) => {
  const lo = Math.min(0, ...ys);
  const hi = Math.max(0, ...ys);
  const p = pts(ys, w, h, lo, hi);
  const d = smooth(p);
  const z = h - ((0 - lo) / (hi - lo || 1)) * h;
  const end = p[p.length - 1]!;
  const endColor = ys[ys.length - 1]! >= 0 ? SIGNAL : RED;
  return (
    <svg width={w} height={h} style={{ overflow: 'visible', display: 'block' }}>
      <defs>
        <clipPath id={`a-${id}`}><rect x={-20} y={-40} width={w + 40} height={z + 40} /></clipPath>
        <clipPath id={`b-${id}`}><rect x={-20} y={z} width={w + 40} height={h - z + 40} /></clipPath>
        <linearGradient id={`ga-${id}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={z}>
          <stop offset="0" stopColor={SIGNAL} stopOpacity={0.32} /><stop offset="1" stopColor={SIGNAL} stopOpacity={0.02} />
        </linearGradient>
        <linearGradient id={`gb-${id}`} gradientUnits="userSpaceOnUse" x1="0" y1={h} x2="0" y2={z}>
          <stop offset="0" stopColor={RED} stopOpacity={0.32} /><stop offset="1" stopColor={RED} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      <path d={`${d} L${w},${z} L0,${z} Z`} fill={`url(#ga-${id})`} clipPath={`url(#a-${id})`} />
      <path d={`${d} L${w},${z} L0,${z} Z`} fill={`url(#gb-${id})`} clipPath={`url(#b-${id})`} />
      <line x1={0} x2={w} y1={z} y2={z} stroke="rgba(255,255,255,0.22)" strokeWidth={1.5 * s} strokeDasharray={`${4 * s} ${7 * s}`} />
      <path d={d} fill="none" stroke={SIGNAL} strokeWidth={3.5 * s} strokeLinecap="round" strokeLinejoin="round" clipPath={`url(#a-${id})`} />
      <path d={d} fill="none" stroke={RED} strokeWidth={3.5 * s} strokeLinecap="round" strokeLinejoin="round" clipPath={`url(#b-${id})`} />
      <circle cx={end[0]} cy={end[1]} r={15 * s} fill={endColor} opacity={0.2} />
      <circle cx={end[0]} cy={end[1]} r={7 * s} fill={endColor} />
    </svg>
  );
};

/** The trader against my copy, the gap hatched; my line takes my result's colour. */
const CopyChart: React.FC<{ ys: number[]; w: number; h: number; id: string; s: number; tone: string }> = ({ ys, w, h, id, s, tone }) => {
  const them = ys.map((v, i) => v * 1.18 + Math.sin(i * 0.5) * 0.7);
  const lo = Math.min(...ys, ...them);
  const hi = Math.max(...ys, ...them);
  const me = pts(ys, w, h, lo, hi);
  const tp = pts(them, w, h, lo, hi);
  const back = [...me].reverse();
  const gap = `${smooth(tp)} ${back.map(([x, y]) => `L${x},${y}`).join(' ')} Z`;
  const end = me[me.length - 1]!;
  return (
    <svg width={w} height={h} style={{ overflow: 'visible', display: 'block' }}>
      <defs>
        <pattern id={`h-${id}`} width={9 * s} height={9 * s} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={9 * s} stroke="rgba(255,255,255,0.2)" strokeWidth={2 * s} />
        </pattern>
      </defs>
      <path d={gap} fill={`url(#h-${id})`} />
      <path d={smooth(tp)} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={3 * s} strokeLinecap="round" />
      <path d={smooth(me)} fill="none" stroke={tone} strokeWidth={3.5 * s} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={end[0]} cy={end[1]} r={15 * s} fill={tone} opacity={0.2} />
      <circle cx={end[0]} cy={end[1]} r={7 * s} fill={tone} />
    </svg>
  );
};

/** Volume built up (the line, filled) with the cost in bp as a second, dashed line on its own scale; its end labelled. */
const VolumeChart: React.FC<{ ys: number[]; w: number; h: number; id: string; s: number; costEnd: string }> = ({ ys, w, h, id, s, costEnd }) => {
  const vol = pts(ys, w, h, Math.min(...ys), Math.max(...ys));
  const cost = costLine(ys.length, parseFloat(costEnd), ys.length * 0.13);
  const cp = pts(cost, w, h * 0.5, 0, Math.max(...cost) * 1.05).map(([x, y]) => [x, y + h * 0.04] as const);
  const vEnd = vol[vol.length - 1]!;
  const cEnd = cp[cp.length - 1]!;
  return (
    <svg width={w} height={h} style={{ overflow: 'visible', display: 'block' }}>
      <defs>
        <linearGradient id={`v-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={SIGNAL} stopOpacity={0.28} /><stop offset="1" stopColor={SIGNAL} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${smooth(vol)} L${w},${h} L0,${h} Z`} fill={`url(#v-${id})`} />
      <path d={smooth(vol)} fill="none" stroke={SIGNAL} strokeWidth={3.5 * s} strokeLinecap="round" />
      <path d={smooth(cp)} fill="none" stroke={BLUE} strokeWidth={2.6 * s} strokeLinecap="round" strokeDasharray={`${7 * s} ${6 * s}`} />
      <circle cx={vEnd[0]} cy={vEnd[1]} r={7 * s} fill={SIGNAL} />
      <circle cx={cEnd[0]} cy={cEnd[1]} r={6 * s} fill={BLUE} />
      <text x={cEnd[0] - 12 * s} y={cEnd[1] - 14 * s} textAnchor="end" fill={BLUE} fontFamily={FONT_NUM} fontSize={18 * s}>{costEnd}</text>
    </svg>
  );
};

const Pill: React.FC<{ text: string; color?: string; s: number }> = ({ text, color, s }) => (
  <span style={{ display: 'inline-block', padding: `${7 * s}px ${15 * s}px`, borderRadius: 999, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 19 * s, lineHeight: 1.1, color: color ?? WHITE, background: color ? `${color}29` : 'rgba(255,255,255,0.11)', whiteSpace: 'nowrap' }}>{text}</span>
);

/** The app's facts panel (.dlg-facts): one soft panel, dim label over an Asap value; signed values take their colour. */
const FactsPanel: React.FC<{ items: Array<[string, string]>; cols: number; s: number }> = ({ items, cols, s }) => (
  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, columnGap: 24 * s, rowGap: 22 * s, padding: `${22 * s}px ${28 * s}px`, borderRadius: 16 * s, background: 'rgba(255,255,255,0.045)' }}>
    {items.map(([k, v]) => {
      const c = /^\+/.test(v) ? SIGNAL : /^−/.test(v) ? RED : WHITE;
      return (
        <div key={k} style={{ display: 'flex', flexDirection: 'column', gap: 6 * s, minWidth: 0 }}>
          <span style={{ fontFamily: FONT_TEXT, fontSize: 17 * s, color: DIM, whiteSpace: 'nowrap' }}>{k}</span>
          <b style={{ fontFamily: FONT_NUM, fontWeight: 500, fontSize: 27 * s, color: c, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums' }}>{v}</b>
        </div>
      );
    })}
  </div>
);

export const PnlCard: React.FC<PnlProps & { ratio: Ratio }> = ({ ratio, kind, dir, lead }) => {
  const [W, H] = SIZES[ratio];
  const wide = ratio === 'wide';
  const s = wide ? 1 : ratio === 'story' ? 1.5 : ratio === 'portrait' ? 1.3 : 1.12;
  const f = FACTS[kind][dir];
  const ys = SERIES[kind][dir];
  const tone = kind === 'botvol' || dir === 'up' ? SIGNAL : RED;
  const bigColor = f.neutral ? WHITE : tone;
  const big = lead === 'usd' ? f.usd : f.pct;
  const sub = lead === 'usd' ? f.pct : f.usd;
  const subRest = lead === 'usd' ? f.usdRest : f.pctRest;
  const label = lead === 'usd' ? f.usdLabel : f.pctLabel;
  const pad = wide ? 60 : 72 * (ratio === 'story' ? 1.1 : 1);
  const bigSize = (wide ? 124 : ratio === 'story' ? 128 : ratio === 'portrait' ? 118 : 132) * (wide ? 1 : s) * (big.length > 9 ? 0.82 : 1);
  const inner = W - pad * 2;
  const legend = f.chart !== 'pnl';

  const chart = (w: number, h: number) => {
    const id = `${kind}${dir}${ratio}`;
    if (f.chart === 'copy') return <><CopyChart ys={ys} w={w} h={h} id={id} s={s} tone={tone} /><Legend s={s} items={[['Trader', 'rgba(255,255,255,0.55)'], ['My copy', tone]]} /></>;
    if (f.chart === 'volume') return <><VolumeChart ys={ys} w={w} h={h} id={id} s={s} costEnd={f.costEnd!} /><Legend s={s} items={[['Volume', SIGNAL], ['Cost (bp)', BLUE, true]]} /></>;
    return <PnlChart ys={ys} w={w} h={h} id={id} s={s} />;
  };

  const head = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <Lockup height={38 * s} rule />
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 * s }}>
        <Pill text={f.label} s={s} />
        <span style={{ fontFamily: FONT_TEXT, fontSize: 19 * s, color: MUTED, whiteSpace: 'nowrap' }}>{f.when}</span>
      </div>
    </div>
  );
  const subject = (
    <div>
      {f.over && <div style={{ fontFamily: FONT_TEXT, fontSize: 20 * s, color: MUTED, marginBottom: 6 * s }}>{f.over}</div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 * s }}>
        <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 36 * s, letterSpacing: '-0.02em', color: WHITE, whiteSpace: 'nowrap' }}>{f.title}</span>
        {f.pills.map((p) => <Pill key={p.text} text={p.text} color={p.tone ? tone : undefined} s={s} />)}
      </div>
    </div>
  );
  const number = (
    <div>
      {label && <div style={{ fontFamily: FONT_TEXT, fontSize: 22 * s, color: MUTED, marginBottom: 10 * s }}>{label}</div>}
      <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: bigSize, lineHeight: 0.95, letterSpacing: '-0.05em', color: bigColor, whiteSpace: 'nowrap', paddingLeft: 2 * s }}>{big}</div>
      <div style={{ marginTop: 16 * s, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 28 * s, color: f.neutral ? (lead === 'usd' ? BLUE : SIGNAL) : tone, whiteSpace: 'nowrap' }}>
        {sub} <span style={{ color: MUTED, fontWeight: 400 }}>{subRest}</span>
      </div>
    </div>
  );
  const foot = (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 18 * s, color: MUTED }}>
      <span>{f.foot}</span>
      <span style={{ color: WHITE, fontWeight: 500 }}>{URL}</span>
    </div>
  );

  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(90% 70% at 25% 0%, #1b1b1b 0%, ${INK} 68%)` }} />
      <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.075) 1.4px, transparent 1.7px)', backgroundSize: `${40 * s}px ${40 * s}px`, backgroundPosition: `${20 * s}px ${20 * s}px` }} />
      <AbsoluteFill style={{ background: `radial-gradient(${W * 0.5}px ${H * 0.45}px at ${wide ? W * 0.78 : W * 0.7}px ${wide ? H * 0.45 : H * 0.55}px, ${tone}22 0%, ${tone}00 100%)` }} />
      {wide ? (
        <div style={{ position: 'absolute', inset: `48px ${pad}px 40px`, display: 'flex', flexDirection: 'column' }}>
          {head}
          <div style={{ display: 'flex', marginTop: 46, flex: 1, minHeight: 0 }}>
            <div style={{ flex: '0 0 560px', display: 'flex', flexDirection: 'column', gap: 26 }}>{subject}{number}</div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-end', paddingBottom: legend ? 0 : 18 }}>
              <div>{chart(500, legend ? 190 : 210)}</div>
            </div>
          </div>
          <div style={{ marginTop: 18 }}><FactsPanel items={f.facts} cols={4} s={1} /></div>
          <div style={{ marginTop: 26 }}>{foot}</div>
        </div>
      ) : (
        <div style={{ position: 'absolute', inset: `${pad * 0.9}px ${pad}px ${pad * 0.8}px`, display: 'flex', flexDirection: 'column' }}>
          {head}
          <div style={{ marginTop: ratio === 'story' ? 190 : ratio === 'portrait' ? 80 : 64, display: 'flex', flexDirection: 'column', gap: 26 * s }}>{subject}{number}</div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: `${(ratio === 'square' ? 26 : 50) * s}px 0` }}>
            {chart(inner, (ratio === 'story' ? 520 : ratio === 'portrait' ? 280 : 170) * (legend ? 0.85 : 1))}
          </div>
          <FactsPanel items={f.facts} cols={2} s={s} />
          <div style={{ marginTop: 30 * s }}>{foot}</div>
        </div>
      )}
    </AbsoluteFill>
  );
};

export const PnlWide: React.FC<PnlProps> = (p) => <PnlCard {...p} ratio="wide" />;
export const PnlSquare: React.FC<PnlProps> = (p) => <PnlCard {...p} ratio="square" />;
export const PnlPortrait: React.FC<PnlProps> = (p) => <PnlCard {...p} ratio="portrait" />;
export const PnlStory: React.FC<PnlProps> = (p) => <PnlCard {...p} ratio="story" />;
