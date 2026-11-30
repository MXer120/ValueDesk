/**
 * One feature on the desk: a real take under a camera. The camera is a list of moves, each to a whole
 * panel of the page; outside the panel the page falls into the dark, so a zoom never ends in a hard cut
 * at the frame. Captions sit on glass, low in the frame. Everything is plain data in timeline.ts.
 */
import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { FONT_DISPLAY, FONT_NUM, FONT_TEXT, INK, MUTED, SIGNAL, WHITE } from './brand';
import { DotGrid, Ground, IN, INOUT, OUT, Rect, Tag, Words, tween } from './kit';
import { COUNTS } from './shots';
import { KINDS } from './scenes';

export type CamMove = { at: number; to: Rect | 'whole'; over?: number };
export type Caption = { at: number; until: number; text: string; line?: string };
export type FeatureProps = {
  take: string;
  /** Second of the take this scene starts at. */
  from: number;
  /** Seconds of film. */
  seconds: number;
  cam: CamMove[];
  captions?: Caption[];
  demo?: boolean;
  /** Blur over the page: anything not built yet. */
  blur?: number;
  /** The rolling list of order kinds, each lit at its second in the take. */
  roller?: Array<[string, number]>;
  rate?: number;
  tag?: [string, string];
};

const PAGE = { width: 1920, height: 1080 };
const WHOLE: Rect = { x: 0, y: 0, ...PAGE };

const pose = (r: Rect, frame: Rect) => {
  const k = Math.min((frame.width) / r.width, (frame.height) / r.height);
  return { k, cx: r.x + r.width / 2, cy: r.y + r.height / 2 };
};

