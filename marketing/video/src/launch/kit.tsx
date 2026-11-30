/**
 * The launch film's parts. Two references, one grammar:
 *   the opener (logo tile, dot grid, signal glints, block wipe, "Introducing", ghost letters, micro data)
 *   the story (words through ribbed glass, list + glowing panel, toggle, rolling words, floating tiles,
 *   a typed address).
 * All in the brand of brand.ts, all from the mark's block.
 */
import React, { useMemo } from 'react';
import { AbsoluteFill, Easing, Img, continueRender, delayRender, interpolate, random, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { COUNTS } from './shots';
import { FAINT, FONT_DISPLAY, FONT_NUM, FONT_TEXT, HEAT, INK, MUTED, PAPER, SIGNAL, WHITE } from './brand';

/* Faces, self-hosted. */
const handle = delayRender('fonts');
const face = (name: string, file: string, weight: string) => new FontFace(name, `url(${staticFile(`fonts/${file}`)})`, { weight });
Promise.all([
  face(FONT_DISPLAY, 'space-grotesk-latin-500-normal.woff2', '500'),
  face(FONT_DISPLAY, 'space-grotesk-latin-600-normal.woff2', '600'),
  face(FONT_DISPLAY, 'space-grotesk-latin-700-normal.woff2', '700'),
  face(FONT_TEXT, 'ibm-plex-sans-latin-400-normal.woff2', '400'),
  face(FONT_TEXT, 'ibm-plex-sans-latin-500-normal.woff2', '500'),
  face(FONT_NUM, 'asap-latin-400-normal.woff2', '400'),
  face(FONT_NUM, 'asap-latin-500-normal.woff2', '500'),
].map((f) => f.load().then((l) => document.fonts.add(l)))).finally(() => continueRender(handle));

/* Motion: fast out, long settle. One curve for the film. */
export const OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const INOUT = Easing.bezier(0.65, 0, 0.35, 1);
export const IN = Easing.bezier(0.55, 0, 1, 0.45);
export const tween = (f: number, from: number, to: number, a: number, b: number, easing = OUT): number =>
  interpolate(f, [from, to], [a, b], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing });

export const heatGradient = (angle = '100deg') => `linear-gradient(${angle}, ${HEAT[0]}, ${HEAT[1]} 25%, ${HEAT[2]} 50%, ${HEAT[3]} 75%, ${HEAT[4]})`;

/** The mark. `built` (0..1) assembles it block by block; each block lands in its place. */
export const Mark: React.FC<{ size: number; ink?: string; point?: string; built?: number; style?: React.CSSProperties }> = ({ size, ink = WHITE, point = SIGNAL, built = 1, style }) => {
  const COLS = [0, 4, 1, 3, 2];
  const ROWS = [0, 0, 1, 1, 2];
  const ORDER = [4, 2, 3, 0, 1]; // from the point up
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" style={{ display: 'block', overflow: 'visible', ...style }} aria-hidden>
      {COLS.map((c, i) => {
        const step = ORDER.indexOf(i);
        const k = interpolate(built, [step / 5, (step + 1.6) / 5], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: OUT });
        const x = c * 6.6;
        const y = 4.2 + ROWS[i]! * 8.2;
        return (
          <rect
            key={i} x={x} y={y - (1 - k) * 10} width={5.6} height={7.2} rx={1.5}
            opacity={k} fill={ROWS[i] === 2 ? point : ink}
            style={{ transformBox: 'fill-box', transformOrigin: 'center', transform: `scale(${0.4 + 0.6 * k})` }}
          />
        );
      })}
    </svg>
  );
};

/** The mark beside its name, the way the app's nav sets them. */
export const Lockup: React.FC<{ height: number; ink?: string; point?: string; rule?: boolean; reveal?: number; built?: number }> = ({ height, ink = WHITE, point = SIGNAL, rule = false, reveal = 1, built = 1 }) => {
  const size = height;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: height * 0.34 }}>
      <Mark size={size} ink={ink} point={point} built={built} />
      {rule && <div style={{ width: 2, height: height * 0.9, background: ink, opacity: 0.28 * reveal }} />}
      <div style={{ overflow: 'hidden', width: `${reveal * 100}%`, display: 'inline-block' }}>
        <span style={{ display: 'inline-block', fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: height * 0.86, letterSpacing: '-0.025em', lineHeight: 1.15, color: ink, whiteSpace: 'nowrap', clipPath: `inset(-20% ${(1 - reveal) * 100}% -20% 0)` }}>ValueDesk</span>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ grounds */

