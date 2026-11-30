/**
 * Share cards, 1200x675 (the size X, Telegram and Discord preview): a closed trade, the portfolio's PnL, a copy and a
 * bot's results. The intro look (ink ground, dot grid, outlined letters), the name top left, one big number, the
 * figures that back it, valuedesk.so at the foot. The numbers here are placeholders for the design; the app fills
 * them from the wallet. Gains in signal green, losses in the app's red; no one-sided accent edges.
 */
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { FONT_DISPLAY, FONT_TEXT, INK, MUTED, SIGNAL, URL, WHITE } from './brand';
import { Lockup, Pill } from './kit';

const W = 1200;
const H = 675;
const RED = '#f0616d';
const LINE = 'rgba(255,255,255,0.09)';

const Ground: React.FC<{ tone: string }> = ({ tone }) => (
  <>
    <AbsoluteFill style={{ background: `radial-gradient(90% 80% at 30% 10%, #1a1a1a 0%, ${INK} 70%)` }} />
    <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.08) 1.3px, transparent 1.6px)', backgroundSize: '40px 40px', backgroundPosition: '20px 20px' }} />
    <AbsoluteFill style={{ background: `radial-gradient(520px 360px at 980px 420px, ${tone}22 0%, ${tone}00 100%)` }} />
    <div style={{ position: 'absolute', right: -6, bottom: -38, fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 210, lineHeight: 1, color: 'transparent', WebkitTextStroke: '1.5px rgba(255,255,255,0.06)', letterSpacing: '-0.02em' }}>DESK</div>
  </>
);

/** Name left, what this is and when right. */
const Top: React.FC<{ kind: string; when: string }> = ({ kind, when }) => (
  <div style={{ position: 'absolute', left: 64, right: 64, top: 52, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
    <Lockup height={38} rule />
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <Pill text={kind} size={19} />
      <span style={{ fontFamily: FONT_TEXT, fontSize: 19, color: MUTED }}>{when}</span>
    </div>
  </div>
);

const Foot: React.FC<{ left?: React.ReactNode }> = ({ left }) => (
  <div style={{ position: 'absolute', left: 64, right: 64, bottom: 44, display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 19, color: MUTED }}>
    <span>{left}</span>
    <span style={{ color: WHITE, fontWeight: 500 }}>{URL}</span>
  </div>
);

const Big: React.FC<{ value: string; tone: string; size?: number }> = ({ value, tone, size = 132 }) => (
  <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: size, lineHeight: 0.92, letterSpacing: '-0.05em', color: tone }}>{value}</div>
);

/** Figures in a row: label over value. */
const Figures: React.FC<{ items: Array<[string, React.ReactNode]>; at: React.CSSProperties; gap?: number }> = ({ items, at, gap = 56 }) => (
  <div style={{ position: 'absolute', display: 'flex', gap, ...at }}>
    {items.map(([k, v]) => (
      <div key={k}>
        <div style={{ fontFamily: FONT_TEXT, fontSize: 18, color: MUTED }}>{k}</div>
        <div style={{ marginTop: 6, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 27, color: WHITE, fontVariantNumeric: 'tabular-nums' }}>{v}</div>
      </div>
    ))}
  </div>
);

const Glass: React.FC<{ at: React.CSSProperties; children: React.ReactNode }> = ({ at, children }) => (
  <div style={{ position: 'absolute', borderRadius: 22, padding: '10px 30px', background: 'linear-gradient(160deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.025) 100%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 30px 80px rgba(0,0,0,0.6)', ...at }}>{children}</div>
);

const Row: React.FC<{ k: string; v: React.ReactNode; first?: boolean }> = ({ k, v, first }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '15px 0', borderTop: first ? 'none' : `1px solid ${LINE}` }}>
    <span style={{ fontFamily: FONT_TEXT, fontSize: 20, color: MUTED }}>{k}</span>
    <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 23, color: WHITE, fontVariantNumeric: 'tabular-nums' }}>{v}</span>
  </div>
);

