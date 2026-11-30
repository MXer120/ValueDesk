/**
 * Two looks from the owner's notes (2026-11-06):
 *
 *   TiltedTake  a whole page or panel as an object on a tilted plane under a slow camera, shallow focus,
 *               as the heatmap clip. All four corners stay inside the frame through the whole move.
 *   Wall        whole, fully built panels on an isometric wall, columns drifting up and down, falling
 *               into the dark at the edges, one headline beside them.
 */
import React from 'react';
import { AbsoluteFill, Img, interpolate, random, staticFile, useCurrentFrame } from 'remotion';
import { FONT_DISPLAY, FONT_TEXT, INK, MUTED, SIGNAL, WHITE } from './brand';
import { DotGrid, Ground, INOUT, IN, Rect, Tag, Words, tween } from './kit';
import { COUNTS, PANELS } from './shots';

export type TiltMove = { at: number; rx: number; ry: number; rz: number; s: number; x?: number; y?: number };
export type TiltProps = {
  take: string;
  from: number;
  seconds: number;
  rect: Rect;
  /** The plane's width in the frame before scale. */
  width?: number;
  moves: TiltMove[];
  titles?: Array<{ at: number; until: number; text: string; line?: string }>;
  tag?: [string, string];
  /** Page rectangles always shown out of focus (a third party's live stream). */
  soften?: Rect[];
  /** Sharp only around this page point: everything else falls out of focus. */
  focus?: { x: number; y: number; r: number; blur?: number };
  rate?: number;
};

const FRAME = (take: string, from: number, t: number, rate: number) => {
  const n = Math.min(COUNTS[take] ?? 1, Math.max(1, Math.round((from + t * rate) * 60) + 1));
  return staticFile(`footage/${take}/f${String(n).padStart(5, '0')}.jpg`);
};

export const TiltedTake: React.FC<TiltProps> = ({ take, from, seconds, rect, width = 1400, moves, titles = [], tag, soften = [], focus, rate = 1 }) => {
  const f = useCurrentFrame();
  const t = f / 60;
  const len = Math.round(seconds * 60);
  let m: Required<TiltMove> = { x: 0, y: 40, ...moves[0]! };
  for (let i = 1; i < moves.length; i++) {
    const a = { x: 0, y: 40, ...moves[i - 1]! };
    const b = { x: 0, y: 40, ...moves[i]! };
    const e = interpolate(t, [a.at, b.at], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: INOUT });
    if (t >= a.at) m = { at: t, rx: a.rx + (b.rx - a.rx) * e, ry: a.ry + (b.ry - a.ry) * e, rz: a.rz + (b.rz - a.rz) * e, s: a.s + (b.s - a.s) * e, x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
  }
  const k = width / rect.width;
  const height = rect.height * k;
  const inn = tween(f, 0, 24, 0, 1);
  const out = tween(f, len - 12, len, 1, 0, IN);
  const src = FRAME(take, from, t, rate);
  const page: React.CSSProperties = { position: 'absolute', left: -rect.x * k, top: -rect.y * k, width: 1920 * k, height: 1080 * k, maxWidth: 'none' };
  const blur = focus?.blur ?? 9;
  const mask = focus ? `radial-gradient(${focus.r * k}px ${focus.r * k * 0.8}px at ${(focus.x - rect.x) * k}px ${(focus.y - rect.y) * k}px, #000 62%, transparent 100%)` : undefined;
  return (
    <AbsoluteFill>
      <Ground tone="ink" />
      <DotGrid tone="ink" seed={take} opacity={0.45} />
      <AbsoluteFill style={{ perspective: 2600, perspectiveOrigin: '50% 50%', opacity: inn * out }}>
        <div style={{
          position: 'absolute', left: 960 - width / 2, top: 540 - height / 2, width, height, borderRadius: 16, overflow: 'hidden', background: INK,
          transform: `translate3d(${m.x}px,${m.y}px,0) rotateX(${m.rx}deg) rotateY(${m.ry}deg) rotateZ(${m.rz}deg) scale(${m.s})`,
          boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 60px 150px rgba(0,0,0,0.75)',
        }}>
          {focus && <Img src={src} style={{ ...page, filter: `blur(${blur}px)` }} />}
          <div style={{ position: 'absolute', inset: 0, WebkitMaskImage: mask, maskImage: mask }}><Img src={src} style={page} /></div>
          {soften.map((r, i) => (
            <div key={i} style={{ position: 'absolute', left: (r.x - rect.x) * k, top: (r.y - rect.y) * k, width: r.width * k, height: r.height * k, overflow: 'hidden' }}>
              <Img src={src} style={{ position: 'absolute', left: -r.x * k, top: -r.y * k, width: 1920 * k, height: 1080 * k, maxWidth: 'none', filter: 'blur(11px)' }} />
            </div>
          ))}
        </div>
      </AbsoluteFill>
      {titles.map((c, i) => (t >= c.at - 0.02 && t <= c.until + 0.02 ? (
        <AbsoluteFill key={i} style={{ alignItems: 'center', paddingTop: 44 }}>
          <Words text={c.text} start={Math.round(c.at * 60)} end={Math.round(c.until * 60)} size={64} color={WHITE} />
          {c.line && <div style={{ marginTop: 10 }}><Words text={c.line} start={Math.round(c.at * 60) + 10} end={Math.round(c.until * 60)} size={28} weight={500} color={MUTED} stagger={1.5} style={{ fontFamily: FONT_TEXT, letterSpacing: '-0.005em' }} /></div>}
        </AbsoluteFill>
      ) : null))}
      {tag && <Tag n={tag[0]} text={tag[1]} start={2} end={len} tone="ink" />}
    </AbsoluteFill>
  );
};

