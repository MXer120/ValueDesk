/**
 * The SoPoints launch film's own scenes (owner 2026-11-16), on the first film's ground: ink, dot grid,
 * ghost letters, the tape's real figures in the corners.
 *
 *   SpTitle   the logo tile opens, then "New on ValueDesk" typed over "SoPoints"
 *   Decode    what is known of SoDEX's formula (fitted from real week lists, memory sopoints-formula),
 *             the unknown part lit, and why signing in helps
 *   SpOutro   the lockup and where to go
 */
import React from 'react';
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from 'remotion';
import { FAINT, FONT_DISPLAY, FONT_NUM, FONT_TEXT, INK, MUTED, PAPER, SIGNAL, WHITE } from './brand';
import { BlockWipe, DotGrid, GhostLetters, Ground, IN, Lockup, Mark, MicroData, Typed, tween } from './kit';
import { TAPE } from './shots';
import { LogoOpen } from './scenes';

export const Rise: React.FC<{ at: number; until?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, until, children, style }) => {
  const f = useCurrentFrame();
  const k = tween(f, at, at + 22, 0, 1);
  const out = until === undefined ? 0 : tween(f, until - 14, until, 0, 1, IN);
  return <div style={{ opacity: k * (1 - out), filter: `blur(${(1 - k) * 10 + out * 12}px)`, transform: `translateY(${(1 - k) * 18}px)`, ...style }}>{children}</div>;
};

export const InkGround: React.FC<{ seed: string }> = ({ seed }) => (
  <>
    <Ground tone="ink" />
    <DotGrid tone="ink" seed={seed} opacity={0.8} />
    <GhostLetters />
    <MicroData rows={TAPE.slice(0, 5)} at={{ right: 64, top: 54 }} from={10} />
    <MicroData rows={TAPE.slice(5)} at={{ right: 64, bottom: 54 }} from={24} />
  </>
);

