/**
 * Three logo proposals and three X banners, all dark (owner 2026-11-06: "the logo should actually be
 * different", "all in dark mode"). Each banner carries its own logo, so each is a set to judge whole.
 *
 *   Candles  five candlesticks fall and recover: the V is a price dipping and coming back
 *   Rebound  one bold V, the rising arm longer and green
 *   Levels   a V cut from liquidation levels in the heatmap's ramp
 */
import React from 'react';
import { AbsoluteFill, Img, random, staticFile } from 'remotion';
import { FONT_DISPLAY, HEAT, INK, INK_2, SIGNAL, WHITE } from './brand';
import { HeatLight, Rect, Ribbed, fit } from './kit';
import { P } from './shots';

export type LogoName = 'candles' | 'rebound' | 'levels';

const Candles: React.FC<{ size: number }> = ({ size }) => {
  const X = [13, 31.5, 50, 68.5, 87];
  const Y = [12, 32, 54, 32, 12];
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ display: 'block', overflow: 'visible' }} aria-hidden>
      {X.map((x, i) => {
        const c = i < 2 ? WHITE : SIGNAL;
        return (
          <g key={i}>
            <rect x={x - 1.6} y={Y[i]! - 1} width={3.2} height={38} rx={1.6} fill={c} />
            <rect x={x - 6.5} y={Y[i]! + 7} width={13} height={22} rx={3.4} fill={c} />
          </g>
        );
      })}
    </svg>
  );
};

const Rebound: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 100 100" style={{ display: 'block', overflow: 'visible' }} aria-hidden>
    <path d="M8 26 H31 L50 66 L38.5 90 Z" fill={WHITE} strokeLinejoin="round" stroke={WHITE} strokeWidth={2} />
    <path d="M38.5 90 H60 L94 8 H71 Z" fill={SIGNAL} strokeLinejoin="round" stroke={SIGNAL} strokeWidth={2} />
  </svg>
);

const RAMP = ['#4a63a8', '#3b7f9e', '#21918c', '#35ab7d', '#5ec962', '#a6db4a', '#d9e238', '#fde725'];
const Levels: React.FC<{ size: number }> = ({ size }) => {
  const id = `lv${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ display: 'block', overflow: 'visible' }} aria-hidden>
      <defs><clipPath id={id}><path d="M6 12 H33 L50 58 L67 12 H94 L60 92 H40 Z" /></clipPath></defs>
      <g clipPath={`url(#${id})`}>
        {RAMP.map((c, i) => <rect key={i} x={0} y={12 + i * 10} width={100} height={7.2} fill={c} />)}
      </g>
    </svg>
  );
};

export const LogoMark: React.FC<{ name: LogoName; size: number }> = ({ name, size }) => (name === 'candles' ? <Candles size={size} /> : name === 'rebound' ? <Rebound size={size} /> : <Levels size={size} />);

const Lock: React.FC<{ name: LogoName; height: number }> = ({ name, height }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: height * 0.3 }}>
    <LogoMark name={name} size={height} />
    <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: height * 0.82, letterSpacing: '-0.03em', lineHeight: 1, color: WHITE }}>ValueDesk</span>
  </div>
);

/* ---- logos: the tile for a profile picture (safe in a circle), the bare mark, the lockup ---- */
export const LogoTile: React.FC<{ name: LogoName }> = ({ name }) => (
  <AbsoluteFill style={{ background: INK_2, alignItems: 'center', justifyContent: 'center' }}><LogoMark name={name} size={600} /></AbsoluteFill>
);
export const LogoBare: React.FC<{ name: LogoName }> = ({ name }) => (
  <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}><LogoMark name={name} size={920} /></AbsoluteFill>
);
export const LogoLockup: React.FC<{ name: LogoName }> = ({ name }) => (
  <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}><Lock name={name} height={190} /></AbsoluteFill>
);

/* ---- banners, 1500x500. X covers the lower left with the profile picture and crops top and bottom on
   some screens, so what matters sits in the middle band. ---- */
const Frame: React.FC<{ shot: string; rect: Rect; box: Rect }> = ({ shot, rect, box }) => {
  const b = fit(rect, box);
  const k = b.width / rect.width;
  return (
    <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.width, height: b.height, overflow: 'hidden', borderRadius: 12, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 24px 70px rgba(0,0,0,0.65)' }}>
      <Img src={staticFile(`stills/${shot}.jpg`)} style={{ position: 'absolute', left: -rect.x * k, top: -rect.y * k, width: 1920 * k, height: 1080 * k, maxWidth: 'none' }} />
    </div>
  );
};
const Dots: React.FC = () => <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.08) 1.2px, transparent 1.5px)', backgroundSize: '36px 36px', backgroundPosition: '18px 18px' }} />;
const Line: React.FC<{ size: number }> = ({ size }) => <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: size, letterSpacing: '-0.035em', lineHeight: 1.04, color: '#fff' }}>The market,<br />on one desk.</div>;

/** With Candles: the product itself, a whole heatmap panel. */
export const BannerDesk: React.FC = () => (
  <AbsoluteFill style={{ background: `radial-gradient(90% 120% at 70% 10%, #1b1b1b 0%, ${INK} 70%)` }}>
    <Dots />
    <Frame shot="heatmap" rect={P.heatmap!.lqm!} box={{ x: 740, y: 44, width: 700, height: 412 }} />
    <div style={{ position: 'absolute', left: 90, top: 96 }}><Lock name="candles" height={76} /></div>
    <div style={{ position: 'absolute', left: 92, top: 208 }}><Line size={54} /></div>
  </AbsoluteFill>
);

/** With Rebound: heat through ribbed glass, coming out of the dark. */
export const BannerGlass: React.FC = () => (
  <AbsoluteFill style={{ background: INK }}>
    <AbsoluteFill style={{ WebkitMaskImage: 'linear-gradient(100deg, transparent 34%, #000 78%)', maskImage: 'linear-gradient(100deg, transparent 34%, #000 78%)' }}>
      <Ribbed rib={22} strips={30} width={1500} height={500} phase={1.2} shade={0.2}><HeatLight phase={2.4} spread={1.5} /></Ribbed>
    </AbsoluteFill>
    <div style={{ position: 'absolute', left: 90, top: 96 }}><Lock name="rebound" height={76} /></div>
    <div style={{ position: 'absolute', left: 92, top: 208 }}><Line size={54} /></div>
  </AbsoluteFill>
);

/** With Levels: a field of liquidation levels, thin to hot, on ink. */
export const BannerLevels: React.FC = () => (
  <AbsoluteFill style={{ background: INK }}>
    <Dots />
    {Array.from({ length: 24 }, (_, i) => {
      const y = 22 + i * 19.5;
      const n = random(`l${i}`);
      const n2 = random(`m${i}`);
      const heat = n * n;
      const c = HEAT[Math.min(4, 1 + Math.floor(heat * 4))]!;
      const x = 640 + n2 * 300;
      return <div key={i} style={{ position: 'absolute', left: x, right: 0, top: y, height: 3 + heat * 9, borderRadius: '4px 0 0 4px', background: `linear-gradient(90deg, ${c}00, ${c} 30%)` }} />;
    })}
    <div style={{ position: 'absolute', left: 90, top: 96 }}><Lock name="levels" height={76} /></div>
    <div style={{ position: 'absolute', left: 92, top: 208 }}><Line size={54} /></div>
  </AbsoluteFill>
);

export { HEAT };