/** A smooth path through the points, fitted into w x h. */
const pathOf = (ys: number[], w: number, h: number, lo = Math.min(...ys), hi = Math.max(...ys)) => {
  const pts = ys.map((y, i) => [(i / (ys.length - 1)) * w, h - ((y - lo) / (hi - lo || 1)) * h] as const);
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return { d, end: pts[pts.length - 1]! };
};

/** A deterministic walk for the placeholders (no randomness between renders). */
const walk = (n: number, drift: number, wobble: number, seed: number) => {
  const out: number[] = [];
  let v = 0;
  for (let i = 0; i < n; i++) {
    v += drift + Math.sin(i * 0.9 + seed) * wobble + Math.sin(i * 0.37 + seed * 2) * wobble * 0.8;
    out.push(v);
  }
  return out;
};

const Area: React.FC<{ ys: number[]; w: number; h: number; tone: string; id: string; at: React.CSSProperties; zero?: boolean }> = ({ ys, w, h, tone, id, at, zero }) => {
  const { d, end } = pathOf(ys, w, h);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const zy = h - ((0 - lo) / (hi - lo || 1)) * h;
  return (
    <svg width={w} height={h} style={{ position: 'absolute', overflow: 'visible', ...at }}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={tone} stopOpacity={0.32} />
          <stop offset="1" stopColor={tone} stopOpacity={0} />
        </linearGradient>
      </defs>
      {zero && zy > 0 && zy < h && <line x1={0} x2={w} y1={zy} y2={zy} stroke="rgba(255,255,255,0.18)" strokeDasharray="4 6" />}
      <path d={`${d} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={tone} strokeWidth={3.5} strokeLinecap="round" />
      <circle cx={end[0]} cy={end[1]} r={7} fill={tone} />
      <circle cx={end[0]} cy={end[1]} r={15} fill={tone} opacity={0.2} />
    </svg>
  );
};

/* ---------------------------------------------------------------- the cards */

/** A closed trade: the market and side, the return on margin big, the trade's figures in a glass panel. */
const TradeCard: React.FC<{ loss?: boolean; hide?: boolean }> = ({ loss = false, hide = false }) => {
  const tone = loss ? RED : SIGNAL;
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground tone={tone} />
      <Top kind="Trade" when="8 Nov 2026" />
      <div style={{ position: 'absolute', left: 64, top: 176 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 38, color: WHITE, letterSpacing: '-0.02em' }}>BTC-USD</span>
          <Pill text={loss ? 'Short' : 'Long'} size={19} style={{ color: tone, background: `${tone}26` }} />
          <Pill text="20x" size={19} />
        </div>
        <div style={{ marginTop: 34 }}><Big value={loss ? '−12.4%' : '+184.6%'} tone={tone} /></div>
        <div style={{ marginTop: 22, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 30, color: WHITE }}>
          {hide ? <span style={{ color: MUTED, fontWeight: 400 }}>Return on margin</span> : <>{loss ? '−$842.10' : '+$12,480.20'} <span style={{ color: MUTED, fontWeight: 400 }}>PnL</span></>}
        </div>
      </div>
      <Glass at={{ right: 64, top: 168, width: 380 }}>
        <Row first k="Entry" v={loss ? '96,410.0' : '94,210.5'} />
        <Row k="Exit" v={loss ? '96,980.0' : '102,905.0'} />
        {!hide && <Row k="Size" v={loss ? '0.42 BTC' : '0.78 BTC'} />}
        <Row k="Held" v={loss ? '3h 12m' : '2d 6h'} />
        <Row k="Venue" v="SoDEX" />
      </Glass>
      <Foot left="Traded on ValueDesk" />
    </AbsoluteFill>
  );
};

/** The portfolio's PnL over a window: the gain big, the curve across the card, the window picked. */
const PortfolioCard: React.FC<{ hide?: boolean }> = ({ hide = false }) => {
  const ys = walk(60, 0.9, 2.2, 1.3);
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground tone={SIGNAL} />
      <Top kind="Portfolio" when="Last 30 days" />
      <div style={{ position: 'absolute', left: 64, top: 160 }}>
        <div style={{ fontFamily: FONT_TEXT, fontSize: 22, color: MUTED }}>{hide ? 'Return' : 'PnL'}</div>
        <div style={{ marginTop: 12 }}><Big value={hide ? '+21.4%' : '+$48,210'} tone={SIGNAL} size={112} /></div>
        <div style={{ marginTop: 16, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 28, color: WHITE }}>{hide ? <span style={{ color: MUTED, fontWeight: 400 }}>Amounts hidden</span> : <>+21.4% <span style={{ color: MUTED, fontWeight: 400 }}>on $225,300</span></>}</div>
      </div>
      <div style={{ position: 'absolute', right: 64, top: 170, display: 'flex', gap: 8 }}>
        {['7D', '30D', '90D', 'All'].map((t) => <Pill key={t} text={t} size={18} style={t === '30D' ? { background: WHITE, color: INK } : { color: MUTED }} />)}
      </div>
      <Area ys={ys} w={1072} h={190} tone={SIGNAL} id="pf" at={{ left: 64, top: 384 }} />
      <Foot left={<>Win rate 61% <span style={{ margin: '0 12px', opacity: 0.4 }}>·</span> 184 trades <span style={{ margin: '0 12px', opacity: 0.4 }}>·</span> 4 venues</>} />
    </AbsoluteFill>
  );
};

/** A copy: whom, my result big, the trader's and my curves as the copy setup draws them (two lines, the gap hatched). */
const CopyCard: React.FC = () => {
  const trader = walk(48, 1.0, 1.8, 0.4);
  const me = trader.map((v, i) => v * 0.86 - Math.sin(i * 0.5) * 0.6);
  const lo = Math.min(...trader, ...me);
  const hi = Math.max(...trader, ...me);
  const w = 520;
  const h = 250;
  const a = pathOf(trader, w, h, lo, hi);
  const b = pathOf(me, w, h, lo, hi);
  const between = `${a.d} L${b.end[0]},${b.end[1]} ${pathOf([...me].reverse(), w, h, lo, hi).d.replace(/^M/, 'L').replace(/(\d+(\.\d+)?),/g, (m) => m)} Z`;
  // the reversed path runs right to left: mirror its x
  const rev = pathOf([...me].reverse(), w, h, lo, hi).d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${w - Number(x)},${y}`);
  const gap = `${a.d} L${b.end[0]},${b.end[1]} ${rev.replace(/^M[^ ]+/, '')} Z`;
  void between;
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground tone={SIGNAL} />
      <Top kind="Copy trading" when="Since 12 Oct 2026" />
      <div style={{ position: 'absolute', left: 64, top: 168, width: 520 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 46, height: 46, borderRadius: 999, background: 'conic-gradient(from 200deg, #00b481, #4c8dff, #f6dc8e, #00b481)' }} />
          <div>
            <div style={{ fontFamily: FONT_TEXT, fontSize: 18, color: MUTED }}>Copying</div>
            <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 28, color: WHITE }}>0x7a3f…91c2</div>
          </div>
        </div>
        <div style={{ marginTop: 34 }}><Big value="+39.2%" tone={SIGNAL} size={120} /></div>
        <div style={{ marginTop: 18, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 28, color: WHITE }}>+$3,920 <span style={{ color: MUTED, fontWeight: 400 }}>my PnL</span></div>
      </div>
      <div style={{ position: 'absolute', right: 64, top: 166, width: w }}>
        <svg width={w} height={h} style={{ overflow: 'visible' }}>
          <defs>
            <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
            </pattern>
          </defs>
          <path d={gap} fill="url(#hatch)" />
          <path d={a.d} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={3} strokeLinecap="round" />
          <path d={b.d} fill="none" stroke={SIGNAL} strokeWidth={3.5} strokeLinecap="round" />
          <circle cx={b.end[0]} cy={b.end[1]} r={7} fill={SIGNAL} />
        </svg>
        <div style={{ marginTop: 18, display: 'flex', gap: 22, fontFamily: FONT_TEXT, fontSize: 18, color: MUTED }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 22, height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.55)' }} />Trader</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 22, height: 3, borderRadius: 2, background: SIGNAL }} />My copy</span>
        </div>
      </div>
      <Figures items={[['Trades copied', '212'], ['Multiplier', '1.5x'], ['Venue', 'Hyperliquid → SoDEX']]} at={{ left: 64, bottom: 104 }} />
      <Foot />
    </AbsoluteFill>
  );
};

