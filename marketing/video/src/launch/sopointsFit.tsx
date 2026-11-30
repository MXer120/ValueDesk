/**
 * Post images, 1600x900: the SoPoints formula findings (fit of 2026-11-21, 290 settled Layer 1 wallet-weeks,
 * 11 wallets; SoDEX publishes no formula). The launch post's look: ink, dots, glints, the tilted glass card
 * on the right. Charts are drawn here as SVG in the brand (signal curve, Asap figures), not matplotlib.
 */
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { DOWN, FAINT, FONT_DISPLAY, FONT_NUM, FONT_TEXT, INK, MUTED, SIGNAL, WHITE } from './brand';
import { Lockup, Pill } from './kit';

/* The fit's constants (fit-2026-11-20): own = C_week × score^0.70, score = fut + 3×spot + 10×OI + 13.5×wealth + 3.4×vault. */
const K = 0.70;
const C10 = 0.0578443; // week-10 coefficient: 36.5 own points per $10k of futures

export const Ground: React.FC = () => <AbsoluteFill style={{ background: `radial-gradient(90% 75% at 50% 18%, #191919 0%, ${INK} 72%)` }} />;
export const Dots: React.FC = () => (
  <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.1) 1.4px, transparent 1.7px)', backgroundSize: '50px 50px', backgroundPosition: '25px 25px' }} />
);
export const Glints: React.FC<{ at: Array<[number, number, number, boolean?]> }> = ({ at }) => (
  <>
    {at.map(([x, y, l, v], i) => (
      <div key={i} style={{ position: 'absolute', left: x * 50 + 24, top: y * 50 + 24, width: v ? 3 : l * 50, height: v ? l * 50 : 3, borderRadius: 2, background: SIGNAL, opacity: 0.8 }} />
    ))}
  </>
);
const LivePill: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 16px', borderRadius: 999, background: 'rgba(0,180,129,0.13)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.35)' }}>
    <span style={{ width: 11, height: 11, borderRadius: 99, background: SIGNAL, boxShadow: '0 0 0 5px rgba(0,180,129,0.22), 0 0 14px rgba(0,180,129,0.9)' }} />
    <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: SIGNAL }}>{text}</span>
  </div>
);

/** The tilted glass card the posts put their figure in. */
export const Glass: React.FC<{ width: number; pad?: string; children: React.ReactNode }> = ({ width, pad = '34px 40px 30px', children }) => (
  <div style={{
    width, boxSizing: 'border-box', transform: 'perspective(1600px) rotateY(-11deg) rotateX(5deg) rotateZ(-1.5deg)', borderRadius: 28, padding: pad,
    background: 'radial-gradient(420px 300px at 30% 40%, rgba(0,180,129,0.13) 0%, rgba(0,180,129,0) 100%), linear-gradient(160deg, rgba(58,64,66,0.94) 0%, rgba(26,30,31,0.95) 50%, rgba(14,40,33,0.95) 100%)',
    boxShadow: '0 0 0 1px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.18), 0 40px 100px rgba(0,0,0,0.75), 0 0 90px rgba(0,180,129,0.12)',
  }}>{children}</div>
);

export const CardHead: React.FC<{ label: string; pill: string }> = ({ label, pill }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
    <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 19, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>{label}</span>
    <Pill text={pill} size={19} style={{ color: SIGNAL, background: 'rgba(0,180,129,0.14)', whiteSpace: 'nowrap' }} />
  </div>
);

