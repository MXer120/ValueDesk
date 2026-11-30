/**
 * SoDEX blind box rewards, a four-image X set (1600x900): data drawn, labels only, no sentences, the real box art
 * (owner 2026-11-09). Box pictures are SoDEX's own, as the app self-hosts them (apps/web/public/sodex-art, copied to
 * the deps' public/boxes). Every number is the owner's on-chain count: 134,832 boxes, paid in vsoUSDC ($1), vQQQ
 * (QQQ now $721.25) and vUSDC ($1). Shares, percentages and the −$3,393 are computed from those figures only.
 *
 * `BoxMergePage` (2026-11-29) is separate from the data set: the Blind Boxes page's launch image for X. The
 * merge-math element (shared with the data card) in front, the live page (public/stills/blindbox-page.jpg, the
 * dark 1440 capture) dimmed behind.
 */
import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { FONT_DISPLAY, FONT_NUM, FONT_TEXT, INK, MUTED, SIGNAL, URL, WHITE } from './brand';
import { Lockup } from './kit';

const RED = '#f0616d';
const DIM = '#7b7b7b';
const BLUE = '#7fb0ff';
const GOLD = '#f2c86b';
const GREY = '#bdbdbd';
const PANEL = 'rgba(255,255,255,0.045)';
const TIER = { Common: GREY, Uncommon: SIGNAL, Rare: BLUE, SuperRare: '#c49bff' } as const;
type Tier = keyof typeof TIER;

const Box: React.FC<{ t: Tier; size: number; style?: React.CSSProperties }> = ({ t, size, style }) => (
  <Img src={staticFile(`boxes/box-${t.toLowerCase()}.webp`)} style={{ width: size, height: size, objectFit: 'contain', flex: 'none', filter: 'drop-shadow(0 14px 24px rgba(0,0,0,0.55))', ...style }} />
);

const Frame: React.FC<{ n?: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <AbsoluteFill style={{ background: `radial-gradient(90% 70% at 25% 0%, #1b1b1b 0%, ${INK} 68%)` }} />
    <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.07) 1.5px, transparent 1.8px)', backgroundSize: '50px 50px', backgroundPosition: '25px 25px' }} />
    <div style={{ position: 'absolute', inset: '60px 90px 52px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Lockup height={42} rule />
        <span style={{ fontFamily: FONT_NUM, fontSize: 22, color: MUTED }}>{n ? `${n} / 4` : ''}</span>
      </div>
      <div style={{ marginTop: 40, display: 'flex', alignItems: 'center', gap: 18 }}>
        <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 50, letterSpacing: '-0.035em', color: WHITE }}>{title}</span>
        <span style={{ padding: '7px 16px', borderRadius: 999, background: 'rgba(255,255,255,0.1)', fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 20, color: MUTED }}>SoDEX blind boxes</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, marginTop: 28, display: 'flex', flexDirection: 'column' }}>{children}</div>
      <div style={{ marginTop: 24, display: 'flex', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 19, color: DIM }}>
        <span>On-chain payouts · 134,832 boxes · QQQ $721.25</span>
        <span style={{ color: WHITE, fontWeight: 500 }}>{URL}</span>
      </div>
    </div>
  </AbsoluteFill>
);