export const Feature: React.FC<FeatureProps> = ({ take, from, seconds, cam, captions = [], demo, blur = 0, roller, rate = 1, tag }) => {
  const f = useCurrentFrame();
  const t = f / 60;
  const len = Math.round(seconds * 60);
  const left = roller ? 520 : 0;
  const top = captions.length ? 176 : 56;
  const frame: Rect = { x: left + 70, y: top, width: 1920 - left - 140, height: 1080 - top - 44 };

  // the camera: from pose to pose, log scale, so a zoom feels even
  const moves = cam.length ? cam : [{ at: 0, to: 'whole' as const }];
  const toRect = (m: CamMove) => (m.to === 'whole' ? WHOLE : m.to);
  let cur = pose(toRect(moves[0]!), frame);
  let zoomed = moves[0]!.to === 'whole' ? 0 : 1;
  let hole = toRect(moves[0]!);
  for (let i = 1; i < moves.length; i++) {
    const m = moves[i]!;
    const over = m.over ?? 1.1;
    const e = interpolate(t, [m.at, m.at + over], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: INOUT });
    if (e <= 0) continue;
    const next = pose(toRect(m), frame);
    cur = { k: Math.exp(Math.log(cur.k) * (1 - e) + Math.log(next.k) * e), cx: cur.cx * (1 - e) + next.cx * e, cy: cur.cy * (1 - e) + next.cy * e };
    const r = toRect(m);
    hole = { x: hole.x * (1 - e) + r.x * e, y: hole.y * (1 - e) + r.y * e, width: hole.width * (1 - e) + r.width * e, height: hole.height * (1 - e) + r.height * e };
    zoomed = zoomed * (1 - e) + (m.to === 'whole' ? 0 : 1) * e;
  }
  const inn = tween(f, 0, 26, 0, 1);
  const out = tween(f, len - 14, len, 1, 0, IN);
  const px = frame.x + frame.width / 2 - cur.cx * cur.k;
  const py = frame.y + frame.height / 2 - cur.cy * cur.k + (1 - inn) * 60;
  const n = Math.min(COUNTS[take] ?? 1, Math.max(1, Math.round((from + t * rate) * 60) + 1));

  return (
    <AbsoluteFill>
      <Ground tone="ink" />
      <DotGrid tone="ink" seed={take} opacity={0.5} />
      <AbsoluteFill style={{ opacity: inn * out, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: px, top: py, width: PAGE.width * cur.k, height: PAGE.height * cur.k, borderRadius: 16 * Math.min(1.4, cur.k), overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 60px 150px rgba(0,0,0,0.7)' }}>
          <Img src={staticFile(`footage/${take}/f${String(n).padStart(5, '0')}.jpg`)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', maxWidth: 'none', filter: blur ? `blur(${blur}px)` : undefined }} />
          {zoomed > 0.001 && (
            <div style={{
              position: 'absolute', left: hole.x * cur.k, top: hole.y * cur.k, width: hole.width * cur.k, height: hole.height * cur.k, borderRadius: 16,
              boxShadow: `0 0 0 4000px rgba(11,11,11,${0.96 * zoomed}), 0 0 0 1.5px rgba(255,255,255,${0.16 * zoomed})`,
            }} />
          )}
        </div>
      </AbsoluteFill>
      {roller && <Roll marks={roller} t={from + t * rate} opacity={inn * out} />}
      {captions.map((c, i) => <CaptionBar key={i} c={c} t={t} />)}
      {tag && <Tag n={tag[0]} text={tag[1]} start={2} end={len} tone="ink" />}
      {demo && <div style={{ position: 'absolute', right: 26, bottom: 18, fontFamily: FONT_NUM, fontSize: 18, color: 'rgba(255,255,255,0.42)', opacity: inn * out }}>Demo account</div>}
    </AbsoluteFill>
  );
};

const CaptionBar: React.FC<{ c: Caption; t: number }> = ({ c, t }) => {
  if (t < c.at - 0.02 || t > c.until + 0.02) return null;
  return (
    <AbsoluteFill style={{ alignItems: 'center', paddingTop: 40 }}>
      <Words text={c.text} start={Math.round(c.at * 60)} end={Math.round(c.until * 60)} size={64} color={WHITE} />
      {c.line && <div style={{ marginTop: 8 }}><Words text={c.line} start={Math.round(c.at * 60) + 10} end={Math.round(c.until * 60)} size={28} weight={500} color={MUTED} stagger={1.5} style={{ fontFamily: FONT_TEXT, letterSpacing: '-0.005em' }} /></div>}
    </AbsoluteFill>
  );
};

/** The list rolls to the kind the take has just picked, so the words and the ticket always agree. */
const Roll: React.FC<{ marks: Array<[string, number]>; t: number; opacity: number }> = ({ marks, t, opacity }) => {
  let pos = 0;
  for (let i = 0; i < marks.length; i++) {
    const e = interpolate(t, [marks[i]![1] - 0.05, marks[i]![1] + 0.3], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: OUT });
    pos = i === 0 ? 0 : pos + e;
  }
  const row = 88;
  return (
    <div style={{ position: 'absolute', left: 64, top: 0, bottom: 0, width: 500, opacity, overflow: 'hidden', WebkitMaskImage: 'linear-gradient(180deg, transparent 10%, #000 36%, #000 64%, transparent 90%)', maskImage: 'linear-gradient(180deg, transparent 10%, #000 36%, #000 64%, transparent 90%)' }}>
      {KINDS.map((name, i) => {
        const d = Math.abs(i - pos);
        if (d > 5) return null;
        const on = Math.max(0, 1 - d * 1.6);
        return <div key={name} style={{ position: 'absolute', left: 40 + on * 8, top: 540 + (i - pos) * row - 44, height: 88, display: 'flex', alignItems: 'center', fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 62, letterSpacing: '-0.03em', whiteSpace: 'nowrap', color: WHITE, opacity: 0.18 + 0.82 * on }}>{name}</div>;
      })}
      <div style={{ position: 'absolute', left: 4, top: 525, width: 24, height: 30, borderRadius: 7, background: SIGNAL }} />
    </div>
  );
};

export { INK };