/** A bot's run: the kind and market, PnL big, its equity curve, what it cost per $1M traded. */
const BotCard: React.FC = () => {
  const ys = walk(56, 0.55, 0.9, 2.1);
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground tone={SIGNAL} />
      <Top kind="Bot" when="Running 6d 4h" />
      <div style={{ position: 'absolute', left: 64, top: 168 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 38, color: WHITE, letterSpacing: '-0.02em' }}>Grid bot</span>
          <Pill text="ETH-USD" size={19} />
        </div>
        <div style={{ marginTop: 34 }}><Big value="+$1,284" tone={SIGNAL} size={120} /></div>
        <div style={{ marginTop: 18, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 28, color: WHITE }}>+8.6% <span style={{ color: MUTED, fontWeight: 400 }}>on $15,000</span></div>
      </div>
      <Area ys={ys} w={500} h={210} tone={SIGNAL} id="bot" at={{ right: 64, top: 186 }} />
      <Figures items={[['Volume', '$2.14M'], ['Fills', '3,412'], ['Cost per $1M', '$184'], ['Fee', '0.1 bp']]} at={{ left: 64, bottom: 104 }} gap={64} />
      <Foot />
    </AbsoluteFill>
  );
};

export const ShareTrade: React.FC = () => <TradeCard />;
export const ShareTradeLoss: React.FC = () => <TradeCard loss />;
export const SharePortfolio: React.FC = () => <PortfolioCard />;
export const ShareCopy: React.FC = () => <CopyCard />;
export const ShareBot: React.FC = () => <BotCard />;
export const SHARE = { width: W, height: H };

