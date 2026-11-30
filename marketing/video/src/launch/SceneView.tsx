/** Draws one timeline entry. */
import { WlOutro, WlTitle } from './wealthFilm';
import React from 'react';
import { AbsoluteFill, Easing, Img, Sequence, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { FONT_DISPLAY, FONT_TEXT, INK, PAPER } from './brand';
import { BlockWipe, DotGrid, GhostLetters, Ground, IN, MicroData, tween } from './kit';
import { TAPE } from './shots';
import { BotsScene, EndCard, Introducing, LogoOpen } from './scenes';
import { Feature } from './Feature';
import { TiltedTake, Wall } from './Stage';
import { Kinds, LineScene, Macro } from './Present';
import { Laptop3D } from './Laptop3D';
import { Decode, SpLevers, SpNewTitle, SpOutro, SpTitle } from './sopointsFilm';
import type { Scene } from './timeline';

const VENUES = [
  ['Hyperliquid', 'logos/hyperliquid.png'],
  ['Lighter', 'logos/lighter.png'],
  ['Arcus', 'logos/arcus.png'],
  ['SoDEX', 'logos/sodex.svg'],
] as const;

const REST: Array<[string, string]> = [
  ['Aster', 'aster.png'], ['edgeX', 'edgex.ico'], ['GRVT', 'grvt.png'], ['Paradex', 'paradex.webp'],
  ['Extended', 'extended.svg'], ['Variational', 'variational.png'], ['ApeX', 'apex.png'], ['StandX', 'standx.png'],
  ['Pacifica', 'pacifica.ico'], ['dYdX', 'dydx.ico'], ['GMX', 'gmx.png'], ['Jupiter', 'jupiter.png'],
  ['Katana', 'katana.svg'], ['Drift', 'drift.png'], ['Ostium', 'ostium.png'], ['Avantis', 'avantis.png'],
  ['Hibachi', 'hibachi.png'], ['Reya', 'reya.svg'], ['Orderly', 'orderly.png'], ['MYX', 'myx.png'], ['Bluefin', 'bluefin.ico'],
];

const Chip: React.FC<{ name: string; src: string; k?: number }> = ({ name, src, k = 1 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '18px 26px', borderRadius: 20, background: 'rgba(255,255,255,0.07)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.12)', opacity: k, transform: `translateY(${(1 - k) * 22}px)` }}>
    <Img src={staticFile(src)} style={{ width: 46, height: 46, borderRadius: 11, objectFit: 'contain' }} />
    <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 38, letterSpacing: '-0.02em', color: '#fff', whiteSpace: 'nowrap' }}>{name}</span>
  </div>
);