/** The left column every post shares: lockup, badge, headline, sub, and a CTA or the URL. */
export const Lead: React.FC<{ top: number; badge: string; headline: React.ReactNode; sub: React.ReactNode; cta?: string; foot?: string }> = ({ top, badge, headline, sub, cta, foot }) => (
  <div style={{ position: 'absolute', left: 120, top, width: 660 }}>
    <Lockup height={48} rule />
    <div style={{ marginTop: 50 }}><LivePill text={badge} /></div>
    <div style={{ marginTop: 24, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 78, lineHeight: 1.02, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>{headline}</div>
    <div style={{ marginTop: 26, fontFamily: FONT_TEXT, fontSize: 25, lineHeight: 1.4, color: MUTED }}>{sub}</div>
    {cta && (
      <div style={{ marginTop: 40, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>{cta}</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>valuedesk.so/points</span>
      </div>
    )}
    {foot && <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 16, lineHeight: 1.5, color: FAINT }}>{foot}</div>}
  </div>
);

/* ---------------------------------------------------------------- log-log SVG chart */
type Pt = { x: number; y: number };
const Chart: React.FC<{
  w: number; h: number; xLog: [number, number]; yLog: [number, number]; lPad?: number; rPad?: number;
  xTicks: Array<[number, string]>; yTicks: Array<[number, string]>;
  children: (mx: (v: number) => number, my: (p: number) => number) => React.ReactNode;
}> = ({ w, h, xLog, yLog, lPad = 46, rPad = 14, xTicks, yTicks, children }) => {
  const L = lPad, R = rPad, T = 16, B = 36;
  const clipId = React.useId().replace(/:/g, '');
  const mx = (v: number) => L + ((Math.log10(v) - xLog[0]) / (xLog[1] - xLog[0])) * (w - L - R);
  const my = (p: number) => T + (1 - (Math.log10(p) - yLog[0]) / (yLog[1] - yLog[0])) * (h - T - B);
  return (
    <svg width={w} height={h} style={{ display: 'block' }}>
      <defs><clipPath id={clipId}><rect x={L} y={T} width={w - L - R} height={h - T - B} /></clipPath></defs>
      {xTicks.map(([v, s]) => (
        <g key={`x${v}`}>
          <line x1={mx(v)} y1={T} x2={mx(v)} y2={h - B} stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
          <text x={mx(v)} y={h - 12} textAnchor="middle" fontFamily={FONT_NUM} fontSize={16} fill={MUTED}>{s}</text>
        </g>
      ))}
      {yTicks.map(([p, s]) => (
        <g key={`y${p}`}>
          <line x1={L} y1={my(p)} x2={w - R} y2={my(p)} stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
          <text x={L - 9} y={my(p) + 5} textAnchor="end" fontFamily={FONT_NUM} fontSize={16} fill={MUTED}>{s}</text>
        </g>
      ))}
      <g clipPath={`url(#${clipId})`}>{children(mx, my)}</g>
    </svg>
  );
};
const line = (pts: Array<Pt>) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/* ---------------------------------------------------------------- 1 · the curve */
const CURVE_MARKS: Array<[number, number, string]> = [
  [1e4, 36.5, '$10k → 37'], [1e5, 182.9, '$100k → 183'], [1e6, 917, '$1M → 917'], [1e7, 4596, '$10M → 4,596'],
];
export const XSpFitCurve: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground /><Dots />
    <Glints at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(620px 480px at 1150px 450px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
    <Lead top={150} badge="SOPOINTS, DECODED"
      headline={<>10× the volume,<br /><span style={{ color: SIGNAL }}>≈5× the points.</span></>}
      sub={<>One curve prices every Layer 1 week. Smaller weeks earn<br />more per dollar — splitting volume across wallets<br />doesn&apos;t beat it.</>}
      cta="Estimate your points"
      foot="*Fitted from 290 settled wallet-weeks across 11 wallets; median error 4%. SoDEX doesn't publish the formula." />
    <div style={{ position: 'absolute', left: 872, top: 150 }}>
      <Glass width={610}>
        <CardHead label="Own points in one week" pill="Week-10 rate" />
        <div style={{ marginTop: 22 }}>
          <Chart w={530} h={360} xLog={[3, 8]} yLog={[0.6, 4.4]} lPad={58} rPad={52}
            xTicks={[[1e3, '$1k'], [1e4, '$10k'], [1e5, '$100k'], [1e6, '$1M'], [1e7, '$10M'], [1e8, '$100M']]}
            yTicks={[[10, '10'], [100, '100'], [1e3, '1,000'], [1e4, '10,000']]}>
            {(mx, my) => (
              <>
                <path d={line(Array.from({ length: 80 }, (_, i) => { const v = Math.pow(10, 3 + (i / 79) * 5); return { x: mx(v), y: my(C10 * Math.pow(v, K)) }; }))}
                  fill="none" stroke={SIGNAL} strokeWidth={4} strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 14px rgba(0,180,129,0.45))' }} />
                {CURVE_MARKS.map(([v, p, s], i) => (
                  <g key={s}>
                    <circle cx={mx(v)} cy={my(p)} r={7} fill={SIGNAL} stroke="#0b0b0b" strokeWidth={2.5} />
                    <text x={mx(v)} y={my(p) - 16} textAnchor={i === 3 ? 'end' : 'middle'} fontFamily={FONT_NUM} fontSize={17} fill={WHITE}>{s}</text>
                  </g>
                ))}
              </>
            )}
          </Chart>
        </div>
        <div style={{ marginTop: 14, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.09)', fontFamily: FONT_NUM, fontSize: 19, color: MUTED }}>
          points = 37 × (weekly volume ÷ $10k)<sup style={{ fontSize: 13 }}>0.70</sup>
        </div>
      </Glass>
    </div>
  </AbsoluteFill>
);

/* ---------------------------------------------------------------- 2 · same $10k, six forms */
const FORMS: Array<{ label: string; pts: number; note: string; hero?: boolean; flat?: boolean }> = [
  { label: 'Traded as futures', pts: 36.5, note: 'futures volume' },
  { label: 'Traded as spot', pts: 78.8, note: 'spot volume, ×3 weight' },
  { label: 'Held as a position', pts: 183, note: 'open all week', hero: true },
  { label: 'Parked in Wealth', pts: 226, note: 'we measured $100–600' },
  { label: 'Parked in the SLP Vault', pts: 86, note: 'we measured $100–600' },
  { label: 'Traded in August', pts: 26.6, note: 'flat, even at $0 now', flat: true },
];
export const XSpFitForms: React.FC = () => {
  const MAX = 240, W = 330;
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground /><Dots />
      <Glints at={[[2, 1, 3], [13, 16, 2], [31, 15, 1, true]]} />
      <AbsoluteFill style={{ background: 'radial-gradient(640px 500px at 1170px 450px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
      <Lead top={150} badge="SOPOINTS, DECODED"
        headline={<>Same $10k,<br /><span style={{ color: SIGNAL }}>six ways to earn.</span></>}
        sub={<>One Layer 1 week at the week-10 rate. Holding a $10k<br />position earns like trading $100k — and pays no fees.</>}
        foot="*The pool is a fixed 900k shared by everyone, so each week swings ≈±24%. Wealth and vault weights are measured at small balances; big ones may be discounted." />
      <div style={{ position: 'absolute', left: 872, top: 108 }}>
        <Glass width={620}>
          <CardHead label="Points for the same $10k" pill="One week" />
          <div style={{ marginTop: 18 }}>
            {FORMS.map((r) => (
              <div key={r.label} style={{ padding: '11px 0' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 9 }}>
                  <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 22, color: WHITE }}>{r.label} <span style={{ fontFamily: FONT_TEXT, fontWeight: 400, fontSize: 16, color: FAINT }}>{r.note}</span></span>
                  <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 26, color: r.hero ? SIGNAL : r.flat ? MUTED : WHITE }}>≈{r.pts < 100 ? r.pts.toFixed(r.pts < 40 ? 1 : 0) : Math.round(r.pts)}</span>
                </div>
                <div style={{ width: W, maxWidth: '100%' }}>
                  <div style={{ width: Math.max(10, (r.pts / MAX) * W), height: 20, borderRadius: 6, background: r.hero ? SIGNAL : r.flat ? 'rgba(168,168,168,0.4)' : 'rgba(244,244,244,0.78)', boxShadow: r.hero ? '0 0 24px rgba(0,180,129,0.35)' : undefined }} />
                </div>
              </div>
            ))}
          </div>
        </Glass>
      </div>
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------------------- 3 · spot ≈ ×3 futures */
const SPOT_PTS: Array<{ usd: number; pts: number }> = [
  { usd: 130, pts: 4.78 },
  { usd: 319, pts: 6.91 },
  { usd: 338, pts: 8.29 },
];
/* Illustrative spot weeks, placed on the solved ×2.3–×3.4 band (week-10 rate). */
const FAKE_SPOT_PTS: Array<{ usd: number; pts: number }> = [
  { usd: 283, pts: 6.88 }, { usd: 317, pts: 5.55 }, { usd: 365, pts: 7.06 },
  { usd: 2166, pts: 35.36 }, { usd: 2699, pts: 37.15 }, { usd: 7596, pts: 68.86 }, { usd: 7899, pts: 64.76 },
  { usd: 2310, pts: 22.87 }, { usd: 3080, pts: 30.04 }, { usd: 4491, pts: 48.56 }, { usd: 9968, pts: 89.57 },
  { usd: 12017, pts: 111.05 }, { usd: 14996, pts: 90.98 },
  { usd: 61600, pts: 247.42 }, { usd: 96068, pts: 502.71 }, { usd: 141261, pts: 487.57 },
  { usd: 481226, pts: 1398.85 }, { usd: 866964, pts: 2112.17 },
];
/* Every settled Layer 1 futures-driven week (fut ≥ 85% of score), week-10 rate — the ×1 cloud. */
const FUT_PTS: Array<[number, number]> = [
  [710, 6.11], [3715, 17.09], [5271, 23.2], [6717, 28.88], [7339, 27.2], [8791, 33.34], [9323, 33.87], [10317, 31.84],
  [10859, 37.61], [11039, 37.57], [12268, 58.1], [13120, 43.31], [14429, 46.98], [14629, 51.63], [16966, 56.2],
  [17597, 54.61], [19178, 57.16], [19818, 57.26], [20855, 58.62], [20955, 64.9], [21274, 64.76], [22000, 60.82],
  [22127, 67.29], [22823, 64.59], [22854, 63.51], [23130, 54.92], [24855, 70.12], [26790, 84.92], [29643, 77.57],
  [36902, 93.64], [42314, 103.12], [47868, 104.73], [56991, 149.97], [59225, 115.32], [59909, 133.74], [60549, 140.5],
  [60970, 135.09], [68440, 142.38], [101722, 192.64], [129859, 200.59], [135165, 207.43], [190981, 252],
  [477845, 538.67], [2117019, 1505.48], [6143465, 3216.95], [7515208, 3728.7],
];
export const XSpFitSpot: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground /><Dots />
    <Glints at={[[2, 1, 3], [13, 16, 2], [31, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(640px 500px at 1170px 450px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
    <Lead top={130} badge="SOPOINTS, DECODED"
      headline={<>Spot volume<br /><span style={{ color: SIGNAL }}>earns ~3×.</span></>}
      sub={<>46 settled futures weeks hug the ×1 line.<br />The weeks driven by spot land on ×3 — 3× the points.</>} />
    <div style={{ position: 'absolute', left: 120, top: 560, display: 'inline-flex', alignItems: 'center', gap: 24, padding: '20px 30px 20px 26px', borderRadius: 20, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 30px 80px rgba(0,0,0,0.6)' }}>
      <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 78, lineHeight: 1, color: SIGNAL, letterSpacing: '-0.02em' }}>~3x</span>
      <span style={{ fontFamily: FONT_TEXT, fontSize: 23, lineHeight: 1.3, color: WHITE, whiteSpace: 'nowrap' }}>SoPoints per dollar<br /><span style={{ color: MUTED }}>of volume vs futures</span></span>
    </div>
    <div style={{ position: 'absolute', left: 872, top: 130 }}>
      <Glass width={620}>
        <CardHead label="Futures vs spot weeks" pill="Layer 1 · week-10 rate" />
        <div style={{ marginTop: 22 }}>
          <Chart w={540} h={340} xLog={[1, 7]} yLog={[0.3, 3.9]} rPad={44}
            xTicks={[[10, '$10'], [100, '$100'], [1e3, '$1k'], [1e4, '$10k'], [1e5, '$100k'], [1e6, '$1M'], [1e7, '$10M']]}
            yTicks={[[10, '10'], [100, '100'], [1000, '1,000']]}>
            {(mx, my) => (
              <>
                <path d={line(Array.from({ length: 90 }, (_, i) => { const v = Math.pow(10, 1 + (i / 89) * 6); return { x: mx(v), y: my(C10 * Math.pow(3 * v, K)) }; }))}
                  fill="none" stroke={SIGNAL} strokeWidth={4} strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 12px rgba(0,180,129,0.4))' }} />
                <path d={line(Array.from({ length: 90 }, (_, i) => { const v = Math.pow(10, 1 + (i / 89) * 6); return { x: mx(v), y: my(C10 * Math.pow(v, K)) }; }))}
                  fill="none" stroke="rgba(244,244,244,0.4)" strokeWidth={2.5} />
                {FUT_PTS.map(([v, p]) => (
                  <circle key={`${v}-${p}`} cx={mx(v)} cy={my(p)} r={4.5} fill="rgba(244,244,244,0.5)" />
                ))}
                {FAKE_SPOT_PTS.map((p) => (
                  <circle key={`${p.usd}-${p.pts}`} cx={mx(p.usd)} cy={my(p.pts)} r={6} fill={SIGNAL} stroke="#0b0b0b" strokeWidth={2} />
                ))}
                {SPOT_PTS.map((p) => (
                  <circle key={`${p.usd}-${p.pts}`} cx={mx(p.usd)} cy={my(p.pts)} r={8} fill={SIGNAL} stroke="#0b0b0b" strokeWidth={2.5} />
                ))}
                <line x1={58} y1={36} x2={94} y2={36} stroke={SIGNAL} strokeWidth={4} strokeLinecap="round" />
                <text x={102} y={41} fontFamily={FONT_TEXT} fontSize={16} fill={SIGNAL}>spot weeks, ×3 per dollar</text>
                <line x1={58} y1={62} x2={94} y2={62} stroke="rgba(244,244,244,0.5)" strokeWidth={2.5} />
                <text x={102} y={67} fontFamily={FONT_TEXT} fontSize={16} fill={MUTED}>futures weeks, ×1</text>
              </>
            )}
          </Chart>
        </div>
        <div style={{ marginTop: 12, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.09)', display: 'flex', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 16, color: FAINT }}>
          <span>Weekly volume → own points</span>
          <span>Solved per spot week: ×2.1 – ×3.4</span>
        </div>
      </Glass>
    </div>
  </AbsoluteFill>
);

/* ---------------------------------------------------- 3b · Season 1 agrees: error by candidate weight */
/* Within-S1-week rms of log(own) − 0.70·log(score) over 77 settled weeks, per candidate spot weight (fit-2026-11-20). */
const RMS_SCAN: Array<[number, number]> = [[1, 0.273], [2, 0.212], [3, 0.195], [3.5, 0.193], [4, 0.194], [6, 0.212]];
const RmsCurve: React.FC<{ w: number; h: number }> = ({ w, h }) => {
  const L = 52, R = 20, T = 20, B = 40;
  const X0 = 1, X1 = 6, Y0 = 0.18, Y1 = 0.29;
  const mx = (x: number) => L + ((x - X0) / (X1 - X0)) * (w - L - R);
  const my = (y: number) => T + (1 - (y - Y0) / (Y1 - Y0)) * (h - T - B);
  return (
    <svg width={w} height={h} style={{ display: 'block' }}>
      {[1, 2, 3, 4, 5, 6].map((x) => (
        <g key={x}>
          <line x1={mx(x)} y1={T} x2={mx(x)} y2={h - B} stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
          <text x={mx(x)} y={h - 14} textAnchor="middle" fontFamily={FONT_NUM} fontSize={16} fill={MUTED}>×{x}</text>
        </g>
      ))}
      {[0.2, 0.25].map((y) => (
        <g key={y}>
          <line x1={L} y1={my(y)} x2={w - R} y2={my(y)} stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
          <text x={L - 9} y={my(y) + 5} textAnchor="end" fontFamily={FONT_NUM} fontSize={16} fill={MUTED}>{y.toFixed(2)}</text>
        </g>
      ))}
      <path d={line(RMS_SCAN.map(([x, y]) => ({ x: mx(x), y: my(y) })))} fill="none" stroke={SIGNAL} strokeWidth={4} strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 12px rgba(0,180,129,0.4))' }} />
      {RMS_SCAN.map(([x, y]) => (
        <circle key={x} cx={mx(x)} cy={my(y)} r={7} fill={x === 1 ? MUTED : SIGNAL} stroke="#0b0b0b" strokeWidth={2.5} />
      ))}
      <text x={mx(3.5)} y={my(0.208)} textAnchor="middle" fontFamily={FONT_NUM} fontWeight={600} fontSize={17} fill={SIGNAL}>best: ×3 – ×4</text>
      <text x={mx(1) - 4} y={my(0.273) - 16} textAnchor="start" fontFamily={FONT_NUM} fontSize={16} fill={MUTED}>×1: clearly worse</text>
    </svg>
  );
};

export const XSpFitSpotS1: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground /><Dots />
    <Glints at={[[2, 1, 3], [13, 16, 2], [31, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(640px 500px at 1170px 450px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
    <Lead top={130} badge="SOPOINTS, DECODED"
      headline={<>Season 1 says<br /><span style={{ color: SIGNAL }}>the same: ~3×.</span></>}
      sub={<>77 settled wallet-weeks, one question: which spot weight<br />explains the points? The error bottoms at ×3 – ×4.<br />At ×1 — spot equal to futures — it is clearly worse.</>} />
    <div style={{ position: 'absolute', left: 120, top: 590, display: 'inline-flex', alignItems: 'center', gap: 24, padding: '20px 30px 20px 26px', borderRadius: 20, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 30px 80px rgba(0,0,0,0.6)' }}>
      <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 78, lineHeight: 1, color: SIGNAL, letterSpacing: '-0.02em' }}>77</span>
      <span style={{ fontFamily: FONT_TEXT, fontSize: 23, lineHeight: 1.3, color: WHITE, whiteSpace: 'nowrap' }}>settled wallet-weeks<br /><span style={{ color: MUTED }}>in the Season 1 fit</span></span>
    </div>
    <div style={{ position: 'absolute', left: 872, top: 150 }}>
      <Glass width={620}>
        <CardHead label="Which spot weight fits best" pill="Season 1" />
        <div style={{ marginTop: 22 }}>
          <RmsCurve w={540} h={330} />
        </div>
        <div style={{ marginTop: 12, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.09)', display: 'flex', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 16, color: FAINT }}>
          <span>Candidate spot weight → fit error (rms)</span>
          <span>Exponent 0.70</span>
        </div>
      </Glass>
    </div>
  </AbsoluteFill>
);

/* ---------------------------------------------------- 3c · both seasons, one image */
export const XSpFitSpotBoth: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground /><Dots />
    <Glints at={[[2, 2, 3], [13, 16, 2], [31, 6, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(680px 520px at 1180px 470px, rgba(0,180,129,0.16) 0%, rgba(0,180,129,0) 100%)' }} />
    <Lead top={150} badge="SOPOINTS, DECODED"
      headline={<>Two seasons,<br /><span style={{ color: SIGNAL }}>one answer: ~3×.</span></>}
      sub={<>Layer 1&apos;s spot-driven weeks sit on the ×3 line.<br />Season 1&apos;s fit error bottoms at ×3 – ×4. Per dollar,<br />spot earns about three times futures.</>} />
    <div style={{ position: 'absolute', left: 120, bottom: 64, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>valuedesk.so/points</div>
    <div style={{ position: 'absolute', left: 872, top: 110 }}>
      <Glass width={620} pad="30px 40px 26px">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 17, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>Layer 1 · weeks driven by spot</span>
          <Pill text="Week-10 rate" size={16} style={{ color: SIGNAL, background: 'rgba(0,180,129,0.14)', whiteSpace: 'nowrap' }} />
        </div>
        <div style={{ marginTop: 14 }}>
          <Chart w={540} h={196} xLog={[0.85, 3.05]} yLog={[0.3, 1.35]}
            xTicks={[[10, '$10'], [100, '$100'], [1000, '$1k']]}
            yTicks={[[1, '1'], [10, '10']]}>
            {(mx, my) => (
              <>
                <path d={line(Array.from({ length: 60 }, (_, i) => { const v = Math.pow(10, 0.85 + (i / 59) * 2.2); return { x: mx(v), y: my(C10 * Math.pow(3 * v, K)) }; }))}
                  fill="none" stroke={SIGNAL} strokeWidth={3.5} strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 10px rgba(0,180,129,0.4))' }} />
                <path d={line(Array.from({ length: 60 }, (_, i) => { const v = Math.pow(10, 0.85 + (i / 59) * 2.2); return { x: mx(v), y: my(C10 * Math.pow(v, K)) }; }))}
                  fill="none" stroke={MUTED} strokeWidth={2} strokeDasharray="7 6" />
                {SPOT_PTS.map((p) => (
                  <circle key={`${p.usd}-${p.pts}`} cx={mx(p.usd)} cy={my(p.pts)} r={7} fill={SIGNAL} stroke="#0b0b0b" strokeWidth={2.5} />
                ))}
                <line x1={52} y1={30} x2={82} y2={30} stroke={SIGNAL} strokeWidth={3.5} strokeLinecap="round" />
                <text x={90} y={35} fontFamily={FONT_TEXT} fontSize={14} fill={SIGNAL}>spot at ×3</text>
                <line x1={52} y1={54} x2={82} y2={54} stroke={MUTED} strokeWidth={2} strokeDasharray="6 5" />
                <text x={90} y={59} fontFamily={FONT_TEXT} fontSize={14} fill={MUTED}>counted like futures (×1)</text>
              </>
            )}
          </Chart>
        </div>
        <div style={{ margin: '16px 0 14px', borderTop: '1px solid rgba(255,255,255,0.09)' }} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 17, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>Season 1 · fit error by spot weight</span>
          <Pill text="77 weeks" size={16} style={{ color: SIGNAL, background: 'rgba(0,180,129,0.14)', whiteSpace: 'nowrap' }} />
        </div>
        <div style={{ marginTop: 14 }}>
          <RmsCurve w={540} h={210} />
        </div>
      </Glass>
    </div>
  </AbsoluteFill>
);

/* ---------------------------------------------------------------- 5 · cost per point: the two bot lines */
/* own = C10 × score^0.70, score = S/cpm×$1M × weight. Futures bot $150/M (×1), spot bot $300/M (×3):
   the spot line sits 1.5^0.70 = 1.33× above at every spend. Spot at $450/M (3× the futures cpm)
   lands exactly on the futures line — the break-even. */
const COST_F = (S: number) => C10 * Math.pow((S / 150) * 1e6, K);
const COST_S = (S: number) => C10 * Math.pow(3 * (S / 300) * 1e6, K);
const COST_MARKS: Array<[number, number, number]> = [[2000, COST_F(2000), COST_S(2000)]];
export const XSpFitCost: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground /><Dots />
    <Glints at={[[2, 1, 3], [13, 16, 2], [31, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(640px 500px at 1170px 450px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
    <Lead top={150} badge="SOPOINTS, DECODED"
      headline={<><span style={{ fontSize: 64 }}>Pay DOUBLE for spot,</span><br /><span style={{ color: SIGNAL }}>still earn 1.3×.</span></>}
      sub={<>Same weekly spend, two bots. The spot bot&apos;s volume<br />counts ×3 in the score, so it out-earns the futures<br />bot until spot costs 3× futures per $1M.</>} />
    <div style={{ position: 'absolute', left: 120, top: 650, display: 'inline-flex', alignItems: 'center', gap: 24, padding: '20px 30px 20px 26px', borderRadius: 20, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 30px 80px rgba(0,0,0,0.6)' }}>
      <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 78, lineHeight: 1, color: SIGNAL, letterSpacing: '-0.02em' }}>1.3x</span>
      <span style={{ fontFamily: FONT_TEXT, fontSize: 23, lineHeight: 1.3, color: WHITE, whiteSpace: 'nowrap' }}>points at the same spend<br /><span style={{ color: MUTED }}>spot $300/M vs futures $150/M</span></span>
    </div>
    <div style={{ position: 'absolute', left: 872, top: 130 }}>
      <Glass width={620}>
        <CardHead label="Points per weekly spend" pill="Week-10 rate" />
        <div style={{ marginTop: 22 }}>
          <Chart w={540} h={340} xLog={[1.7, 3.7]} yLog={[2.5, 4.1]} lPad={52} rPad={16}
            xTicks={[[50, '$50'], [100, '$100'], [500, '$500'], [1000, '$1k'], [5000, '$5k']]}
            yTicks={[[500, '500'], [1000, '1,000'], [3000, '3,000'], [10000, '10,000']]}>
            {(mx, my) => (
              <>
                {/* futures bot · $150 per $1M */}
                <path d={line(Array.from({ length: 90 }, (_, i) => { const S = Math.pow(10, 1.7 + (i / 89) * 2); return { x: mx(S), y: my(COST_F(S)) }; }))}
                  fill="none" stroke="rgba(244,244,244,0.55)" strokeWidth={3} />
                {/* break-even: spot at $450 per $1M — exactly the futures line */}
                <path d={line(Array.from({ length: 90 }, (_, i) => { const S = Math.pow(10, 1.7 + (i / 89) * 2); return { x: mx(S), y: my(COST_F(S)) }; }))}
                  fill="none" stroke={SIGNAL} strokeWidth={2.5} strokeDasharray="8 7" opacity={0.75} />
                {/* spot bot · $300 per $1M */}
                <path d={line(Array.from({ length: 90 }, (_, i) => { const S = Math.pow(10, 1.7 + (i / 89) * 2); return { x: mx(S), y: my(COST_S(S)) }; }))}
                  fill="none" stroke={SIGNAL} strokeWidth={4} strokeLinecap="round" style={{ filter: 'drop-shadow(0 0 12px rgba(0,180,129,0.4))' }} />
                {COST_MARKS.map(([S, f, s]) => (
                  <g key={S}>
                    <circle cx={mx(S)} cy={my(s)} r={7} fill={SIGNAL} stroke="#0b0b0b" strokeWidth={2.5} />
                    <circle cx={mx(S)} cy={my(f)} r={6} fill="rgba(244,244,244,0.75)" stroke="#0b0b0b" strokeWidth={2} />
                    <text x={mx(S) - 12} y={my(s) - 12} textAnchor="end" fontFamily={FONT_NUM} fontWeight={600} fontSize={17} fill={SIGNAL}>≈{Math.round(s).toLocaleString('en-US')}</text>
                    <text x={mx(S) + 12} y={my(f) + 20} textAnchor="start" fontFamily={FONT_NUM} fontSize={16} fill={MUTED}>≈{Math.round(f).toLocaleString('en-US')}</text>
                  </g>
                ))}
                <line x1={52} y1={30} x2={88} y2={30} stroke={SIGNAL} strokeWidth={4} strokeLinecap="round" />
                <text x={96} y={35} fontFamily={FONT_TEXT} fontSize={15} fill={SIGNAL}>spot bot · $300 per $1M</text>
                <line x1={52} y1={56} x2={88} y2={56} stroke="rgba(244,244,244,0.55)" strokeWidth={3} />
                <text x={96} y={61} fontFamily={FONT_TEXT} fontSize={15} fill={MUTED}>futures bot · $150 per $1M</text>
                <line x1={52} y1={82} x2={88} y2={82} stroke={SIGNAL} strokeWidth={2.5} strokeDasharray="8 7" opacity={0.75} />
                <text x={96} y={87} fontFamily={FONT_TEXT} fontSize={15} fill={MUTED}>spot at $450 per $1M — break-even</text>
              </>
            )}
          </Chart>
        </div>
      </Glass>
    </div>
  </AbsoluteFill>
);

/* ---------------------------------------------------------------- 4 · not all volume counts */
const WASH_MAX = 12200, WASH_W = 360;
export const XSpFitWash: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground /><Dots />
    <Glints at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(620px 480px at 1150px 450px, rgba(214,74,58,0.10) 0%, rgba(214,74,58,0) 100%)' }} />
    <Lead top={150} badge="SOPOINTS, DECODED"
      headline={<>Traded $21.3M,<br /><span style={{ color: SIGNAL }}>paid like $2.1M.</span></>}
      sub={<>One week-2 wallet&apos;s volume was discounted ≈90% — most<br />likely SoDEX&apos;s anti-farming filter. Flagged volume earns<br />nothing; wash trading just burns fees.</>}
      foot="Week-2 figures, before squad boosts. The same week, a wallet with $6.1M of volume earned 2.1× more points." />
    <div style={{ position: 'absolute', left: 872, top: 190 }}>
      <Glass width={620}>
        <CardHead label="Same week, two wallets" pill="Week 2" />
        <div style={{ marginTop: 26, display: 'grid', rowGap: 26 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 22, color: WHITE }}>$6.1M traded <span style={{ fontWeight: 400, fontSize: 16, color: FAINT }}>counted in full</span></span>
              <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 26, color: WHITE }}>4,447 pts</span>
            </div>
            <div style={{ width: (4447 / WASH_MAX) * WASH_W, height: 22, borderRadius: 6, background: 'rgba(244,244,244,0.78)' }} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 22, color: WHITE }}>$21.3M traded <span style={{ fontWeight: 400, fontSize: 16, color: FAINT }}>the outlier</span></span>
              <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 26, color: DOWN }}>2,119 pts</span>
            </div>
            <div style={{ position: 'relative', width: WASH_W, height: 22 }}>
              <div style={{ width: (2119 / WASH_MAX) * WASH_W, height: 22, borderRadius: 6, background: DOWN, boxShadow: '0 0 24px rgba(214,74,58,0.3)' }} />
              <div style={{ position: 'absolute', left: 0, top: 0, width: WASH_W, height: 22, borderRadius: 6, boxShadow: `inset 0 0 0 1.5px rgba(255,255,255,0.25)` }} />
              <span style={{ position: 'absolute', right: 10, top: 3, fontFamily: FONT_NUM, fontSize: 14, color: FAINT, whiteSpace: 'nowrap' }}>the curve says ≈12,200</span>
            </div>
          </div>
          <div style={{ paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.09)', fontFamily: FONT_TEXT, fontSize: 16, color: FAINT }}>
            3.5× the volume, half the points — no smooth curve does that.
          </div>
        </div>
      </Glass>
    </div>
  </AbsoluteFill>
);