/* ---------------------------------------------------------------- square, 1080x1080 (Telegram, Discord, Instagram) */

const SqTop: React.FC<{ kind: string; when: string }> = ({ kind, when }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
    <Lockup height={44} rule />
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <Pill text={kind} size={21} />
      <span style={{ fontFamily: FONT_TEXT, fontSize: 21, color: MUTED }}>{when}</span>
    </div>
  </div>
);

const SqFigures: React.FC<{ items: Array<[string, string]> }> = ({ items }) => (
  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, 1fr)`, gap: 20, paddingTop: 30, borderTop: `1px solid ${LINE}` }}>
    {items.map(([k, v]) => (
      <div key={k}>
        <div style={{ fontFamily: FONT_TEXT, fontSize: 21, color: MUTED }}>{k}</div>
        <div style={{ marginTop: 8, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 31, color: WHITE, whiteSpace: 'nowrap' }}>{v}</div>
      </div>
    ))}
  </div>
);

const Square: React.FC<{ kind: string; when: string; title: React.ReactNode; big: string; sub: React.ReactNode; tone?: string; chart: React.ReactNode; figures: Array<[string, string]> }> = ({ kind, when, title, big, sub, tone = SIGNAL, chart, figures }) => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <AbsoluteFill style={{ background: `radial-gradient(90% 70% at 30% 8%, #1a1a1a 0%, ${INK} 70%)` }} />
    <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.08) 1.4px, transparent 1.7px)', backgroundSize: '45px 45px', backgroundPosition: '22px 22px' }} />
    <AbsoluteFill style={{ background: `radial-gradient(560px 420px at 760px 640px, ${tone}24 0%, ${tone}00 100%)` }} />
    <div style={{ position: 'absolute', right: -10, bottom: -44, fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 250, lineHeight: 1, color: 'transparent', WebkitTextStroke: '1.5px rgba(255,255,255,0.05)' }}>DESK</div>
    <div style={{ position: 'absolute', inset: 72, display: 'flex', flexDirection: 'column' }}>
      <SqTop kind={kind} when={when} />
      <div style={{ marginTop: 78 }}>{title}</div>
      <div style={{ marginTop: 30 }}><Big value={big} tone={tone} size={150} /></div>
      <div style={{ marginTop: 24, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 32, color: WHITE }}>{sub}</div>
      <div style={{ flex: 1, position: 'relative', margin: '40px 0 36px' }}>{chart}</div>
      <SqFigures items={figures} />
      <div style={{ marginTop: 34, display: 'flex', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 21, color: MUTED }}>
        <span>Made on ValueDesk</span><span style={{ color: WHITE, fontWeight: 500 }}>{URL}</span>
      </div>
    </div>
  </AbsoluteFill>
);