export const Ground: React.FC<{ tone: 'ink' | 'paper' }> = ({ tone }) => (
  <AbsoluteFill style={{ background: tone === 'ink' ? `radial-gradient(90% 70% at 50% 20%, #171717 0%, ${INK} 72%)` : PAPER }} />
);

/** A field of the mark's dots, with a few signal glints that run along it (opener reference). */
export const DotGrid: React.FC<{ tone: 'ink' | 'paper'; opacity?: number; seed?: string }> = ({ tone, opacity = 1, seed = 'g' }) => {
  const f = useCurrentFrame();
  const cell = 60;
  const dot = tone === 'ink' ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.16)';
  const glints = useMemo(() => Array.from({ length: 12 }, (_, i) => ({
    x: Math.floor(random(`${seed}x${i}`) * 32) * cell,
    y: Math.floor(random(`${seed}y${i}`) * 18) * cell,
    start: Math.floor(random(`${seed}s${i}`) * 180),
    len: 40 + random(`${seed}l${i}`) * 170,
    vert: random(`${seed}v${i}`) > 0.72,
  })), [seed]);
  return (
    <AbsoluteFill style={{ opacity, overflow: 'hidden' }}>
      <AbsoluteFill style={{ backgroundImage: `radial-gradient(${dot} 1.4px, transparent 1.7px)`, backgroundSize: `${cell}px ${cell}px`, backgroundPosition: '30px 30px' }} />
      {glints.map((g, i) => {
        const t = ((f + g.start) % 200) / 60;
        const on = t < 1.1 ? Math.sin((t / 1.1) * Math.PI) : 0;
        if (on <= 0) return null;
        return <div key={i} style={{ position: 'absolute', left: g.x + 28, top: g.y + 28, width: g.vert ? 3 : g.len * on, height: g.vert ? g.len * on * 0.45 : 3, borderRadius: 2, background: SIGNAL, opacity: 0.85 * on }} />;
      })}
    </AbsoluteFill>
  );
};

/** Giant outlined letters beside the frame's edges, barely there (opener reference). Whole words, inside the frame. */
export const GhostLetters: React.FC<{ tone?: 'ink' | 'paper' }> = ({ tone = 'ink' }) => {
  const f = useCurrentFrame();
  const stroke = tone === 'ink' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
  const style: React.CSSProperties = { position: 'absolute', fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 250, lineHeight: 1, color: 'transparent', WebkitTextStroke: `1.5px ${stroke}`, whiteSpace: 'nowrap' };
  const d = f * 0.05;
  const layer: React.CSSProperties = { position: 'absolute', willChange: 'transform', backfaceVisibility: 'hidden' };
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <div style={{ ...layer, left: 0, top: 0, right: 0, bottom: 0, transform: `translate3d(0, ${d}px, 0)` }}>
        <div style={{ ...style, left: 36, bottom: 70, transformOrigin: 'left bottom', transform: 'rotate(-90deg) translateY(100%)' }}>VALUE</div>
      </div>
      <div style={{ ...layer, left: 0, top: 0, right: 0, bottom: 0, transform: `translate3d(0, ${-d}px, 0)` }}>
        <div style={{ ...style, right: 36, top: 278, transformOrigin: 'right top', transform: 'rotate(-90deg) translateY(-100%)' }}>DESK</div>
      </div>
    </AbsoluteFill>
  );
};