const Dot: React.FC<{ c: string; size?: number }> = ({ c, size = 14 }) => <span style={{ display: 'inline-block', width: size, height: size, borderRadius: 999, background: c, flex: 'none' }} />;
const Label: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => <div style={{ fontFamily: FONT_TEXT, fontSize: 21, color: DIM, whiteSpace: 'nowrap', ...style }}>{children}</div>;
const Num: React.FC<{ children: React.ReactNode; size?: number; color?: string; style?: React.CSSProperties }> = ({ children, size = 30, color = WHITE, style }) => (
  <div style={{ fontFamily: FONT_NUM, fontWeight: 500, fontSize: size, color, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', ...style }}>{children}</div>
);
const Big: React.FC<{ children: React.ReactNode; size?: number; color?: string }> = ({ children, size = 96, color = WHITE }) => (
  <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: size, lineHeight: 0.95, letterSpacing: '-0.045em', color, whiteSpace: 'nowrap' }}>{children}</div>
);
const Chip: React.FC<{ text: string; c: string; size?: number }> = ({ text, c, size = 21 }) => (
  <span style={{ display: 'inline-block', padding: `${size * 0.29}px ${size * 0.71}px`, borderRadius: 999, background: `${c}26`, color: c, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: size, whiteSpace: 'nowrap' }}>{text}</span>
);
const money = (v: number) => (v >= 1000 ? `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `$${v.toFixed(2)}`);
const usd = (v: number) => `$${v.toLocaleString('en-US')}`;

/* 1 · rewards in USD: the four boxes, paid vs now, the token split as a ring */
const TOKENS = [
  { name: 'vQQQ', note: 'tokenised QQQ', boxes: '62,873', at: 143275, now: 139882, c: BLUE },
  { name: 'vsoUSDC', note: 'soUSDC · $1', boxes: '71,933', at: 127199, now: 127199, c: SIGNAL },
  { name: 'vUSDC', note: 'USDC · $1', boxes: '26', at: 37, now: 37, c: GREY },
];

const Ring: React.FC<{ size: number; parts: Array<{ v: number; c: string }> }> = ({ size, parts }) => {
  const r = size / 2 - 20;
  const C = 2 * Math.PI * r;
  const total = parts.reduce((a, p) => a + p.v, 0);
  let off = 0;
  return (
    <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={26} />
      {parts.map((p, i) => {
        const len = Math.max((p.v / total) * C - 6, 2);
        const el = <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.c} strokeWidth={26} strokeDasharray={`${len} ${C}`} strokeDashoffset={-off} />;
        off += (p.v / total) * C;
        return el;
      })}
    </svg>
  );
};

export const BoxTotals: React.FC = () => (
  <Frame n={1} title="Rewards in USD">
    <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '640px 1fr', gap: 40, alignItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, marginLeft: -14 }}>
          {(['Common', 'Uncommon', 'Rare', 'SuperRare'] as const).map((t, i) => <Box key={t} t={t} size={128 + i * 12} style={{ marginLeft: i ? -24 : 0 }} />)}
          <div style={{ marginLeft: 14, marginBottom: 18 }}><Label>Boxes</Label><Num size={32}>134,832</Num></div>
        </div>
        <div>
          <Label>Paid out</Label>
          <Big size={100}>$270,511</Big>
        </div>
        <div>
          <Label>Worth now</Label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
            <Big size={100} color={RED}>$267,118</Big>
            <Chip text="−1.3%" c={RED} />
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 30, padding: '32px 34px', borderRadius: 24, background: PANEL }}>
        <div style={{ position: 'relative', flex: 'none' }}>
          <Ring size={210} parts={TOKENS.map((t) => ({ v: t.at, c: t.c }))} />
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <Label style={{ fontSize: 18 }}>Paid in</Label>
            <Num size={24}>3 tokens</Num>
          </div>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 24, minWidth: 0 }}>
          {TOKENS.map((t) => (
            <div key={t.name}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <Dot c={t.c} />
                <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 26, color: WHITE }}>{t.name}</span>
                <span style={{ fontFamily: FONT_TEXT, fontSize: 18, color: DIM }}>{t.note}</span>
                <span style={{ marginLeft: 'auto', fontFamily: FONT_NUM, fontSize: 24, color: MUTED }}>{((t.at / 270511) * 100).toFixed(t.at < 1000 ? 2 : 0)}%</span>
              </div>
              <div style={{ marginTop: 6, marginLeft: 26, display: 'flex', gap: 16, fontFamily: FONT_NUM, fontSize: 20, color: DIM, whiteSpace: 'nowrap' }}>
                <span>{t.boxes} boxes</span><span>{usd(t.at)} → <span style={{ color: t.now < t.at ? RED : MUTED }}>{usd(t.now)}</span></span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </Frame>
);

/* 2 · value by rarity: each box, its median, then one log axis: middle 50% band, median dot, average tick, whisker to the highest */
const TIERS: Array<{ t: Tier; qqq: number; avg: number; med: number; lo: number; hi50: number; max: number; medS: string }> = [
  { t: 'Common', qqq: 46, avg: 1.04, med: 1.0, lo: 0.99, hi50: 1.0, max: 7.99, medS: '$1.00' },
  { t: 'Uncommon', qqq: 55, avg: 11.33, med: 10.29, lo: 10.14, hi50: 10.43, max: 212.71, medS: '$10.29' },
  { t: 'Rare', qqq: 72, avg: 140.87, med: 106.33, lo: 104.32, hi50: 108.52, max: 1272.92, medS: '$106.33' },
  { t: 'SuperRare', qqq: 72, avg: 456.14, med: 422.42, lo: 414.04, hi50: 434.67, max: 1635.63, medS: '$422.42' },
];

export const BoxTiers: React.FC = () => {
  const W = 800;
  const LO = Math.log10(0.6);
  const HI = Math.log10(2500);
  const x = (v: number) => ((Math.log10(v) - LO) / (HI - LO)) * W;
  const ticks = [1, 10, 100, 1000];
  const cols = '330px 800px 1fr';
  return (
    <Frame n={2} title="Value by rarity">
      <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 40, alignItems: 'end' }}>
        <Label style={{ fontSize: 19 }}>Median now</Label>
        <div style={{ position: 'relative', height: 24 }}>
          {ticks.map((t) => <span key={t} style={{ position: 'absolute', left: x(t), transform: 'translateX(-50%)', fontFamily: FONT_NUM, fontSize: 19, color: DIM }}>${t.toLocaleString('en-US')}</span>)}
        </div>
        <Label style={{ fontSize: 19, textAlign: 'right' }}>Paid in vQQQ</Label>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around' }}>
        {TIERS.map((r) => {
          const c = TIER[r.t];
          return (
            <div key={r.t} style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 40, alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <Box t={r.t} size={104} style={{ margin: '-10px 0' }} />
                <div>
                  <div style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 23, color: MUTED }}>{r.t}</div>
                  <Big size={50} color={c}>{r.medS}</Big>
                </div>
              </div>
              <div style={{ position: 'relative', height: 92 }}>
                {ticks.map((t) => <div key={t} style={{ position: 'absolute', left: x(t), top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.07)' }} />)}
                <div style={{ position: 'absolute', left: x(r.lo), width: Math.max(x(r.max) - x(r.lo), 2), top: 45, height: 2, background: `${c}66` }} />
                <div style={{ position: 'absolute', left: x(r.max) - 1, top: 36, height: 20, width: 2, background: `${c}aa` }} />
                <div style={{ position: 'absolute', left: x(r.lo) - 2, width: Math.max(x(r.hi50) - x(r.lo), 0) + 4, top: 34, height: 24, borderRadius: 999, background: `${c}55` }} />
                <div style={{ position: 'absolute', left: x(r.med) - 9, top: 37, width: 18, height: 18, borderRadius: 999, background: c, boxShadow: `0 0 0 5px ${c}33` }} />
                <div style={{ position: 'absolute', left: x(r.avg) - 1.5, top: 28, width: 3, height: 36, borderRadius: 2, background: WHITE }} />
                <span style={{ position: 'absolute', left: x(r.avg), top: 0, transform: 'translateX(-50%)', fontFamily: FONT_NUM, fontSize: 18, color: MUTED, whiteSpace: 'nowrap' }}>avg {money(r.avg)}</span>
                <span style={{ position: 'absolute', left: x(r.max), top: 66, transform: 'translateX(-50%)', fontFamily: FONT_NUM, fontSize: 18, color: DIM, whiteSpace: 'nowrap' }}>max {money(r.max)}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 12 }}>
                <div style={{ width: 80, height: 10, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}><div style={{ width: `${r.qqq}%`, height: '100%', background: BLUE }} /></div>
                <Num size={24}>{r.qqq}%</Num>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', gap: 34, paddingLeft: 370, fontFamily: FONT_TEXT, fontSize: 19, color: DIM }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}><Dot c={WHITE} size={12} />Median</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}><span style={{ width: 26, height: 12, borderRadius: 999, background: 'rgba(255,255,255,0.35)' }} />Middle 50%</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}><span style={{ width: 3, height: 18, borderRadius: 2, background: WHITE }} />Average</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}><span style={{ width: 26, height: 2, background: 'rgba(255,255,255,0.4)' }} />To highest</span>
      </div>
    </Frame>
  );
};

/* 3 · QQQ since payout: the payout band against today's price, then what it did to boxes */
export const BoxQqq: React.FC = () => {
  const W = 1420;
  const lo = 712;
  const hi = 766;
  const x = (v: number) => ((v - lo) / (hi - lo)) * W;
  return (
    <Frame n={3} title="QQQ since payout">
      <div style={{ position: 'relative', height: 150, marginTop: 10 }}>
        {[715, 725, 735, 745, 755, 765].map((t) => (
          <React.Fragment key={t}>
            <div style={{ position: 'absolute', left: x(t), top: 40, height: 70, width: 1, background: 'rgba(255,255,255,0.08)' }} />
            <span style={{ position: 'absolute', left: x(t), top: 120, transform: 'translateX(-50%)', fontFamily: FONT_NUM, fontSize: 19, color: DIM }}>${t}</span>
          </React.Fragment>
        ))}
        <div style={{ position: 'absolute', left: x(731), width: x(759) - x(731), top: 56, height: 38, borderRadius: 999, background: `${BLUE}40`, boxShadow: `inset 0 0 0 1.5px ${BLUE}88` }} />
        <span style={{ position: 'absolute', left: (x(731) + x(759)) / 2, top: 0, transform: 'translateX(-50%)', fontFamily: FONT_NUM, fontSize: 24, color: BLUE, whiteSpace: 'nowrap' }}>At payout $731–759</span>
        <div style={{ position: 'absolute', left: x(721.25) - 2, top: 44, width: 4, height: 62, borderRadius: 2, background: RED }} />
        <span style={{ position: 'absolute', left: x(721.25), top: 0, transform: 'translateX(-50%)', fontFamily: FONT_NUM, fontSize: 24, color: RED, whiteSpace: 'nowrap' }}>Now $721.25</span>
      </div>
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 22, marginTop: 26 }}>
        {([
          { k: 'Boxes paid in QQQ', v: '−2–5%', sub: 'since payout', box: ['Rare', 'SuperRare'] },
          { k: '“$1” Common, in QQQ', v: '$0.95–0.99', sub: 'worth now', box: ['Common'] },
          { k: 'Lowest SuperRare', v: '$398', sub: 'floor $400', box: ['SuperRare'] },
        ] as Array<{ k: string; v: string; sub: string; box: Tier[] }>).map((b) => (
          <div key={b.k} style={{ position: 'relative', borderRadius: 24, padding: '28px 32px', background: PANEL, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', overflow: 'hidden' }}>
            <Label style={{ fontSize: 22, color: MUTED }}>{b.k}</Label>
            <div style={{ position: 'absolute', right: 6, top: 64, display: 'flex' }}>
              {b.box.map((t, i) => <Box key={t} t={t} size={190} style={{ marginLeft: i ? -70 : 0 }} />)}
            </div>
            <div>
              <Big size={78} color={RED}>{b.v}</Big>
              <Label style={{ marginTop: 10 }}>{b.sub}</Label>
            </div>
          </div>
        ))}
      </div>
    </Frame>
  );
};

/* 4 · merge math: the boxes that go in against the box that comes out, and the change in value as a diverging bar */
const MERGES: Array<{ from: Tier; n: number; cost: number; to: Tier; get: number; verdict: string; vc: string }> = [
  { from: 'Common', n: 10, cost: 10.37, to: 'Uncommon', get: 11.33, verdict: 'Merge', vc: SIGNAL },
  { from: 'Uncommon', n: 10, cost: 113.34, to: 'Rare', get: 140.87, verdict: 'Lottery', vc: GOLD },
  { from: 'Rare', n: 4, cost: 563.49, to: 'SuperRare', get: 456.14, verdict: 'Keep', vc: RED },
];

/** n boxes as a fanned stack with the count on it. */
const Stack: React.FC<{ t: Tier; n: number; size?: number }> = ({ t, n, size = 96 }) => {
  const fan = Math.round(size * 0.23);
  return (
    <div style={{ position: 'relative', width: size + fan * 2, height: size + 8, flex: 'none' }}>
      {[2, 1, 0].map((i) => <Box key={i} t={t} size={size} style={{ position: 'absolute', left: i * fan, top: 4, opacity: i ? 0.55 - i * 0.12 : 1 }} />)}
      <span style={{ position: 'absolute', left: size * 0.6, bottom: -2, padding: '3px 11px', borderRadius: 999, background: INK, boxShadow: '0 0 0 1px rgba(255,255,255,0.18)', fontFamily: FONT_NUM, fontSize: size / 4.8, color: WHITE }}>×{n}</span>
    </div>
  );
};

/** The merge-math element: In against Out, the change in average value as a diverging bar. The data card uses it full size, the page's launch image compact. */
export const MergeMath: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const k = compact ? 0.62 : 1;
  const span = 34;
  const bar = compact ? 170 : 470;
  const half = compact ? 70 : 200;
  const mid = bar / 2;
  const pad = compact ? 12 : 34;
  const cols = compact ? '1fr 26px 1fr 170px 80px' : '1fr 50px 1fr 470px 140px';
  const arrow = compact ? (
    <svg width={26} height={14} viewBox="0 0 26 14"><path d="M2 7h20M17 2l5 5-5 5" fill="none" stroke={DIM} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></svg>
  ) : (
    <svg width={44} height={24} viewBox="0 0 44 24"><path d="M2 12h36M30 4l8 8-8 8" fill="none" stroke={DIM} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" /></svg>
  );
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: compact ? 12 : 20, padding: `0 ${pad}px ${compact ? 8 : 12}px` }}>
        <Label style={{ fontSize: 19 * k }}>In</Label><span /><Label style={{ fontSize: 19 * k }}>Out</Label>
        <Label style={{ fontSize: 19 * k, textAlign: 'center' }}>Average value now, out vs in</Label><span />
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: compact ? 10 : 14 }}>
        {MERGES.map((m) => {
          const pct = (m.get / m.cost - 1) * 100;
          const c = pct >= 0 ? SIGNAL : RED;
          const w = (Math.abs(pct) / span) * half;
          return (
            <div key={m.from} style={{ flex: 1, display: 'grid', gridTemplateColumns: cols, columnGap: compact ? 12 : 20, alignItems: 'center', padding: `0 ${pad}px`, borderRadius: compact ? 16 : 24, background: PANEL }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 10 : 18 }}>
                <Stack t={m.from} n={m.n} size={compact ? 64 : 96} />
                <div>
                  <div style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 25 * k, color: WHITE, whiteSpace: 'nowrap' }}>{m.from}</div>
                  <Num size={24 * k} color={MUTED}>{money(m.cost)}</Num>
                </div>
              </div>
              {arrow}
              <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 10 : 18 }}>
                <Box t={m.to} size={compact ? 64 : 104} />
                <div>
                  <div style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 25 * k, color: WHITE, whiteSpace: 'nowrap' }}>{m.to}</div>
                  <Num size={24 * k} color={MUTED}>{money(m.get)}</Num>
                </div>
              </div>
              <div style={{ position: 'relative', height: 60 * k }}>
                <div style={{ position: 'absolute', left: mid, top: 4, bottom: 4, width: 2, background: 'rgba(255,255,255,0.25)' }} />
                <div style={{ position: 'absolute', top: 18 * k, height: 24 * k, borderRadius: 6 * k, background: c, left: pct >= 0 ? mid + 1 : mid - w, width: w }} />
                <span style={{ position: 'absolute', top: 8 * k, ...(pct >= 0 ? { left: mid + w + 14 * k } : { right: bar - (mid - w) + 14 * k }), fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 38 * k, letterSpacing: '-0.03em', color: c }}>{pct >= 0 ? '+' : '−'}{Math.abs(pct).toFixed(0)}%</span>
              </div>
              <div style={{ textAlign: 'right' }}><Chip text={m.verdict} c={m.vc} size={21 * k} /></div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const BoxMerge: React.FC = () => (
  <Frame n={4} title="Merge math">
    <MergeMath />
  </Frame>
);

/* leaderboard · top 10 wallets by reward value now: rank, wallet, krates, the rarity mix as a bar, value now, share */
const BOARD: Array<{ w: string; krates: number; mix: [number, number, number, number]; now: string; share: number }> = [
  { w: '0xfd94…70e1', krates: 11342, mix: [10758, 581, 3, 0], now: '$18,160', share: 6.8 },
  { w: '0xff39…9403', krates: 10798, mix: [10242, 556, 0, 0], now: '$16,875', share: 6.32 },
  { w: '0x5eb6…eb51', krates: 8448, mix: [8023, 425, 0, 0], now: '$13,506', share: 5.06 },
  { w: '0x8ca1…6150', krates: 7421, mix: [7046, 375, 0, 0], now: '$11,983', share: 4.49 },
  { w: '0x9468…3bf9', krates: 5089, mix: [4812, 277, 0, 0], now: '$8,366', share: 3.13 },
  { w: '0xc56b…209d', krates: 5282, mix: [5025, 257, 0, 0], now: '$8,236', share: 3.08 },
  { w: '0x1147…c18a', krates: 5161, mix: [4922, 239, 0, 0], now: '$7,777', share: 2.91 },
  { w: '0x79e2…b8b5', krates: 4899, mix: [4668, 231, 0, 0], now: '$7,349', share: 2.75 },
  { w: '0x0ae1…f549', krates: 4650, mix: [4406, 244, 0, 0], now: '$7,246', share: 2.71 },
  { w: '0x15a1…34a7', krates: 53, mix: [11, 26, 1, 15], now: '$7,066', share: 2.65 },
];
const MIXC = [TIER.Common, TIER.Uncommon, TIER.Rare, TIER.SuperRare];

export const BoxBoard: React.FC = () => {
  const cols = '60px 250px 160px 1fr 170px 230px';
  return (
    <Frame title="Top 10 wallets">
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 40 }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 22, padding: '0 22px 10px', fontFamily: FONT_TEXT, fontSize: 18, color: DIM }}>
            <span>#</span><span>Wallet</span><span style={{ textAlign: 'right' }}>Krates</span><span>Rarity mix</span><span style={{ textAlign: 'right' }}>Value now</span><span>Share</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {BOARD.map((r, i) => {
              if (i >= 5 && i < 9) return null;
              const hot = i === 1;
              const gap = i === 9;
              return (
                <React.Fragment key={r.w}>{gap && <div style={{ padding: '4px 22px', fontFamily: FONT_NUM, fontSize: 24, color: DIM, letterSpacing: '0.3em' }}>···</div>}<div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 22, alignItems: 'center', padding: '16px 22px', borderRadius: 16, background: hot ? 'rgba(127,176,255,0.12)' : PANEL }}>
                  <Num size={23} color={i < 3 ? WHITE : MUTED}>{i + 1}</Num>
                  <Num size={23} color={WHITE}>{r.w}</Num>
                  <Num size={23} color={MUTED} style={{ textAlign: 'right' }}>{r.krates.toLocaleString('en-US')}</Num>
                  <div style={{ display: 'flex', height: 12, borderRadius: 999, overflow: 'hidden', gap: 2, background: 'rgba(255,255,255,0.05)' }}>
                    {r.mix.map((v, k) => (v ? <div key={k} style={{ flex: `${v} 0 0`, minWidth: 5, background: MIXC[k] }} /> : null))}
                  </div>
                  <Num size={24} color={WHITE} style={{ textAlign: 'right' }}>{r.now}</Num>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{ width: 120, height: 10, borderRadius: 999, background: 'rgba(255,255,255,0.07)' }}><div style={{ width: `${(r.share / 7) * 100}%`, height: '100%', borderRadius: 999, background: SIGNAL }} /></div>
                    <Num size={21} color={MUTED}>{r.share.toFixed(2)}%</Num>
                  </div>
                </div></React.Fragment>
              );
            })}
          </div>
        </div>
      </div>
      <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 28 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 14 }}><Big size={46} color={SIGNAL}>39.9%</Big><Label>of $267.1k, top 10 of 1,559 wallets</Label></div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 22, fontFamily: FONT_TEXT, fontSize: 18, color: DIM }}>
          {(['Common', 'Uncommon', 'Rare', 'SuperRare'] as const).map((t) => <span key={t} style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Dot c={TIER[t]} size={12} />{t}</span>)}
        </div>
      </div>
    </Frame>
  );
};

/* one wallet: 0xff39…9403, the #1 $CYBR holder (owner) */
export const BoxWallet: React.FC = () => (
  <Frame title="0xff39…9403">
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: -14 }}>
      <Chip text="#1 $CYBR holder" c={GOLD} />
      <Chip text="#2 by reward value" c={BLUE} />
    </div>
    <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 40, alignItems: 'center', marginTop: 20 }}>
      <div>
        <Label>Rewards, value now</Label>
        <Big size={118}>$16,874.61</Big>
        <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 16 }}>
          <Num size={28} color={MUTED}>$17,111.98 at payout</Num>
          <Chip text="6.32% of all rewards" c={SIGNAL} />
        </div>
        <div style={{ marginTop: 40, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', columnGap: 26, rowGap: 22, padding: '24px 30px', borderRadius: 20, background: PANEL }}>
          {([['Krates opened', '10,798'], ['PFPs', '470'], ['Paid in QQQ', '23.396'], ['Per krate', '$1.56'], ['Biggest box', '$210.43'], ['Merges', '2']] as const).map(([k, v]) => (
            <div key={k}><Label style={{ fontSize: 19 }}>{k}</Label><Num size={30}>{v}</Num></div>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {([['Common', 10242], ['Uncommon', 556], ['Rare', 0], ['SuperRare', 0]] as Array<[Tier, number]>).map(([t, n]) => (
          <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 22, padding: '6px 28px 6px 10px', borderRadius: 22, background: PANEL, opacity: n ? 1 : 0.45 }}>
            <Box t={t} size={104} />
            <div style={{ flex: 1 }}>
              <div style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 24, color: MUTED }}>{t}</div>
              <div style={{ marginTop: 8, height: 10, borderRadius: 999, background: 'rgba(255,255,255,0.06)' }}><div style={{ width: `${Math.max((n / 10798) * 100, n ? 1.5 : 0)}%`, height: '100%', borderRadius: 999, background: TIER[t] }} /></div>
            </div>
            <Big size={50} color={n ? TIER[t] : DIM}>{n.toLocaleString('en-US')}</Big>
          </div>
        ))}
      </div>
    </div>
  </Frame>
);

/* the page's launch image for X: the merge-math element in front, the live page dimmed behind (public/stills/blindbox-page.jpg) */
export const BoxMergePage: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <AbsoluteFill>
      <Img src={staticFile('stills/blindbox-page.jpg')} style={{ width: 1600, height: 2940, objectFit: 'cover', objectPosition: 'top', filter: 'brightness(0.52) saturate(0.85) blur(2.5px)' }} />
    </AbsoluteFill>
    <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(11,11,11,0.6) 0%, rgba(11,11,11,0.3) 30%, rgba(11,11,11,0.6) 62%, rgba(11,11,11,0.96) 100%)' }} />
    <div style={{ position: 'absolute', inset: '52px 80px 44px', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Lockup height={42} rule />
        <span style={{ padding: '7px 16px', borderRadius: 999, background: 'rgba(255,255,255,0.1)', fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 20, color: MUTED }}>SoDEX blind boxes</span>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 22 }}>
          <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 72, letterSpacing: '-0.04em', color: WHITE }}>Blind Boxes</div>
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 26, color: MUTED }}>Trade to win, merge to upgrade.</span>
        </div>
        <div style={{ marginTop: 30, height: 440, display: 'flex', flexDirection: 'column', padding: '24px 0', borderRadius: 28, background: 'rgba(11,11,11,0.78)', boxShadow: '0 0 0 1px rgba(255,255,255,0.08), 0 30px 60px rgba(0,0,0,0.55)' }}>
          <MergeMath />
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 20, color: DIM }}>
        <span>Only unopened boxes can merge. The boxes used are burned.</span>
        <span style={{ color: WHITE, fontWeight: 500 }}>{URL}</span>
      </div>
    </div>
  </AbsoluteFill>
);