const sqTitle = (text: string, pills: React.ReactNode) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
    <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 42, color: WHITE, letterSpacing: '-0.02em' }}>{text}</span>
    {pills}
  </div>
);

export const ShareTradeSq: React.FC = () => (
  <Square kind="Trade" when="8 Nov 2026" big="+184.6%" sub={<>+$12,480.20 <span style={{ color: MUTED, fontWeight: 400 }}>PnL</span></>}
    title={sqTitle('BTC-USD', <><Pill text="Long" size={21} style={{ color: SIGNAL, background: `${SIGNAL}26` }} /><Pill text="20x" size={21} /></>)}
    chart={<Area ys={walk(40, 0.7, 1.6, 0.8)} w={936} h={150} tone={SIGNAL} id="sqt" at={{ left: 0, bottom: 0 }} />}
    figures={[['Entry', '94,210.5'], ['Exit', '102,905.0'], ['Held', '2d 6h'], ['Venue', 'SoDEX']]} />
);
export const SharePortfolioSq: React.FC = () => (
  <Square kind="Portfolio" when="Last 30 days" big="+$48,210" sub={<>+21.4% <span style={{ color: MUTED, fontWeight: 400 }}>on $225,300</span></>}
    title={<div style={{ fontFamily: FONT_TEXT, fontSize: 26, color: MUTED }}>PnL</div>}
    chart={<Area ys={walk(60, 0.9, 2.2, 1.3)} w={936} h={170} tone={SIGNAL} id="sqp" at={{ left: 0, bottom: 0 }} />}
    figures={[['Win rate', '61%'], ['Trades', '184'], ['Venues', '4']]} />
);
export const ShareCopySq: React.FC = () => (
  <Square kind="Copy trading" when="Since 12 Oct" big="+39.2%" sub={<>+$3,920 <span style={{ color: MUTED, fontWeight: 400 }}>my PnL</span></>}
    title={sqTitle('0x7a3f…91c2', <Pill text="Copying" size={21} />)}
    chart={<Area ys={walk(48, 1.0, 1.8, 0.4)} w={936} h={160} tone={SIGNAL} id="sqc" at={{ left: 0, bottom: 0 }} />}
    figures={[['Trades copied', '212'], ['Multiplier', '1.5x'], ['Venues', 'HL → SoDEX']]} />
);
export const ShareBotSq: React.FC = () => (
  <Square kind="Bot" when="Running 6d 4h" big="+$1,284" sub={<>+8.6% <span style={{ color: MUTED, fontWeight: 400 }}>on $15,000</span></>}
    title={sqTitle('Grid bot', <Pill text="ETH-USD" size={21} />)}
    chart={<Area ys={walk(56, 0.55, 0.9, 2.1)} w={936} h={160} tone={SIGNAL} id="sqb" at={{ left: 0, bottom: 0 }} />}
    figures={[['Volume', '$2.14M'], ['Fills', '3,412'], ['Per $1M', '$184'], ['Fee', '0.1 bp']]} />
);
export const ShareTradeHidden: React.FC = () => <TradeCard hide />;
export const SharePortfolioHidden: React.FC = () => <PortfolioCard hide />;