export type WallProps = { set: 'desk' | 'copy'; seconds: number; title: string; line?: string; tag?: [string, string]; only?: string[]; columns?: number; cellWidth?: number };

/** The isometric wall. Columns of whole panels, alternately drifting up and down; the dark takes the edges. */
export const Wall: React.FC<WallProps> = ({ set, seconds, title, line, tag, only, columns = 4, cellWidth = 520 }) => {
  const f = useCurrentFrame();
  const len = Math.round(seconds * 60);
  const inn = tween(f, 0, 30, 0, 1);
  const out = tween(f, len - 12, len, 1, 0, IN);
  const list = PANELS.filter((p) => p.set === set && (!only || only.includes(p.name)));
  const cols: Array<typeof list> = Array.from({ length: columns }, () => []);
  // shuffle by a fixed seed, deal into columns, each column a loop of two rounds so it never runs out
  [...list].sort((a, b) => random(a.name) - random(b.name)).forEach((p, i) => cols[i % columns]!.push(p));
  const gap = 34;
  const drift = 60; // px a second
  return (
    <AbsoluteFill style={{ background: '#050505' }}>
      <AbsoluteFill style={{ opacity: inn * out, WebkitMaskImage: 'radial-gradient(40% 54% at 61% 50%, #000 62%, transparent 100%)', maskImage: 'radial-gradient(40% 54% at 61% 50%, #000 62%, transparent 100%)', perspective: 3000, perspectiveOrigin: '60% 50%' }}>
        <div style={{ position: 'absolute', left: 1230 - (columns * (cellWidth + gap)) / 2, top: 540 - 2000, height: 4000, transform: `rotateX(38deg) rotateZ(-20deg) scale(${tween(f, 0, len, 0.95, 1.02, (x) => x)})`, transformStyle: 'preserve-3d', display: 'flex', gap, transformOrigin: '50% 50%' }}>
          {cols.map((col, c) => {
            const total = col.reduce((a, p) => a + (cellWidth * p.h) / p.w + gap, 0);
            const dir = c % 2 ? 1 : -1;
            const span = Math.max(total, 1);
            const y = ((((f / 60) * drift * dir + c * 130) % span) + span) % span - span / 2;
            return (
              <div key={c} style={{ width: cellWidth, display: 'flex', flexDirection: 'column', gap, transform: `translateY(${(4000 - total * 3) / 2 + y}px)`, height: total * 3, flex: 'none' }}>
                {[...col, ...col, ...col].map((p, i) => (
                  <div key={i} style={{ width: cellWidth, height: (cellWidth * p.h) / p.w, borderRadius: 14, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 30px 70px rgba(0,0,0,0.7)', background: INK }}>
                    <Img src={staticFile(`panels/${p.name}.jpg`)} style={{ width: '100%', height: '100%', display: 'block' }} />
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: `linear-gradient(90deg, #050505 0%, #050505 26%, #05050500 50%)` }} />
      <div style={{ position: 'absolute', left: 90, top: 0, bottom: 0, width: 640, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        <Words text={title} start={6} end={len} size={86} weight={500} color={WHITE} align="left" />
        {line && <div style={{ marginTop: 26 }}><Words text={line} start={20} end={len} size={32} weight={500} color={MUTED} align="left" stagger={2} style={{ fontFamily: FONT_TEXT, letterSpacing: '-0.01em', lineHeight: 1.35 }} /></div>}
      </div>
      {tag && <Tag n={tag[0]} text={tag[1]} start={2} end={len} tone="ink" />}
    </AbsoluteFill>
  );
};

export { SIGNAL, FONT_DISPLAY };
