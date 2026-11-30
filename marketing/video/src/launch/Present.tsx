/**
 * The launch film's language (owner 2026-11-06: "you need to PRESENT ValueDesk, not show it"): black,
 * a device as the hero, macro shots with shallow focus, one short line at a time. Style only; our screens,
 * our words.
 *
 *   Line       a sentence alone on black, with a sheen passing through it
 *   Macro      a page close to the camera: sharp where it matters, falling out of focus and into the dark,
 *              so it never ends in an edge
 *   LaptopShot the laptop, with the desk live on its screen; the lid can close
 *   Kinds      the order kinds rolling beside each kind's own ticket
 *   LogoOut    the logo alone
 */
import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from 'remotion';
import { FONT_DISPLAY, INK, MUTED, SIGNAL, WHITE } from './brand';
import { IN, INOUT, Mark, OUT, Rect, tween } from './kit';
import { COUNTS, PANELS } from './shots';

const BLACK = '#050505';
const frameOf = (take: string, from: number, t: number, rate = 1) => {
  const n = Math.min(COUNTS[take] ?? 1, Math.max(1, Math.round((from + t * rate) * 60) + 1));
  return staticFile(`footage/${take}/f${String(n).padStart(5, '0')}.jpg`);
};

/** One sentence: comes out of blur, holds, goes back into it. `sheen`: a light passes through the letters. */
export const Text: React.FC<{ text: string; at?: number; until: number; size?: number; x?: 'center' | 'left'; sheen?: boolean; y?: number }> = ({ text, at = 0, until, size = 76, x = 'center', sheen = false, y }) => {
  const f = useCurrentFrame();
  const k = tween(f, at, at + 22, 0, 1);
  const out = tween(f, until - 14, until, 0, 1, IN);
  if (f < at || f > until) return null;
  const sweep = interpolate(f, [at + 6, until], [-40, 140], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ justifyContent: y === undefined ? 'center' : 'flex-start', alignItems: x === 'center' ? 'center' : 'flex-start', paddingLeft: x === 'left' ? 110 : 0, paddingTop: y ?? 0 }}>
      <div style={{
        fontFamily: FONT_DISPLAY, fontWeight: 500, fontSize: size, letterSpacing: '-0.03em', lineHeight: 1.1, whiteSpace: 'nowrap',
        opacity: k * (1 - out), filter: `blur(${(1 - k) * 12 + out * 14}px)`, transform: `translateY(${(1 - k) * 10}px)`,
        textShadow: sheen ? undefined : '0 2px 40px rgba(0,0,0,0.85)',
        ...(sheen
          ? { color: 'transparent', backgroundImage: `linear-gradient(100deg, ${WHITE} ${sweep - 30}%, #6f6f6f ${sweep - 8}%, #fff ${sweep}%, #6f6f6f ${sweep + 8}%, ${WHITE} ${sweep + 30}%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text' }
          : { color: WHITE }),
      }}>{text}</div>
    </AbsoluteFill>
  );
};

export const LineScene: React.FC<{ len: number; text: string; size?: number; sheen?: boolean }> = ({ len, text, size = 92, sheen = true }) => (
  <AbsoluteFill style={{ background: BLACK }}><Text text={text} until={len} size={size} sheen={sheen} /></AbsoluteFill>
);

export type MacroProps = {
  take?: string;
  /** A picture instead of a take: panels/<name>.jpg, drawn at its own size. */
  panel?: string;
  from?: number;
  rect: Rect;
  /** Plane width in px: bigger is closer. */
  width: number;
  /** Camera over the scene: start and end. */
  a: { rx: number; ry: number; rz: number; x: number; y: number; s: number };
  b: { rx: number; ry: number; rz: number; x: number; y: number; s: number };
  /** The sharp spot, in share of the rect, and how far it reaches in share of the frame. */
  focus?: { x: number; y: number; r: number };
  blur?: number;
  soften?: Rect[];
  rate?: number;
  text?: string;
  textAt?: number;
  textX?: 'center' | 'left';
  /** Several lines in turn instead of one: seconds. */
  lines?: Array<{ at: number; until: number; text: string }>;
  /** A second take that melts in under the same camera: nothing else moves. */
  take2?: string;
  crossAt?: number;
  crossOver?: number;
  /** take2 from this second of its take (default `from`): with take2 = take, the same take after a switch in it. */
  from2?: number;
  /** The first take stops at this scene second (its last frame held): the frame before the switch melts into the one after. */
  hold1?: number;
  /** Camera through several poses (instead of a to b). */
  path?: Array<{ at: number; rx: number; ry: number; rz: number; x: number; y: number; s: number; fx: number; fy: number; fr: number }>;
  /** A list that lights one row at a time, on the left. */
  stack?: string[];
};

export const Macro: React.FC<MacroProps & { len: number }> = ({ len, take, panel, from = 0, rect, width, a, b, focus = { x: 0.5, y: 0.5, r: 0.5 }, blur = 10, soften = [], rate = 1, text, textAt = 8, textX = 'left', lines, take2, crossAt = 0, crossOver = 0.6, from2, hold1, path, stack }) => {
  const f = useCurrentFrame();
  const t = f / 60;
  const e = interpolate(f, [0, len], [0, 1], { easing: (x) => x * x * (3 - 2 * x) });
  let c = (k: keyof typeof a) => a[k] + (b[k] - a[k]) * e;
  let foc = focus;
  if (path) {
    let i = 0;
    while (i < path.length - 2 && t >= path[i + 1]!.at) i++;
    const p = path[i]!;
    const q = path[i + 1] ?? p;
    const m = interpolate(t, [p.at, q.at], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: INOUT });
    c = (k) => (p[k] as number) + ((q[k] as number) - (p[k] as number)) * m;
    foc = { x: p.fx + (q.fx - p.fx) * m, y: p.fy + (q.fy - p.fy) * m, r: p.fr + (q.fr - p.fr) * m };
  }
  const k = width / rect.width;
  const height = rect.height * k;
  const inn = tween(f, 0, 18, 0, 1);
  const out = tween(f, len - 12, len, 1, 0, IN);
  const src = panel ? staticFile(`panels/${panel}.jpg`) : frameOf(take!, from, hold1 !== undefined ? Math.min(t, hold1) : t, rate);
  const page: React.CSSProperties = panel
    ? { position: 'absolute', inset: 0, width: '100%', height: '100%', maxWidth: 'none' }
    : { position: 'absolute', left: -rect.x * k, top: -rect.y * k, width: 1920 * k, height: 1080 * k, maxWidth: 'none' };
  const mask = `radial-gradient(${foc.r * width}px ${foc.r * width * 0.62}px at ${foc.x * width}px ${foc.y * height}px, #000 55%, transparent 100%)`;
  const src2 = take2 ? frameOf(take2, from2 ?? from, t, rate) : null;
  const melt = take2 ? interpolate(t, [crossAt, crossAt + crossOver], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: INOUT }) : 0;
  return (
    <AbsoluteFill style={{ background: BLACK }}>
      <AbsoluteFill style={{ perspective: 1500, perspectiveOrigin: '50% 50%', opacity: inn * out }}>
        <div style={{
          position: 'absolute', left: 960 - width / 2, top: 540 - height / 2, width, height, overflow: 'hidden', background: INK,
          transform: `translate3d(${c('x')}px,${c('y')}px,0) rotateX(${c('rx')}deg) rotateY(${c('ry')}deg) rotateZ(${c('rz')}deg) scale(${c('s')})`,
        }}>
          <Img src={src} style={{ ...page, filter: `blur(${blur}px) brightness(0.8)` }} />
          {src2 && melt > 0 && <Img src={src2} style={{ ...page, opacity: melt, filter: `blur(${blur}px) brightness(0.8)` }} />}
          <div style={{ position: 'absolute', inset: 0, WebkitMaskImage: mask, maskImage: mask }}>
            <Img src={src} style={page} />
            {src2 && melt > 0 && <Img src={src2} style={{ ...page, opacity: melt }} />}
          </div>
          {soften.map((r, i) => (
            <div key={i} style={{ position: 'absolute', left: (r.x - rect.x) * k, top: (r.y - rect.y) * k, width: r.width * k, height: r.height * k, overflow: 'hidden' }}>
              <Img src={src} style={{ position: 'absolute', left: -r.x * k, top: -r.y * k, width: 1920 * k, height: 1080 * k, maxWidth: 'none', filter: 'blur(12px)' }} />
            </div>
          ))}
        </div>
      </AbsoluteFill>
      {/* everything dissolves into the dark before the frame's edge: there is no cut corner to see */}
      <AbsoluteFill style={{ background: `radial-gradient(72% 76% at 50% 50%, transparent 52%, ${BLACK} 100%)` }} />
      {text && textX === 'left' && <AbsoluteFill style={{ background: `linear-gradient(90deg, ${BLACK}d0 0%, ${BLACK}00 46%)` }} />}
      {text && <Text text={text} at={textAt} until={len - 4} x={textX} size={72} />}
      {lines && <AbsoluteFill style={{ background: `linear-gradient(90deg, ${BLACK}d0 0%, ${BLACK}00 46%)` }} />}
      {stack && <Stack rows={stack} len={len} />}
      {lines?.map((l, i) => <Text key={i} text={l.text} at={Math.round(l.at * 60)} until={Math.round(l.until * 60)} x="left" size={68} />)}
    </AbsoluteFill>
  );
};

/** One row lit at a time, the same dot and type as the order kinds. */
const Stack: React.FC<{ rows: string[]; len: number }> = ({ rows, len }) => {
  const f = useCurrentFrame();
  const each = (len - 20) / rows.length;
  const raw = Math.max(0, f - 6) / each;
  const i = Math.min(rows.length - 1, Math.floor(raw));
  const pos = i + (i > 0 || raw > 0 ? interpolate(raw - i, [0, 0.35], [-1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: OUT }) : 0);
  const row = 96;
  const top = 540 - ((rows.length - 1) * row) / 2;
  return (
    <>
      <AbsoluteFill style={{ background: `linear-gradient(90deg, ${BLACK} 0%, ${BLACK}e0 30%, ${BLACK}00 58%)` }} />
      <div style={{ position: 'absolute', left: 110, top: 0, bottom: 0, opacity: tween(f, 0, 14, 0, 1) * tween(f, len - 10, len, 1, 0, IN) }}>
        {rows.map((name, n) => {
          const d = Math.abs(n - pos);
          const on = Math.max(0, 1 - d * 1.5);
          return <div key={name} style={{ position: 'absolute', left: 44 + on * 8, top: top + n * row - 48, height: 96, display: 'flex', alignItems: 'center', fontFamily: FONT_DISPLAY, fontWeight: 500, fontSize: 70, letterSpacing: '-0.03em', whiteSpace: 'nowrap', color: WHITE, opacity: 0.2 + 0.8 * on }}>{name}</div>;
        })}
        <div style={{ position: 'absolute', left: 4, top: top + pos * row - 16, width: 24, height: 32, borderRadius: 7, background: SIGNAL }} />
      </div>
    </>
  );
};

/* ------------------------------------------------------------------ the laptop */

const KEY = (w: number, h: number, x: number, y: number, key: string) => (
  <div key={key} style={{ position: 'absolute', left: x, top: y, width: w, height: h, borderRadius: 7, background: 'linear-gradient(180deg, #2c2c2f, #1b1b1e)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14), 0 1px 2px rgba(0,0,0,0.9)' }} />
);
const Keyboard: React.FC<{ width: number; y: number }> = ({ width, y }) => {
  const rows = [14, 14, 13, 12, 8];
  const pad = 34;
  const unit = (width - pad * 2) / 14;
  const h = 46;
  const keys: React.ReactNode[] = [];
  rows.forEach((n, r) => {
    const w = r === 4 ? unit : (width - pad * 2) / n;
    const off = r === 4 ? pad + unit * 3 : pad;
    for (let i = 0; i < n; i++) keys.push(KEY((r === 4 && i === 2 ? unit * 3 : w) - 6, h, off + i * w + (r === 4 && i > 2 ? unit * 2 : 0), y + r * (h + 6), `${r}.${i}`));
  });
  return <>{keys}</>;
};

export type LaptopProps = {
  take: string;
  from?: number;
  rate?: number;
  /** Camera: start, end. */
  a: { rx: number; ry: number; rz: number; x: number; y: number; z: number };
  b: { rx: number; ry: number; rz: number; x: number; y: number; z: number };
  /** Lid angle in degrees from flat shut: 0 shut, 105 open. Keys in seconds. */
  lid?: Array<[number, number]>;
  text?: string;
  textAt?: number;
  textUntil?: number;
  /** Fade the picture out at the end (for the close into the outro). */
  fadeTail?: number;
  /** Fade in over this many frames. */
  fadeIn?: number;
};

const W = 1500;
const H = W * 0.64; // the lid
const D = W * 0.68; // the base, front to back

/** A laptop in CSS 3D: base, keyboard, lid on a hinge, the desk live on the screen. Dark aluminium, one soft light. */
export const LaptopShot: React.FC<LaptopProps & { len: number }> = ({ len, take, from = 0, rate = 1, a, b, lid = [[0, 105]], text, textAt = 14, textUntil, fadeTail = 0, fadeIn = 20 }) => {
  const f = useCurrentFrame();
  const t = f / 60;
  const e = interpolate(f, [0, len], [0, 1], { easing: (x) => x * x * (3 - 2 * x) });
  const c = (k: keyof typeof a) => a[k] + (b[k] - a[k]) * e;
  let ang = lid[0]![1];
  for (let i = 1; i < lid.length; i++) {
    const [t0, v0] = lid[i - 1]!;
    const [t1, v1] = lid[i]!;
    if (t >= t0) ang = interpolate(t, [t0, t1], [v0, v1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: INOUT });
  }
  const open = ang / 105;
  const src = frameOf(take, from, t, rate);
  const shut = 1 - Math.min(1, ang / 28);
  return (
    <AbsoluteFill style={{ background: BLACK, opacity: tween(f, 0, fadeIn, 0, 1) * (fadeTail ? tween(f, len - fadeTail, len, 1, 0, IN) : 1) }}>
      {/* the screen's light on the table */}
      <AbsoluteFill style={{ background: `radial-gradient(50% 42% at 50% 74%, rgba(70,110,110,${0.18 * open}) 0%, transparent 100%)` }} />
      <AbsoluteFill style={{ perspective: 1900, perspectiveOrigin: '50% 42%' }}>
        <div style={{ position: 'absolute', left: 960 - W / 2, top: 540, width: W, height: 0, transformStyle: 'preserve-3d', transform: `translate3d(${c('x')}px,${c('y')}px,${c('z')}px) rotateX(${c('rx')}deg) rotateY(${c('ry')}deg) rotateZ(${c('rz')}deg)` }}>
          {/* base: lies flat, hinge at the back */}
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: D, transformOrigin: '50% 0', transform: 'rotateX(90deg)', borderRadius: '6px 6px 34px 34px', background: 'linear-gradient(180deg, #232326, #161618)', boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,0.14)' }}>
            <div style={{ position: 'absolute', left: 90, right: 90, top: 34, height: 300, opacity: 1 }}><Keyboard width={W - 180} y={0} /></div>
            <div style={{ position: 'absolute', left: W / 2 - 240, top: 362, width: 480, height: 290, borderRadius: 18, background: 'linear-gradient(180deg, #1b1b1e, #151517)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.13)' }} />
            {/* the screen's glow on the keys */}
            <div style={{ position: 'absolute', inset: 0, borderRadius: 'inherit', background: `linear-gradient(180deg, rgba(120,170,160,${0.26 * open}) 0%, transparent 62%)` }} />
          </div>
          {/* base's front edge */}
          <div style={{ position: 'absolute', left: 14, top: 0, width: W - 28, height: 26, transformOrigin: '50% 0', transform: `translateZ(${D}px)`, borderRadius: '0 0 16px 16px', background: 'linear-gradient(180deg, #2b2b2e, #0b0b0c)' }} />
          {/* lid, hinged at the back edge of the base */}
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, transformStyle: 'preserve-3d', transformOrigin: '50% 0', transform: `rotateX(${90 + ang}deg)` }}>
            {/* inside: bezel and screen. Faces the keyboard when shut */}
            <div style={{ position: 'absolute', inset: 0, borderRadius: '6px 6px 30px 30px', background: '#060607', boxShadow: 'inset 0 0 0 2px #232325', backfaceVisibility: 'hidden', transform: 'rotateX(180deg)', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', left: 22, right: 22, top: 22, bottom: 22, borderRadius: 12, overflow: 'hidden', background: '#000' }}>
                <Img src={src} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 0', display: 'block' }} />
                <div style={{ position: 'absolute', inset: 0, background: `rgba(0,0,0,${shut})` }} />
                <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg, rgba(255,255,255,0.05) 0%, transparent 34%)' }} />
              </div>
            </div>
            {/* outside: dark aluminium with the mark */}
            <div style={{ position: 'absolute', inset: 0, borderRadius: '6px 6px 30px 30px', background: 'linear-gradient(170deg, #3a3a3e 0%, #1e1e21 55%, #161618 100%)', boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,0.16)', backfaceVisibility: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Mark size={230} />
            </div>
          </div>
        </div>
      </AbsoluteFill>
      {text && <AbsoluteFill style={{ background: `linear-gradient(90deg, ${BLACK}c0 0%, ${BLACK}00 40%)`, opacity: f < (textUntil ?? len) ? 1 : 0 }} />}
      {text && <Text text={text} at={textAt} until={textUntil ?? len - 6} x="left" size={72} />}
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ the order kinds */

const KINDS = ['TWAP', 'Chase TWAP', 'VWAP', 'POV', 'Iceberg', 'Chase', 'Scale', 'DCA', 'Swarm', 'Conditional', 'Trailing stop', 'Fill fast', 'Bracket', 'Basket'];
const slug = (n: string) => `kind-${n.toLowerCase().replace(/\W/g, '-')}`;

/** Each name lights as its own ticket comes up; words and picture always agree. */
export const Kinds: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  // each step shorter than the one before, from 48 frames down to 10
  const steps = KINDS.map((_, n) => 46 * Math.pow(2 / 46, n / (KINDS.length - 1)));
  const scaleTo = (len - 12) / steps.reduce((a, b) => a + b, 0);
  let raw = 0;
  let clock = Math.max(0, f - 6);
  for (const d of steps) { const dd = d * scaleTo; if (clock >= dd) { clock -= dd; raw += 1; } else { raw += clock / dd; break; } }
  raw = Math.min(KINDS.length - 0.001, raw);
  const i = Math.min(KINDS.length - 1, Math.floor(raw));
  const pos = Math.min(KINDS.length - 1, i + interpolate(raw - i, [0, 0.8], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: OUT }));
  const inn = tween(f, 0, 16, 0, 1);
  const out = tween(f, len - 6, len, 1, 0, IN);
  const row = 104;
  const lit = Math.round(pos);
  const meta = PANELS.find((p) => p.name === slug(KINDS[lit]!));
  const w = 640;
  const h = meta ? (w * meta.h) / meta.w : 1700;
  const k = tween(raw - i, 0, 0.3, 0.86, 1);
  return (
    <AbsoluteFill style={{ background: BLACK, opacity: inn * out }}>
      <div style={{ position: 'absolute', left: 170, top: 0, bottom: 0, width: 760, overflow: 'hidden', WebkitMaskImage: 'linear-gradient(180deg, transparent 8%, #000 38%, #000 62%, transparent 92%)', maskImage: 'linear-gradient(180deg, transparent 8%, #000 38%, #000 62%, transparent 92%)' }}>
        {KINDS.map((name, n) => {
          const d = Math.abs(n - pos);
          if (d > 5) return null;
          const on = Math.max(0, 1 - d * 1.6);
          return <div key={name} style={{ position: 'absolute', left: 44 + on * 10, top: 540 + (n - pos) * row - 52, height: 104, display: 'flex', alignItems: 'center', fontFamily: FONT_DISPLAY, fontWeight: 500, fontSize: 78, letterSpacing: '-0.03em', whiteSpace: 'nowrap', color: WHITE, opacity: 0.14 + 0.86 * on }}>{name}</div>;
        })}
        <div style={{ position: 'absolute', left: 4, top: 523, width: 26, height: 34, borderRadius: 8, background: SIGNAL }} />
      </div>
      <AbsoluteFill style={{ perspective: 1800 }}>
        <div style={{ position: 'absolute', left: 1080, top: 70, width: w, height: 1010, overflow: 'hidden', opacity: k, transform: `rotateY(-9deg) rotateX(2deg)`, WebkitMaskImage: 'linear-gradient(180deg, #000 72%, transparent 96%)', maskImage: 'linear-gradient(180deg, #000 72%, transparent 96%)' }}>
          <Img src={staticFile(`panels/${slug(KINDS[lit]!)}.jpg`)} style={{ width: w, height: h, display: 'block', borderRadius: 20, maxWidth: 'none' }} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ the end */

/** The logo builds out of the dark, "Introducing" small above. Nothing else. */
export const LogoOut: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const built = interpolate(f, [0, 42], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const wide = tween(f, 30, 74, 0, 1);
  const sweep = interpolate(f, [34, 160], [-30, 140], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const small = tween(f, 62, 92, 0, 1);
  return (
    <AbsoluteFill style={{ background: BLACK, alignItems: 'center', justifyContent: 'center', opacity: tween(f, len - 16, len, 1, 0, IN) }}>
      <div style={{ transform: `scale(${1 + (f / len) * 0.025})`, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ marginBottom: 30, fontFamily: FONT_DISPLAY, fontWeight: 500, fontSize: 38, letterSpacing: '-0.015em', color: MUTED, opacity: small, filter: `blur(${(1 - small) * 8}px)` }}>Introducing</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 40 }}>
          <Mark size={126} built={built} />
          <div style={{ overflow: 'hidden' }}>
            <span style={{
              display: 'inline-block', fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 112, letterSpacing: '-0.03em', lineHeight: 1.15, color: 'transparent',
              backgroundImage: `linear-gradient(100deg, ${WHITE} ${sweep - 26}%, #8a8a8a ${sweep - 8}%, #fff ${sweep}%, #8a8a8a ${sweep + 8}%, ${WHITE} ${sweep + 26}%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text',
              clipPath: `inset(-20% ${(1 - wide) * 100}% -20% 0)`, opacity: wide,
            }}>ValueDesk</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