/** "SoPoints" with a light passing through it, as the first film's lines. */
export const SheenWord: React.FC<{ text: string; at: number; len: number; size: number }> = ({ text, at, len, size }) => {
  const f = useCurrentFrame();
  const sweep = interpolate(f, [at + 10, len], [-40, 150], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <div style={{
      fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: size, letterSpacing: '-0.045em', lineHeight: 1, whiteSpace: 'nowrap', color: 'transparent',
      backgroundImage: `linear-gradient(100deg, ${WHITE} ${sweep - 30}%, #6f6f6f ${sweep - 8}%, #fff ${sweep}%, #6f6f6f ${sweep + 8}%, ${WHITE} ${sweep + 30}%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text',
    }}>{text}</div>
  );
};

const Title: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <InkGround seed="sp-title" />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + (f / len) * 0.03})` }}>
        <div style={{ marginBottom: 30, minHeight: 44 }}><Typed text="New on ValueDesk" start={10} cps={20} size={38} weight={500} color={MUTED} /></div>
        <Rise at={34}><SheenWord text="SoPoints" at={34} len={len} size={196} /></Rise>
        <Rise at={70} style={{ marginTop: 34, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 38, color: MUTED }}>Your SoDEX points, week by week.</Rise>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const SpTitle: React.FC<{ len: number }> = ({ len }) => {
  const half = Math.round(len * 0.42);
  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <Sequence from={0} durationInFrames={half} layout="none"><LogoOpen len={half} /></Sequence>
      <Sequence from={half} durationInFrames={len - half} layout="none"><Title len={len - half} /></Sequence>
      <BlockWipe start={half - 28} len={28} color={INK} flick={PAPER} seed="sp-title" open={false} />
    </AbsoluteFill>
  );
};

/** The short film's opener (2026-11-27, new page): no logo tile, straight to the word. */
export const SpNewTitle: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <InkGround seed="sp2-title" />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + (f / len) * 0.03})` }}>
        <div style={{ marginBottom: 30, minHeight: 44 }}><Typed text="The new page" start={4} cps={22} size={38} weight={500} color={MUTED} /></div>
        <Rise at={20}><SheenWord text="SoPoints" at={20} len={len} size={196} /></Rise>
        <Rise at={50} style={{ marginTop: 34, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 38, color: MUTED }}>Your tier, your week, your squad.</Rise>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/*
 * Earn more as notifications (owner 2026-11-27: "a shot of valuedesk showing opportunities to earn more or more
 * efficiently. All we have, but not as the element"). The rows are the page's own Earn more list for the film wallet
 * (capture/sopoints2.mts levers -> takes/sp2-levers.json, 2026-11-27): titles, lines and points a week as the app
 * computed them.
 */
const LEVERS: Array<{ t: string; l: string; v: string; icon: 'swap' | 'bars' | 'bot' | 'bolt' | 'clock' | 'squad' }> = [
  { t: 'Move $100K from futures to spot', l: 'Spot volume counts more than futures', v: '+208', icon: 'swap' },
  { t: 'Trade $200K more futures', l: 'Volume earns less per dollar as it grows', v: '+208', icon: 'bars' },
  { t: 'Start a bot on ETH', l: 'About $200K a week for you, around the clock', v: '+208', icon: 'bot' },
  { t: 'Trade on boosted markets, ×1.2', l: 'NVDA, GOOGL, AMZN and more count ×1.2', v: '+95', icon: 'bolt' },
  { t: 'Hold $5,000 more, all week', l: 'An open position counts every hour it is open', v: '+54', icon: 'clock' },
  { t: 'Next squad step, +20%', l: 'Lifts every point, invited ones too', v: '+41', icon: 'squad' },
];
const LeverIcon: React.FC<{ k: (typeof LEVERS)[number]['icon'] }> = ({ k }) => {
  const p = { fill: 'none', stroke: SIGNAL, strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg width={30} height={30} viewBox="0 0 24 24">
      {k === 'swap' && <><path {...p} d="M4 8h14l-3-3" /><path {...p} d="M20 16H6l3 3" /></>}
      {k === 'bars' && <><path {...p} d="M5 20V13" /><path {...p} d="M12 20V8" /><path {...p} d="M19 20V4" /></>}
      {k === 'bot' && <><rect {...p} x="5" y="8" width="14" height="11" rx="3" /><path {...p} d="M12 4v4M9.5 13h.01M14.5 13h.01" /></>}
      {k === 'bolt' && <path {...p} d="M13 3 5 14h6l-1 7 8-11h-6z" />}
      {k === 'clock' && <><circle {...p} cx="12" cy="12" r="8" /><path {...p} d="M12 8v4l3 2" /></>}
      {k === 'squad' && <><circle {...p} cx="9" cy="9" r="3" /><circle {...p} cx="16.5" cy="10" r="2.5" /><path {...p} d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5M15 14.6c2.3 0 4.2 1.4 5 4.4" /></>}
    </svg>
  );
};
/**
 * Every lever the page has, as a tilted wall of cards drifting in columns (owner 2026-11-28: "a shot more similar to"
 * the launch film's "Build your own desk." wall; headline about stacking SoPoints more efficiently). The figures are
 * the page's own Earn more rows for the demo wallet.
 */
const WALL_EXTRA: Array<(typeof LEVERS)[number]> = [{ t: 'Invite traders', l: 'You get 25% of what they earn', v: '25%', icon: 'squad' }];
const LeverTile: React.FC<{ x: (typeof LEVERS)[number]; w: number; h: number }> = ({ x, w, h }) => (
  <div style={{ width: w, height: h, boxSizing: 'border-box', padding: '26px 28px', borderRadius: 22, display: 'flex', flexDirection: 'column', background: 'linear-gradient(165deg, #1c1c1c, #111 80%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.11), 0 30px 70px rgba(0,0,0,0.7)' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <span style={{ width: 52, height: 52, flex: 'none', borderRadius: 16, display: 'grid', placeItems: 'center', background: 'rgba(0,180,129,0.12)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.35)' }}><LeverIcon k={x.icon} /></span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontFamily: FONT_TEXT, fontSize: 17, color: FAINT, letterSpacing: '0.02em' }}><Mark size={15} /> ValueDesk · SoPoints</span>
    </div>
    <div style={{ marginTop: 20, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 30, lineHeight: 1.15, color: WHITE }}>{x.t}</div>
    <div style={{ marginTop: 8, fontFamily: FONT_TEXT, fontSize: 20, lineHeight: 1.3, color: MUTED }}>{x.l}</div>
    <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'baseline', gap: 10 }}>
      <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 54, color: SIGNAL, lineHeight: 1 }}>{x.v}</span>
      <span style={{ fontFamily: FONT_TEXT, fontSize: 19, color: FAINT }}>{x.v.endsWith('%') ? 'of their points' : 'points a week'}</span>
    </div>
  </div>
);
export const SpLevers: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const inn = tween(f, 0, 30, 0, 1);
  const out = tween(f, len - 12, len, 1, 0, IN);
  const all = [...LEVERS, ...WALL_EXTRA];
  const columns = 4;
  const W = 500;
  const H = 330;
  const gap = 34;
  const drift = 55;
  const cols = Array.from({ length: columns }, (_, c) => all.map((_, i) => all[(i * 3 + c * 2) % all.length]!));
  const total = all.length * (H + gap);
  return (
    <AbsoluteFill style={{ background: '#050505' }}>
      <AbsoluteFill style={{ opacity: inn * out, WebkitMaskImage: 'radial-gradient(40% 54% at 61% 50%, #000 62%, transparent 100%)', maskImage: 'radial-gradient(40% 54% at 61% 50%, #000 62%, transparent 100%)', perspective: 3000, perspectiveOrigin: '60% 50%' }}>
        <div style={{ position: 'absolute', left: 1230 - (columns * (W + gap)) / 2, top: 540 - 2000, height: 4000, transform: `rotateX(38deg) rotateZ(-20deg) scale(${tween(f, 0, len, 0.95, 1.02, (x) => x)})`, transformStyle: 'preserve-3d', display: 'flex', gap, transformOrigin: '50% 50%' }}>
          {cols.map((col, c) => {
            const dir = c % 2 ? 1 : -1;
            const y = ((((f / 60) * drift * dir + c * 170) % total) + total) % total - total / 2;
            return (
              <div key={c} style={{ width: W, display: 'flex', flexDirection: 'column', gap, transform: `translateY(${(4000 - total * 3) / 2 + y}px)`, height: total * 3, flex: 'none' }}>
                {[...col, ...col, ...col].map((x, i) => <LeverTile key={i} x={x} w={W} h={H} />)}
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'linear-gradient(90deg, #050505 0%, #050505 26%, #05050500 50%)' }} />
      <div style={{ position: 'absolute', left: 90, top: 0, bottom: 0, width: 700, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <Rise at={4}><div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 86, lineHeight: 1.02, letterSpacing: '-0.045em', color: WHITE }}>Stack SoPoints,<br />more efficiently.</div></Rise>
        <Rise at={20} style={{ marginTop: 26, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 32, lineHeight: 1.35, color: MUTED }}>Every way to earn more,<br />sized to your week.</Rise>
      </div>
    </AbsoluteFill>
  );
};

/** The part of the formula that is known, then the part that is not, then the ask. */
export const Decode: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const q = 0.55 + 0.45 * Math.abs(Math.sin(f / 14));
  const term = (t: string, c = WHITE) => <span style={{ color: c }}>{t}</span>;
  const ask = Math.round(len * 0.58);
  return (
    <AbsoluteFill>
      <InkGround seed="sp-decode" />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Rise at={4} until={ask} style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 36, color: MUTED, marginBottom: 46 }}>SoDEX doesn&apos;t publish the formula.</Rise>
        <Rise at={18} until={ask} style={{ fontFamily: FONT_NUM, fontSize: 64, letterSpacing: '-0.02em', color: MUTED, whiteSpace: 'nowrap' }}>
          {term('points')} = ({term('own')} + {term('referral')}) × (1 + {term('squad', SIGNAL)})
        </Rise>
        <Rise at={46} until={ask} style={{ marginTop: 30, fontFamily: FONT_NUM, fontSize: 64, letterSpacing: '-0.02em', color: MUTED, whiteSpace: 'nowrap' }}>
          {term('own')} = f(volume, spot, OI, holdings) <span style={{ color: SIGNAL, opacity: q, textShadow: `0 0 ${24 * q}px rgba(0,180,129,0.9)` }}>?</span>
        </Rise>
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Rise at={ask} style={{ fontFamily: FONT_DISPLAY, fontWeight: 500, fontSize: 84, letterSpacing: '-0.035em', color: WHITE, textAlign: 'center', lineHeight: 1.08 }}>
          We&apos;re decoding it.
        </Rise>
        <Rise at={ask + 22} style={{ marginTop: 30, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 40, color: MUTED, textAlign: 'center' }}>
          Every wallet that checks its SoPoints helps.
        </Rise>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const SpOutro: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const built = interpolate(f, [6, 50], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const wide = tween(f, 40, 84, 0, 1);
  return (
    <AbsoluteFill>
      <InkGround seed="sp-end" />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + (f / len) * 0.03})` }}>
        <Lockup height={128} rule reveal={wide} built={built} />
        <Rise at={96} style={{ marginTop: 60, display: 'flex', alignItems: 'center', gap: 18 }}>
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 38, color: MUTED }}>See your SoPoints</span>
          <span style={{ padding: '12px 26px', borderRadius: 999, background: 'rgba(0,180,129,0.14)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.4)', fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 36, color: SIGNAL }}>valuedesk.so/points</span>
        </Rise>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