/** Small real figures in the corners, the desk's own tape (opener reference). Values come from the capture, never made up. */
export const MicroData: React.FC<{ rows: Array<[string, string]>; tone?: 'ink' | 'paper'; at: React.CSSProperties; from?: number }> = ({ rows, tone = 'ink', at, from = 0 }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ position: 'absolute', display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 18, rowGap: 3, fontFamily: FONT_NUM, fontSize: 17, color: tone === 'ink' ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.45)', ...at }}>
      {rows.map(([a, b], i) => {
        const k = tween(f, from + i * 3, from + i * 3 + 16, 0, 1);
        return (
          <React.Fragment key={a}>
            <span style={{ opacity: k }}>{a}</span>
            <span style={{ opacity: k, textAlign: 'right' }}>{b}</span>
          </React.Fragment>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------------ transitions */

/**
 * The block wipe: the frame fills with the mark's block, in a wave with noise, then that colour is the
 * frame. Place it over the outgoing scene, cut under it at `coverAt`, and it opens onto the next scene.
 */
export const BlockWipe: React.FC<{ color: string; start: number; len?: number; open?: boolean; seed?: string; flick?: string }> = ({ color, start, len = 26, open = true, seed = 'w', flick }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const cols = 16;
  const rows = 9;
  const w = width / cols;
  const h = height / rows;
  const coverAt = start + len;
  const end = coverAt + (open ? len : 0);
  if (f < start || f > end + 1) return null;
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const n = random(`${seed}${x},${y}`);
      const n2 = random(`${seed}f${x},${y}`);
      const wave = (x / cols) * 0.45 + n * 0.55;
      const a = start + wave * len * 0.62;
      const inn = interpolate(f, [a, a + len * 0.38], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: OUT });
      const b = coverAt + wave * len * 0.62;
      const outt = open ? interpolate(f, [b, b + len * 0.38], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: IN }) : 0;
      const s = inn * (1 - outt);
      if (s <= 0) continue;
      const pop = f < coverAt && flick && n2 > 0.72 && inn < 0.8;
      cells.push(
        <div key={`${x},${y}`} style={{
          position: 'absolute', left: x * w - 0.5, top: y * h - 0.5, width: w + 1, height: h + 1,
          background: pop ? flick : color,
          transform: `scale(${s})`,
          borderRadius: `${(1 - s) * 27}%`,
        }} />,
      );
    }
  }
  return <AbsoluteFill style={{ zIndex: 50 }}>{cells}</AbsoluteFill>;
};

/** A soft dip through a dot field of blocks, in heat colours (story reference, "A business"). */
export const BlockField: React.FC<{ start: number; len?: number; seed?: string; ground?: string }> = ({ start, len = 40, seed = 'bf', ground }) => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  if (f < start || f > start + len) return null;
  const cell = 34;
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const out = [];
  const t = (f - start) / len;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const n = random(`${seed}${x},${y}`);
      const wave = y / rows * 0.55 + n * 0.45;
      const local = interpolate(t, [wave * 0.6, wave * 0.6 + 0.2, wave * 0.6 + 0.3, wave * 0.6 + 0.4], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
      if (local <= 0.02) continue;
      const hue = HEAT[Math.min(4, Math.floor(((x / cols) * 0.7 + n * 0.3) * 5))];
      out.push(<div key={`${x},${y}`} style={{ position: 'absolute', left: x * cell + 4, top: y * cell + 3, width: 24 * local, height: 28 * local, borderRadius: 6, background: hue }} />);
    }
  }
  return <AbsoluteFill style={{ zIndex: 40, background: ground && t > 0.3 && t < 0.7 ? ground : undefined }}>{out}</AbsoluteFill>;
};

/* ------------------------------------------------------------------ glass */

/**
 * Ribbed glass: the content cut into vertical strips, each showing its slice from a shifted place, and
 * each with its own light and shade, as a fluted pane has. `rib` (px) is the shift; at 0 and no shade the
 * content is untouched and only one layer is drawn. The content bleeds past the frame, so no strip runs out.
 */