/** Cross-venue: our four, then one unbroken scroll on through everyone else, on the intro's ground. */
const Venues: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const out = tween(f, len - 10, len, 1, 0, IN);
  const rowH = 112;
  const rows = 1 + Math.ceil(REST.length / 4);
  const startAt = 96;
  const y = interpolate(f, [startAt, len - 18], [-rowH * 1.45, (rows - 3) * rowH], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.bezier(0.45, 0, 0.2, 1) });
  const cell = (name: string, src: string, x: number, r: number, k: number) => (
    <div key={name} style={{ position: 'absolute', left: x, top: r * rowH, width: 340, display: 'flex', justifyContent: 'center' }}><Chip name={name} src={src} k={k} /></div>
  );
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Ground tone="ink" />
      <DotGrid tone="ink" seed="venues" opacity={0.8} />
      <GhostLetters />
      <MicroData rows={TAPE.slice(0, 5)} at={{ right: 64, top: 54 }} from={6} />
      <MicroData rows={TAPE.slice(5)} at={{ right: 64, bottom: 54 }} from={16} />
      <AbsoluteFill style={{ alignItems: 'center', paddingTop: 196 }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 96, letterSpacing: '-0.035em', color: '#fff', opacity: tween(f, 2, 22, 0, 1), transform: `translateY(${(1 - tween(f, 2, 22, 0, 1)) * 26}px)` }}>Cross-venue.</div>
      </AbsoluteFill>
      <div style={{ position: 'absolute', left: 260, right: 260, top: 372, height: 470, overflow: 'hidden', WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 10%, #000 78%, transparent 100%)', maskImage: 'linear-gradient(180deg, transparent 0%, #000 10%, #000 78%, transparent 100%)' }}>
        <div style={{ position: 'absolute', left: 20, top: 44, width: 1360, height: rows * rowH, transform: `translate3d(0, ${-y}px, 0)`, willChange: 'transform' }}>
          {VENUES.map(([name, src], i) => cell(name, src, i * 340, 0, tween(f, 12 + i * 7, 36 + i * 7, 0, 1)))}
          {REST.map(([name, src], i) => {
            const r = 1 + Math.floor(i / 4);
            const lone = i === REST.length - 1 && i % 4 === 0;
            return cell(name, `logos/dex/${src}`, lone ? 1.5 * 340 : (i % 4) * 340, r, tween(f, startAt + (r - 1) * 26, startAt + 26 + (r - 1) * 26, 0, 1));
          })}
        </div>
      </div>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 150 }}>
        <div style={{ fontFamily: FONT_TEXT, fontSize: 36, color: '#a8a8a8', opacity: tween(f, startAt + 20, startAt + 50, 0, 1) }}>And many more to come.</div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const Intro: React.FC<{ len: number }> = ({ len }) => {
  const half = Math.round(len / 2);
  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <Sequence from={0} durationInFrames={half} layout="none"><LogoOpen len={half} /></Sequence>
      <Sequence from={half} durationInFrames={len - half} layout="none"><Introducing len={len - half} /></Sequence>
      <BlockWipe start={half - 28} len={28} color={INK} flick={PAPER} seed="intro" open={false} />
    </AbsoluteFill>
  );
};

const Body: React.FC<Scene & { len: number }> = (s) => {
  const { len } = s;
  if (s.kind === 'line') return <LineScene len={len} text={s.text} size={s.size} />;
  if (s.kind === 'macro') return <Macro {...s} len={len} />;
  if (s.kind === 'laptop3d') return <Laptop3D {...s} len={len} />;
  if (s.kind === 'kinds') return <Kinds len={len} />;
  if (s.kind === 'logo') return <EndCard len={len} />;
  if (s.kind === 'intro') return <Intro len={len} />;
  if (s.kind === 'sp-title') return <SpTitle len={len} />;
  if (s.kind === 'sp2-title') return <SpNewTitle len={len} />;
  if (s.kind === 'sp2-levers') return <SpLevers len={len} />;
  if (s.kind === 'sp-decode') return <Decode len={len} />;
  if (s.kind === 'sp-outro') return <SpOutro len={len} />;
  if (s.kind === 'wl-title') return <WlTitle len={len} />;
  if (s.kind === 'wl-outro') return <WlOutro len={len} />;
  if (s.kind === 'venues') return <Venues len={len} />;
  if (s.kind === 'bots') return <BotsScene len={len} tone="ink" flipAt={46} />;
  if (s.kind === 'end') return <EndCard len={len} />;
  if (s.kind === 'tilt') return <TiltedTake {...s} />;
  if (s.kind === 'wall') return <Wall {...s} />;
  return <Feature {...s} />;
};

/** A chapter ends in the first film's block wipe (`wipe: true` on its last scene). */
export const SceneView: React.FC<Scene> = (s) => {
  const len = Math.round(s.seconds * 60);
  return (
    <AbsoluteFill style={{ background: INK }}>
      <Body {...s} len={len} />
      {(s as { wipe?: boolean }).wipe && <BlockWipe start={len - 28} len={28} color={INK} flick={PAPER} seed={s.id} open={false} />}
    </AbsoluteFill>
  );
};

/** The order and the song, for assemble.mjs to read. Draws nothing. */
export const FilmOrder: React.FC = () => <AbsoluteFill />;
