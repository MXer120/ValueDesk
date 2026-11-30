/**
 * Launch GIFs (owner 2026-11-27): "start at the order panel, selecting and placing, values filled in, then switch to a
 * very simple launch graphic".
 *
 * Trailing stop: part 1 is the real ticket (take t-trail-place, capture/demo.mts on the demo desk): Trailing stop
 * picked from the order types, 0.5 BTC and a 1.5% trail typed, Start pressed. Part 2 is the card: the name, one line,
 * and a drawn sketch of what the order does (a Long trail: the stop follows the price down and buys when it turns).
 * The sketch is a diagram of the mechanism, not market data, so it carries no figures.
 *
 *   node marketing/video/capture/gif.mjs gif-trailing
 */
import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { FONT_DISPLAY, FONT_TEXT, INK, MUTED, SIGNAL, URL, WHITE } from './brand';
import { Lockup } from './kit';

export const GIF_FPS = 30;
const PART1 = 176; // the ticket, take 0.3-9.7 s at 1.6x
const SWAP = 14; // ticket out, card in
const PART2 = 120; // the card, held
export const TRAILING_FRAMES = PART1 + PART2;

/** The ticket in the 1920x1080 take. */
const TICKET = { x: 1535, y: 60, w: 381, h: 671 };
const TAKE_FRAMES = 750;
const TAKE_FPS = 60;
const ease = Easing.bezier(0.22, 1, 0.36, 1);

const Ground: React.FC = () => (
  <>
    <AbsoluteFill style={{ background: `radial-gradient(90% 75% at 50% 18%, #191919 0%, ${INK} 72%)` }} />
    <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.1) 1.2px, transparent 1.5px)', backgroundSize: '38px 38px', backgroundPosition: '19px 19px' }} />
  </>
);

const Ticket: React.FC<{ f: number }> = ({ f }) => {
  const t = 0.3 + (Math.min(f, PART1) / GIF_FPS) * 1.6;
  const n = Math.min(TAKE_FRAMES, Math.max(1, Math.round(t * TAKE_FPS) + 1));
  const H = 610;
  const k = H / TICKET.h;
  const W = Math.round(TICKET.w * k);
  const out = interpolate(f, [PART1 - SWAP, PART1], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
  const zin = interpolate(f, [0, 30], [0.96, 1], { extrapolateRight: 'clamp', easing: ease });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: 1 - out, filter: `blur(${out * 10}px)`, transform: `scale(${zin * (1 + out * 0.06)})` }}>
      <div style={{ position: 'relative', width: W, height: H, borderRadius: 16, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 40px 90px rgba(0,0,0,0.8), 0 0 80px rgba(0,180,129,0.12)' }}>
        <Img src={staticFile(`footage/t-trail-place/f${String(n).padStart(5, '0')}.jpg`)} style={{ position: 'absolute', left: -TICKET.x * k, top: -TICKET.y * k, width: 1920 * k, height: 1080 * k, maxWidth: 'none' }} />
      </div>
    </AbsoluteFill>
  );
};

/** The sketch: price falls, the stop follows above it, the price turns up through the stop: buy. */
const PRICE: Array<[number, number]> = [[0, 30], [60, 44], [110, 40], [170, 78], [220, 72], [280, 112], [330, 120], [370, 104], [400, 116], [430, 90], [470, 70], [520, 46]];
const Sketch: React.FC<{ f: number }> = ({ f }) => {
  const p = interpolate(f, [8, 80], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.quad) });
  const X = 520 * p;
  const yAt = (x: number) => {
    for (let i = 1; i < PRICE.length; i++) {
      const [x0, y0] = PRICE[i - 1]!;
      const [x1, y1] = PRICE[i]!;
      if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
    return PRICE[PRICE.length - 1]![1];
  };
  // The stop: the running low (max y) minus a fixed gap, stepped; frozen once the price crosses it.
  const GAP = 32;
  const steps: Array<[number, number]> = [];
  let low = yAt(0);
  let fired: [number, number] | null = null;
  for (let x = 0; x <= 520; x += 4) {
    const y = yAt(x);
    low = Math.max(low, y);
    const stop = low - GAP;
    if (!fired && y <= stop && x > 300) fired = [x, stop];
    if (fired) break;
    steps.push([x, stop]);
  }
  const priceD = PRICE.filter(([x]) => x <= X).map(([x, y]) => `${x},${y}`).join(' ') + ` ${X},${yAt(X)}`;
  const stopD = steps.filter(([x]) => x <= X).map(([x, y]) => `${x},${y}`).join(' ');
  const hit = fired && X >= fired[0];
  const pop = fired ? interpolate(X, [fired[0], fired[0] + 30], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  return (
    <svg width={560} height={170} viewBox="-20 -10 560 170" style={{ overflow: 'visible' }}>
      <polyline points={stopD} fill="none" stroke={SIGNAL} strokeWidth={3} strokeDasharray="7 6" strokeLinecap="round" />
      <polyline points={priceD} fill="none" stroke={WHITE} strokeWidth={3.2} strokeLinejoin="round" strokeLinecap="round" />
      {hit && fired && (
        <g transform={`translate(${fired[0]} ${fired[1]})`} opacity={pop}>
          <circle r={9 + pop * 3} fill={SIGNAL} />
          <circle r={18 + pop * 10} fill="none" stroke={SIGNAL} strokeOpacity={0.5 * (1 - pop) + 0.15} strokeWidth={2} />
          <g transform={`translate(18 -38) scale(${0.85 + pop * 0.15})`}>
            <rect x={0} y={0} width={74} height={32} rx={16} fill={SIGNAL} />
            <text x={37} y={22} textAnchor="middle" fontFamily={FONT_TEXT} fontWeight={600} fontSize={17} fill={INK}>Buy</text>
          </g>
        </g>
      )}
      <text x={-20} y={165} fontFamily={FONT_TEXT} fontSize={15} fill={MUTED}>— price</text>
      <text x={70} y={165} fontFamily={FONT_TEXT} fontSize={15} fill={SIGNAL}>- - stop, following</text>
    </svg>
  );
};

const Card: React.FC<{ f: number }> = ({ f }) => {
  const k = interpolate(f, [0, 18], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
  const k2 = interpolate(f, [8, 28], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <AbsoluteFill style={{ background: 'radial-gradient(520px 340px at 600px 470px, rgba(0,180,129,0.12) 0%, rgba(0,180,129,0) 100%)', opacity: k }} />
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: k, transform: `translateY(${(1 - k) * 16}px)`, filter: `blur(${(1 - k) * 8}px)` }}>
        <Lockup height={30} rule />
        <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 92, lineHeight: 1, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
          Trailing <span style={{ color: SIGNAL }}>stop.</span>
        </div>
        <div style={{ marginTop: 18, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED, whiteSpace: 'nowrap', opacity: k2 }}>The stop follows the price. When it turns, your order fills.</div>
      </div>
      <div style={{ marginTop: 34, opacity: k2 }}><Sketch f={f} /></div>
      <div style={{ position: 'absolute', bottom: 34, fontFamily: FONT_TEXT, fontSize: 19, color: MUTED, opacity: k2 }}>{URL}</div>
    </AbsoluteFill>
  );
};

export const GifTrailing: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground />
      {f < PART1 && <Ticket f={f} />}
      {f >= PART1 - SWAP / 2 && <Card f={f - (PART1 - SWAP / 2)} />}
    </AbsoluteFill>
  );
};