export const Ribbed: React.FC<{ strips?: number; rib: number; children: React.ReactNode; width?: number; height?: number; phase?: number; shade?: number }> = ({ strips = 22, rib, children, width = 1920, height = 1080, phase = 0, shade = 0 }) => {
  if (rib < 0.3 && shade <= 0) return <div style={{ position: 'absolute', left: 0, top: 0, width, height }}>{children}</div>;
  const w = width / strips;
  const bleed = Math.ceil(rib * strips * 0.3 + rib + 40);
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width, height, overflow: 'hidden' }}>
      {Array.from({ length: strips }, (_, i) => {
        const c = i + 0.5 - strips / 2;
        const shift = c * rib * 0.42 + Math.sin(i * 1.7 + phase) * rib * 0.6;
        return (
          <div key={i} style={{ position: 'absolute', left: Math.floor(i * w), top: 0, width: Math.ceil(w) + 1, height, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', left: -i * w - shift - bleed, top: 0, width: width + bleed * 2, height }}>{children}</div>
            {shade > 0 && <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(90deg, rgba(255,255,255,${shade * 0.9}) 0%, rgba(255,255,255,0) 28%, rgba(0,0,0,0) 62%, rgba(0,0,0,${shade}) 100%)` }} />}
          </div>
        );
      })}
    </div>
  );
};

/** The heat field: the product's ramp as light, in the map's proportions: deep indigo and blue, a green body, one small hot point. Gradients only, so strips stay light. */
export const HeatLight: React.FC<{ phase: number; spread?: number }> = ({ phase, spread = 1 }) => {
  const a = Math.sin(phase * 0.9) * 7;
  const b = Math.cos(phase * 0.7) * 7;
  return (
    <AbsoluteFill style={{
      background: [
        `radial-gradient(${11 * spread}% ${17 * spread}% at ${71 + a}% ${34 + b}%, ${HEAT[4]}e6 0%, ${HEAT[4]}00 100%)`,
        `radial-gradient(${26 * spread}% ${40 * spread}% at ${65 + a * 0.7}% ${42 + b * 0.7}%, ${HEAT[3]} 0%, ${HEAT[3]}00 100%)`,
        `radial-gradient(${40 * spread}% ${58 * spread}% at ${57 - a * 0.5}% ${54 - b * 0.5}%, ${HEAT[2]} 0%, ${HEAT[2]}00 100%)`,
        `radial-gradient(${62 * spread}% ${84 * spread}% at ${42 + b * 0.5}% ${50 + a * 0.5}%, ${HEAT[1]} 0%, ${HEAT[1]}00 100%)`,
        HEAT[0],
      ].join(','),
    }} />
  );
};

/** A heat bloom on the paper or ink ground, seen through ribbed glass, with words in it. */
export const GlassBloom: React.FC<{
  start: number; end: number; size?: number; tone?: 'ink' | 'paper'; children?: React.ReactNode; full?: boolean;
}> = ({ start, end, size = 1, tone = 'paper', children, full = false }) => {
  const f = useCurrentFrame();
  const inn = tween(f, start, start + 34, 0, 1);
  const out = tween(f, end - 16, end, 1, 0, IN);
  const rib = tween(f, start, start + 40, 90, 18) ;
  const s = size * inn * out;
  const mask = full ? undefined : `radial-gradient(${46 * s}% ${58 * s}% at 50% 50%, #000 58%, transparent 100%)`;
  return (
    <AbsoluteFill style={{ opacity: full ? inn * out : 1 }}>
      <AbsoluteFill style={{ WebkitMaskImage: mask, maskImage: mask }}>
        <Ribbed rib={rib * (full ? 1 : s)} phase={f * 0.02} shade={0.2}>
          <HeatLight phase={f / 40} spread={full ? 1.6 : 1.05} />
        </Ribbed>
      </AbsoluteFill>
      {children}
      {tone === 'ink' ? null : null}
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ words */

/** Words in, one after another: rise, unblur, settle. */
export const Words: React.FC<{
  text: string; start: number; end?: number; size: number; color?: string; stagger?: number; weight?: number;
  align?: 'center' | 'left'; style?: React.CSSProperties; gradient?: boolean;
}> = ({ text, start, end, size, color = WHITE, stagger = 5, weight = 600, align = 'center', style, gradient }) => {
  const f = useCurrentFrame();
  const out = end ? tween(f, end - 10, end, 0, 1, IN) : 0;
  const words = text.split(' ');
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: align === 'center' ? 'center' : 'flex-start', columnGap: size * 0.26, fontFamily: FONT_DISPLAY, fontWeight: weight, fontSize: size, lineHeight: 1.08, letterSpacing: '-0.03em', ...style }}>
      {words.map((w, i) => {
        const a = start + i * stagger;
        const k = tween(f, a, a + 26, 0, 1);
        return (
          <span key={i} style={{
            display: 'inline-block', opacity: k * (1 - out), color: gradient ? 'transparent' : color,
            transform: `translateY(${(1 - k) * size * 0.38 - out * size * 0.2}px)`,
            filter: k < 0.995 || out > 0 ? `blur(${(1 - k) * size * 0.11 + out * 10}px)` : undefined,
            ...(gradient ? { backgroundImage: heatGradient(), WebkitBackgroundClip: 'text', backgroundClip: 'text' } : {}),
          }}>{w}</span>
        );
      })}
    </div>
  );
};

/** A huge word in the heat ramp, through the ribs that open as it lands (story reference, "Now"). */
export const HeatWord: React.FC<{ text: string; start: number; end: number; size?: number; x?: number; y?: number }> = ({ text, start, end, size = 330 }) => {
  const f = useCurrentFrame();
  const k = tween(f, start, start + 36, 0, 1);
  const out = tween(f, end - 12, end, 1, 0, IN);
  const rib = tween(f, start, start + 44, 70, 0);
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Ribbed rib={rib} strips={22}>
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
          <div style={{
            fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: size, letterSpacing: '-0.045em', lineHeight: 1,
            color: 'transparent', backgroundImage: heatGradient('100deg'), backgroundSize: `${100 + (1 - k) * 90}% 100%`, backgroundPosition: '0% 0',
            WebkitBackgroundClip: 'text', backgroundClip: 'text', paddingBottom: size * 0.08,
            opacity: k, transform: `scale(${0.94 + k * 0.06})`,
          }}>{text}</div>
        </AbsoluteFill>
      </Ribbed>
    </AbsoluteFill>
  );
};

/** A typed line with a block cursor (both references). */
export const Typed: React.FC<{ text: string; start: number; cps?: number; size: number; color?: string; font?: string; weight?: number; cursor?: string; hideCursorAfter?: number }> = ({ text, start, cps = 16, size, color = WHITE, font = FONT_DISPLAY, weight = 500, cursor = SIGNAL, hideCursorAfter = 34 }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const n = Math.floor(Math.max(0, f - start) * (cps / fps));
  const shown = text.slice(0, n);
  const done = n >= text.length;
  const doneAt = start + (text.length / cps) * fps;
  const showCursor = f >= start && (!done || f < doneAt + hideCursorAfter);
  return (
    <span style={{ fontFamily: font, fontWeight: weight, fontSize: size, letterSpacing: '-0.02em', color, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center' }}>
      {/* the full text keeps the width, so nothing shifts while it types */}
      <span>{shown}</span>
      {showCursor && <span style={{ display: 'inline-block', width: size * 0.34, height: size * 0.82, marginLeft: size * 0.06, borderRadius: size * 0.08, background: cursor }} />}
    </span>
  );
};

/** A feature tag in the corner: its number, its name. */
export const Tag: React.FC<{ n: string; text: string; start: number; end: number; tone?: 'ink' | 'paper' }> = ({ n, text, start, end, tone = 'ink' }) => {
  const f = useCurrentFrame();
  const k = tween(f, start, start + 22, 0, 1) * tween(f, end - 10, end, 1, 0, IN);
  return (
    <div style={{ position: 'absolute', left: 64, top: 52, display: 'flex', alignItems: 'center', gap: 14, opacity: k, transform: `translateX(${(1 - k) * -14}px)`, fontFamily: FONT_NUM, fontSize: 21, color: tone === 'ink' ? MUTED : FAINT }}>
      <span style={{ width: 10, height: 13, borderRadius: 3, background: SIGNAL }} />
      <span>{n}</span>
      <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, color: tone === 'ink' ? WHITE : INK }}>{text}</span>
    </div>
  );
};

/** A small pill, as the app sets "Coming soon". */
export const Pill: React.FC<{ text: string; tone?: 'ink' | 'paper'; size?: number; style?: React.CSSProperties }> = ({ text, tone = 'ink', size = 24, style }) => (
  <span style={{ display: 'inline-block', padding: `${size * 0.34}px ${size * 0.8}px`, borderRadius: 999, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: size, lineHeight: 1.1, color: tone === 'ink' ? WHITE : INK, background: tone === 'ink' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.07)', ...style }}>{text}</span>
);

/* ------------------------------------------------------------------ the product */

export const VIEW = { width: 1920, height: 1080 };
export type Rect = { x: number; y: number; width: number; height: number };
export const WHOLE: Rect = { x: 0, y: 0, width: VIEW.width, height: VIEW.height };

/**
 * A take of the app. Always frames a whole rectangle of the page (the whole window, or a whole panel),
 * fitted inside `box`, so nothing is cut by the frame. `from` is where in the take this shot starts, in
 * seconds; the take's real frames play one for one at 60 fps.
 */
/** The frame of a take at this moment. Real frames, one for one at 60 fps; holds the last at the take's end. */
const TakeFrame: React.FC<{ shot: string; from: number; rate: number }> = ({ shot, from, rate }) => {
  const f = useCurrentFrame();
  const n = Math.min(COUNTS[shot] ?? 1, Math.max(1, Math.round(from * 60 + f * rate) + 1));
  return <Img src={staticFile(`footage/${shot}/f${String(n).padStart(5, '0')}.jpg`)} style={{ width: '100%', height: '100%', display: 'block', maxWidth: 'none' }} />;
};

export const Take: React.FC<{ shot: string; from: number; rate?: number; rect?: Rect; box: Rect; radius?: number; blur?: number; start?: number; style?: React.CSSProperties; dim?: number }> = ({ shot, from, rate = 1, rect = WHOLE, box, radius = 18, blur = 0, style, dim = 0 }) => {
  const k = Math.min(box.width / rect.width, box.height / rect.height);
  const w = rect.width * k;
  const h = rect.height * k;
  return (
    <div style={{
      position: 'absolute', left: box.x + (box.width - w) / 2, top: box.y + (box.height - h) / 2, width: w, height: h,
      borderRadius: radius, overflow: 'hidden', background: INK, boxShadow: '0 0 0 1px rgba(255,255,255,0.1)', ...style,
    }}>
      <div style={{ position: 'absolute', left: -rect.x * k, top: -rect.y * k, width: VIEW.width * k, height: VIEW.height * k, filter: blur ? `blur(${blur}px)` : undefined, transform: blur ? 'scale(1.04)' : undefined }}>
        <TakeFrame shot={shot} from={from} rate={rate} />
      </div>
      {dim > 0 && <div style={{ position: 'absolute', inset: 0, background: `rgba(11,11,11,${dim})` }} />}
    </div>
  );
};

/** The heat halo behind a framed take (story reference: panel in a coloured glow). */
export const Halo: React.FC<{ box: Rect; k?: number; pad?: number; opacity?: number }> = ({ box, k = 1, pad = 54, opacity = 1 }) => {
  const f = useCurrentFrame();
  return (
    <div style={{
      position: 'absolute', left: box.x - pad, top: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2,
      borderRadius: 54, overflow: 'hidden', opacity: k * opacity,
      WebkitMaskImage: `radial-gradient(closest-side, #000 74%, transparent 100%)`, maskImage: 'radial-gradient(closest-side, #000 74%, transparent 100%)',
    }}>
      <Ribbed rib={16} strips={Math.round((box.width + pad * 2) / 72)} width={box.width + pad * 2} height={box.height + pad * 2} phase={f * 0.02} shade={0.16}>
        <HeatLight phase={f / 40} spread={1.5} />
      </Ribbed>
    </div>
  );
};

/** A plane under a slow camera: the window tilted in space, every corner inside the frame. */
export const Stage: React.FC<{ children: React.ReactNode; rx?: number; ry?: number; rz?: number; z?: number; x?: number; y?: number; perspective?: number }> = ({ children, rx = 0, ry = 0, rz = 0, z = 0, x = 0, y = 0, perspective = 2400 }) => (
  <AbsoluteFill style={{ perspective, perspectiveOrigin: '50% 50%' }}>
    <AbsoluteFill style={{ transform: `translate3d(${x}px,${y}px,${z}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`, transformStyle: 'preserve-3d' }}>
      {children}
    </AbsoluteFill>
  </AbsoluteFill>
);

export const fit = (rect: Rect, frame: Rect): Rect => {
  const k = Math.min(frame.width / rect.width, frame.height / rect.height);
  const w = rect.width * k;
  const h = rect.height * k;
  return { x: frame.x + (frame.width - w) / 2, y: frame.y + (frame.height - h) / 2, width: w, height: h };
};

export const FullFrame: Rect = { x: 0, y: 0, width: 1920, height: 1080 };
export { INK, PAPER, WHITE, SIGNAL };
