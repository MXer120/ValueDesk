/** The film's scenes. Each is local to its Sequence: frame 0 is its first frame, `len` its length in frames. */
import React from 'react';
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from 'remotion';
import { DOWN, FAINT, FONT_DISPLAY, FONT_NUM, FONT_TEXT, HEAT, INK, LINE, MUTED, PAPER, RISK, SIGNAL, URL, WHITE } from './brand';
import { BlockField, DotGrid, GhostLetters, GlassBloom, Ground, Halo, HeatLight, HeatWord, IN, INOUT, Lockup, Mark, MicroData, OUT, Pill, Rect, Ribbed, Tag, Take, Typed, Words, WHOLE, fit, tween } from './kit';
import { P, TAPE } from './shots';

type Tone = 'ink' | 'paper';
const inkOf = (t: Tone) => (t === 'ink' ? WHITE : INK);
const dimOf = (t: Tone) => (t === 'ink' ? MUTED : '#5c5c5c');

/* ---------------------------------------------------- opener */

/** A black tile on white, the mark building inside it, then the tile settles (first reference's first three seconds, our mark). */
export const LogoOpen: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const pop = tween(f, 0, 30, 1.34, 1);
  const size = 268;
  const built = interpolate(f, [6, 46], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const drift = tween(f, 60, len, 0, -14, INOUT);
  return (
    <AbsoluteFill>
      <Ground tone="paper" />
      <DotGrid tone="paper" seed="open" opacity={tween(f, 8, 46, 0, 1)} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: size, height: size, borderRadius: size * 0.22, background: INK, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `translateY(${drift}px) scale(${pop})`, boxShadow: '0 30px 80px rgba(0,0,0,0.18)' }}>
          <Mark size={size * 0.68} built={built} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** "Introducing", typed, over the mark and name (first reference's held frame), on the ink ground. */
export const Introducing: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const wide = tween(f, 8, 44, 0, 1);
  return (
    <AbsoluteFill>
      <Ground tone="ink" />
      <DotGrid tone="ink" seed="intro" opacity={0.8} />
      <GhostLetters />
      <MicroData rows={TAPE.slice(0, 5)} at={{ right: 64, top: 54 }} from={10} />
      <MicroData rows={TAPE.slice(5)} at={{ right: 64, bottom: 54 }} from={24} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + (f / len) * 0.025})`, willChange: 'transform' }}>
        <div style={{ marginBottom: 26, minHeight: 44 }}><Typed text="Introducing" start={14} cps={18} size={38} weight={500} color={MUTED} /></div>
        <Lockup height={112} rule reveal={wide} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------- a framed take */

export type ShotProps = {
  len: number;
  tone: Tone;
  shot: string;
  from: number;
  rect?: Rect;
  rate?: number;
  title?: string;
  line?: string;
  tag?: [string, string];
  layout?: 'top' | 'side' | 'full';
  halo?: boolean;
  blur?: number;
  ground?: boolean;
  tilt?: number;
  dots?: boolean;
};

/**
 * One product shot. The rectangle is a whole window or a whole panel, fitted inside the frame with a
 * margin, so nothing is cut at an edge. It rises in, flat by the time it can be read, under a slow push.
 */
export const Shot: React.FC<ShotProps> = ({ len, tone, shot, from, rect = WHOLE, rate = 1, title, line, tag, layout = 'top', halo, blur = 0, ground = true, tilt = 1, dots = true }) => {
  const f = useCurrentFrame();
  const k = tween(f, 0, 24, 0, 1);
  const outK = tween(f, len - 12, len, 1, 0, IN);
  const area: Rect = layout === 'side'
    ? { x: 760, y: 70, width: 1100, height: 940 }
    : layout === 'full'
      ? { x: 80, y: 60, width: 1760, height: 960 }
      : { x: 170, y: title ? 214 : 70, width: 1580, height: title ? 806 : 940 };
  const box = fit(rect, area);
  const push = 1 + (f / len) * 0.018;
  const rx = (1 - k) * 12 * tilt;
  const ry = (layout === 'side' ? -5 : 0) * tilt * (1 - k * 0.7) ;
  return (
    <AbsoluteFill>
      {ground && <Ground tone={tone} />}
      {ground && dots && <DotGrid tone={tone} seed={`s${shot}${from}`} opacity={tone === 'ink' ? 0.55 : 0.5} />}
      <AbsoluteFill style={{ perspective: 2600, perspectiveOrigin: '50% 50%' }}>
        <AbsoluteFill style={{
          opacity: k * outK,
          transform: `translateY(${(1 - k) * 90}px) scale(${push}) rotateX(${rx}deg) rotateY(${ry}deg)`,
          transformOrigin: `${box.x + box.width / 2}px ${box.y + box.height / 2}px`,
        }}>
          {halo && <Halo box={box} pad={70} />}
          <Take shot={shot} from={from} rate={rate} rect={rect} box={box} blur={blur} radius={layout === 'top' || layout === 'full' ? 16 : 18} style={{ boxShadow: tone === 'ink' ? '0 0 0 1px rgba(255,255,255,0.1), 0 50px 130px rgba(0,0,0,0.7)' : '0 0 0 1px rgba(0,0,0,0.12), 0 40px 90px rgba(0,0,0,0.28)' }} />
        </AbsoluteFill>
      </AbsoluteFill>
      {title && layout !== 'side' && (
        <AbsoluteFill style={{ alignItems: 'center', paddingTop: 76 }}>
          <Words text={title} start={4} end={len} size={72} color={inkOf(tone)} />
        </AbsoluteFill>
      )}
      {title && layout === 'side' && (
        <div style={{ position: 'absolute', left: 90, top: 0, bottom: 0, width: 620, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <Words text={title} start={4} end={len} size={82} color={inkOf(tone)} align="left" />
          {line && <div style={{ marginTop: 26 }}><Words text={line} start={16} end={len} size={32} weight={500} color={dimOf(tone)} align="left" stagger={2} style={{ fontFamily: FONT_TEXT, letterSpacing: '-0.01em', lineHeight: 1.35 }} /></div>}
        </div>
      )}
      {tag && <Tag n={tag[0]} text={tag[1]} start={2} end={len} tone={tone} />}
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------- story */

/** A word in a heat bloom through ribs (second reference's first beat). */
export const BloomWord: React.FC<{ len: number; text: string; size?: number; tone?: Tone }> = ({ len, text, size = 118, tone = 'paper' }) => (
  <AbsoluteFill>
    <Ground tone={tone} />
    <GlassBloom start={0} end={len} size={0.84} tone={tone} />
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Words text={text} start={8} end={len} size={size} color="#fff" />
    </AbsoluteFill>
  </AbsoluteFill>
);

/** A word in a pill of the same glass, which grows out of nothing (second reference's "something"). */
export const PillWord: React.FC<{ len: number; text: string; size?: number; tone?: Tone }> = ({ len, text, size = 136, tone = 'paper' }) => {
  const f = useCurrentFrame();
  const k = tween(f, 0, 30, 0, 1);
  const out = tween(f, len - 12, len, 1, 0, IN);
  const w = 180 + text.length * size * 0.62;
  const h = size * 1.9;
  return (
    <AbsoluteFill>
      <Ground tone={tone} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ position: 'relative', width: w * (0.5 + 0.5 * k) * out, height: h * k * out, borderRadius: 999, overflow: 'hidden' }}>
          <Ribbed rib={14} strips={Math.round(w / 64)} width={w} height={h} phase={f * 0.03} shade={0.2}><HeatLight phase={f / 26} spread={1.5} /></Ribbed>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Words text={text} start={8} end={len} size={size} color="#fff" />
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** The whole frame in heat through ribs, with one line (second reference's "A business"). */
export const FullHeat: React.FC<{ len: number; children: React.ReactNode }> = ({ len, children }) => {
  const f = useCurrentFrame();
  const k = tween(f, 0, 26, 0, 1);
  return (
    <AbsoluteFill style={{ background: HEAT[0] }}>
      <AbsoluteFill style={{ opacity: k }}>
        <Ribbed rib={tween(f, 0, 40, 60, 20)} phase={f * 0.015} shade={0.2}>
          <HeatLight phase={f / 30} spread={1.45} />
        </Ribbed>
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: tween(f, len - 10, len, 1, 0, IN) }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

export const Say: React.FC<{ len: number; tone: Tone; text: string; size?: number; dots?: boolean; start?: number }> = ({ len, tone, text, size = 104, dots = false, start = 2 }) => (
  <AbsoluteFill>
    <Ground tone={tone} />
    {dots && <DotGrid tone={tone} seed={text} />}
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', padding: 140, textAlign: 'center' }}>
      <Words text={text} start={start} end={len} size={size} color={inkOf(tone)} />
    </AbsoluteFill>
  </AbsoluteFill>
);

export const BigWord: React.FC<{ len: number; tone: Tone; text: string; size?: number }> = ({ len, tone, text, size }) => (
  <AbsoluteFill>
    <Ground tone={tone} />
    <HeatWord text={text} start={0} end={len} size={size} />
  </AbsoluteFill>
);

/** "Meet", then the name (second reference). */
export const Meet: React.FC<{ len: number; tone: Tone; at: number }> = ({ len, tone, at }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <Ground tone={tone} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        {f < at ? <Words text="Meet" start={2} end={at} size={150} color={inkOf(tone)} /> : (
          <div style={{ transform: `scale(${tween(f, at, at + 26, 0.86, 1)})`, opacity: tween(f, at, at + 14, 0, 1) }}>
            <Lockup height={138} ink={inkOf(tone)} reveal={tween(f, at + 4, at + 34, 0, 1)} />
          </div>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** The address typed into a glass bar on the heat field (second reference's "domain."). */
export const AddressBar: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const k = tween(f, 2, 30, 0, 1);
  return (
    <FullHeat len={len}>
      <div style={{ width: 1180, height: 210, borderRadius: 105, background: 'rgba(255,255,255,0.16)', boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,0.32)', backdropFilter: 'blur(24px)', display: 'flex', alignItems: 'center', paddingLeft: 90, transform: `scale(${0.92 + 0.08 * k})`, opacity: k }}>
        <Typed text={URL} start={10} cps={15} size={110} color="#fff" cursor="#fff" weight={500} hideCursorAfter={999} />
      </div>
    </FullHeat>
  );
};

const ListTake: React.FC<{ item: ListItem; last: boolean }> = ({ item }) => {
  const f = useCurrentFrame();
  const k = tween(f, 0, 26, 0, 1);
  const leave = tween(f, item.frames - 10, item.frames, 1, 0, IN);
  const box = fit(item.rect ?? WHOLE, { x: 690, y: 80, width: 1160, height: 920 });
  return (
    <AbsoluteFill style={{ opacity: k * leave, transform: `translateY(${(1 - k) * 70 - (1 - leave) * 30}px)` }}>
      <Halo box={box} pad={60} />
      <Take shot={item.shot} from={item.from} rate={item.rate ?? 1} rect={item.rect ?? WHOLE} box={box} radius={18} style={{ boxShadow: '0 0 0 1px rgba(0,0,0,0.12), 0 36px 90px rgba(0,0,0,0.28)' }} />
    </AbsoluteFill>
  );
};

export type ListItem = { word: string; shot: string; from: number; rect?: Rect; frames: number; rate?: number; line?: string };

/** A list of words, the one that is on with its dot, beside its take in a heat glow (second reference's Ads, Socials, Emails, SEO). */
export const ListPanel: React.FC<{ len: number; tone: Tone; items: ListItem[]; extra?: string[] }> = ({ len, tone, items, extra = [] }) => {
  const f = useCurrentFrame();
  let t = 0;
  let idx = 0;
  const starts = items.map((it) => { const s = t; t += it.frames; return s; });
  for (let i = 0; i < items.length; i++) if (f >= starts[i]!) idx = i;
  const it = items[idx]!;
  const words = [...items.map((x) => x.word), ...extra];
  const size = 86;
  return (
    <AbsoluteFill>
      <Ground tone={tone} />
      <div style={{ position: 'absolute', left: 112, top: 0, bottom: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8 }}>
        {words.map((w, i) => {
          const on = i === idx;
          const was = i < items.length ? tween(f - (starts[i] ?? 0), 0, 18, 0, 1) * tween(f - (starts[i] ?? 0), items[i]!.frames - 6, items[i]!.frames + 8, 1, 0) : 0;
          const lit = f >= (starts[i] ?? 1e9) ? was : 0;
          const enter = tween(f, i * 3, i * 3 + 24, 0, 1);
          return (
            <div key={w} style={{ display: 'flex', alignItems: 'center', opacity: enter, transform: `translateX(${lit * 34 - 12}px)` }}>
              <div style={{ width: 24, height: 30, borderRadius: 7, marginRight: 22, background: SIGNAL, transform: `scale(${lit})`, marginLeft: -34 }} />
              <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: size, letterSpacing: '-0.03em', lineHeight: 1.16, color: tone === 'ink' ? WHITE : INK, opacity: 0.16 + 0.84 * lit }}>{w}</span>
              {on && false}
            </div>
          );
        })}
        {it.line && (
          <div style={{ position: 'relative', marginTop: 34, height: 110, width: 520 }}>
            <Words key={it.word} text={it.line} start={starts[idx]! + 8} end={starts[idx]! + it.frames} size={33} weight={500} color={dimOf(tone)} align="left" stagger={1.5} style={{ fontFamily: FONT_TEXT, letterSpacing: '-0.005em', lineHeight: 1.36 }} />
          </div>
        )}
      </div>
      {items.map((x, i) => (
        <Sequence key={x.word} from={starts[i]!} durationInFrames={x.frames} layout="none">
          <ListTake item={x} last={i === items.length - 1} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

const RollerTake: React.FC<{ frames: number; from: number; rect: Rect; halo: boolean }> = ({ frames, from, rect, halo }) => {
  const f = useCurrentFrame();
  const k = tween(f, 0, 26, 0, 1);
  const leave = tween(f, frames - 10, frames, 1, 0, IN);
  const box = fit(rect, { x: 800, y: 90, width: 1060, height: 900 });
  return (
    <AbsoluteFill style={{ opacity: k * leave, transform: `translateY(${(1 - k) * 70}px)` }}>
      {halo && <Halo box={box} pad={60} />}
      <Take shot="algo" from={from} rect={rect} box={box} radius={18} style={{ boxShadow: '0 0 0 1px rgba(255,255,255,0.08), 0 36px 90px rgba(0,0,0,0.35)' }} />
    </AbsoluteFill>
  );
};

export const KINDS = ['TWAP', 'Chase TWAP', 'VWAP', 'POV', 'Iceberg', 'Chase', 'Scale', 'DCA', 'Swarm', 'Conditional', 'Trailing stop', 'Fill fast', 'Bracket', 'Basket'];

/** The order kinds rolling past a dot (second reference's rolling list), real names from the ticket's menu, beside the real dialog. */
export const Roller: React.FC<{ len: number; tone: Tone; stepFrames: number; halo?: boolean; tag?: [string, string] }> = ({ len, tone, stepFrames, halo = true, tag }) => {
  const f = useCurrentFrame();
  const raw = f / stepFrames;
  const i = Math.floor(raw);
  const frac = interpolate(raw - i, [0, 0.55], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: OUT });
  const pos = i + frac;
  const row = 92;
  const k = tween(f, 0, 30, 0, 1) * tween(f, len - 10, len, 1, 0, IN);
  const half = Math.round(len * 0.45);
  const n = KINDS.length;
  return (
    <AbsoluteFill>
      <Ground tone={tone} />
      <div style={{ position: 'absolute', left: 110, top: 0, bottom: 0, width: 640, overflow: 'hidden', WebkitMaskImage: 'linear-gradient(180deg, transparent 8%, #000 34%, #000 66%, transparent 92%)', maskImage: 'linear-gradient(180deg, transparent 8%, #000 34%, #000 66%, transparent 92%)', opacity: k }}>
        {Array.from({ length: 13 }, (_, r) => {
          const c = Math.round(pos) + r - 6;
          const y = 540 + (c - pos) * row;
          const d = Math.abs(c - pos);
          const name = KINDS[((c % n) + n) % n]!;
          const on = Math.max(0, 1 - d * 1.6);
          return (
            <div key={c} style={{ position: 'absolute', left: 54 + on * 8 - d * 6, top: y - 44, height: 88, display: 'flex', alignItems: 'center', fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 74, letterSpacing: '-0.03em', whiteSpace: 'nowrap', color: tone === 'ink' ? WHITE : INK, opacity: 0.18 + 0.82 * on }}>{name}</div>
          );
        })}
        <div style={{ position: 'absolute', left: 8, top: 525, width: 24, height: 30, borderRadius: 7, background: SIGNAL }} />
      </div>
      {tag && <Tag n={tag[0]} text={tag[1]} start={2} end={len} tone={tone} />}
      <Sequence from={0} durationInFrames={half} layout="none"><RollerTake frames={half} from={P.algoMenuAt} rect={P.algo.side!} halo={halo} /></Sequence>
      <Sequence from={half} durationInFrames={len - half} layout="none"><RollerTake frames={len - half} from={P.algoPreviewAt} rect={P.algo.dialog!} halo={halo} /></Sequence>
    </AbsoluteFill>
  );
};

/** A count on rising heat bars (second reference's counter). Fourteen bars, one per real order kind. */
export const Counter: React.FC<{ len: number; tone: Tone; to: number; label: string }> = ({ len, tone, to, label }) => {
  const f = useCurrentFrame();
  const out = tween(f, len - 10, len, 1, 0, IN);
  const raw = interpolate(f, [4, len * 0.6], [0, to], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: OUT });
  const n = Math.round(raw);
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <Ground tone={tone} />
      <div style={{ position: 'absolute', left: 90, right: 90, bottom: 0, height: 560, display: 'flex', alignItems: 'flex-end', gap: 12 }}>
        {Array.from({ length: to }, (_, i) => {
          const k = tween(f, 4 + i * 3, 30 + i * 3, 0, 1);
          const c = i / (to - 1);
          const ci = Math.min(3, Math.floor(c * 4));
          return (
            <div key={i} style={{ flex: 1, height: `${(16 + (i / (to - 1)) ** 1.4 * 84) * k}%`, borderRadius: '18px 18px 0 0', background: `linear-gradient(180deg, ${HEAT[ci + 1]}, ${HEAT[ci]})` }} />
          );
        })}
      </div>
      <AbsoluteFill style={{ alignItems: 'center', paddingTop: 120 }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 280, letterSpacing: '-0.05em', lineHeight: 1, color: inkOf(tone), fontVariantNumeric: 'tabular-nums' }}>{n}</div>
        <div style={{ marginTop: 6 }}><Words text={label} start={14} size={52} weight={500} color={inkOf(tone)} /></div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export type TileSpec = { shot: string; from: number; rect: Rect; x: number; y: number; w: number; drift?: number; delay?: number };

/** Real panels floating around one line (second reference's tiles), each whole and inside the frame. */
export const Tiles: React.FC<{ len: number; tone: Tone; tiles: TileSpec[]; text: string; size?: number; halo?: boolean }> = ({ len, tone, tiles, text, size = 96 }) => {
  const f = useCurrentFrame();
  const out = tween(f, len - 12, len, 1, 0, IN);
  return (
    <AbsoluteFill>
      <Ground tone={tone} />
      <AbsoluteFill style={{ opacity: out }}>
        {tiles.map((t, i) => {
          const k = tween(f, (t.delay ?? i * 3), (t.delay ?? i * 3) + 30, 0, 1);
          const dy = Math.sin(f / 50 + i * 1.3) * (t.drift ?? 7);
          const dx = Math.cos(f / 66 + i) * (t.drift ?? 7) * 0.6;
          const h = (t.rect.height / t.rect.width) * t.w;
          return (
            <div key={i} style={{ position: 'absolute', inset: 0, opacity: k, transform: `translate(${dx}px, ${dy + (1 - k) * 60}px) scale(${0.92 + 0.08 * k})`, transformOrigin: `${t.x + t.w / 2}px ${t.y + h / 2}px` }}>
              <Take shot={t.shot} from={t.from} rect={t.rect} box={{ x: t.x, y: t.y, width: t.w, height: h }} radius={Math.max(10, t.w * 0.03)} style={{ boxShadow: tone === 'ink' ? '0 0 0 1px rgba(255,255,255,0.1), 0 24px 60px rgba(0,0,0,0.6)' : '0 0 0 1px rgba(0,0,0,0.1), 0 24px 60px rgba(0,0,0,0.22)' }} />
            </div>
          );
        })}
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ padding: '26px 60px', borderRadius: 40, background: tone === 'ink' ? 'rgba(11,11,11,0.72)' : 'rgba(247,247,245,0.78)', backdropFilter: 'blur(26px)' }}>
          <Words text={text} start={10} end={len} size={size} color={inkOf(tone)} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** A big switch on the brand's green (second reference's Autopilot). */
export const Toggle: React.FC<{ at: number; scale?: number; tone?: Tone }> = ({ at, scale = 1, tone = 'paper' }) => {
  const f = useCurrentFrame();
  const k = tween(f, at, at + 20, 0, 1, OUT);
  const w = 216 * scale;
  const h = 116 * scale;
  const pad = 12 * scale;
  const d = h - pad * 2;
  return (
    <div style={{ position: 'relative', width: w, height: h, borderRadius: h / 2, background: k > 0.5 ? SIGNAL : tone === 'ink' ? '#3a3a3a' : '#c8c8c6', transition: 'none', opacity: 1 }}>
      <div style={{ position: 'absolute', top: pad, left: pad + (w - d - pad * 2) * k, width: d, height: d, borderRadius: d * 0.28, background: '#fff', boxShadow: '0 4px 14px rgba(0,0,0,0.25)' }} />
    </div>
  );
};

/** The bots: the page is not built yet, so it is only ever seen through heavy blur and the ribs. The switch, then "Get access" in the app's beta blue, as on the live nav (bots are for the beta list). */
export const BotsScene: React.FC<{ len: number; tone: Tone; flipAt: number; nightAt?: number }> = ({ len, tone, flipAt, nightAt }) => {
  const f = useCurrentFrame();
  const k = tween(f, 0, 30, 0, 1) * tween(f, len - 10, len, 1, 0, IN);
  const night = nightAt ? tween(f, nightAt, nightAt + 50, 0, 1, INOUT) : 0;
  const box: Rect = { x: 280, y: 110, width: 1360, height: 765 };
  const ground = tone === 'paper' ? PAPER : INK;
  const blurNow = tween(f, flipAt, flipAt + 40, 44, 22);
  return (
    <AbsoluteFill style={{ background: ground }}>
      {nightAt && <AbsoluteFill style={{ background: INK, opacity: night }} />}
      <AbsoluteFill style={{ opacity: k }}>
        <Halo box={box} pad={70} opacity={0.9} />
        <Take shot="bots" from={0.5} rect={WHOLE} box={box} radius={26} blur={blurNow} />
        {/* the frost over it: nothing of the page can be read */}
        <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.width, height: box.height, borderRadius: 26, background: tone === 'paper' ? `rgba(255,255,255,${0.08 * (1 - night)})` : 'rgba(0,0,0,0.25)', boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,0.22)' }} />
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', paddingBottom: 90 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 40, padding: '34px 54px', borderRadius: 40, background: 'rgba(11,11,11,0.55)', backdropFilter: 'blur(30px)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)' }}>
            <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 130, letterSpacing: '-0.04em', color: '#fff' }}>Bots</span>
            <Toggle at={flipAt} tone="ink" />
          </div>
          <div style={{ marginTop: 28, opacity: tween(f, flipAt + 16, flipAt + 40, 0, 1) }}>
            <Pill text="Get access" size={42} tone="ink" style={{ color: '#7fb0ff', background: 'rgba(76,141,255,0.24)', backdropFilter: 'blur(20px)' }} />
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
      {nightAt && (
        <AbsoluteFill style={{ justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 56, opacity: tween(f, nightAt - 30, nightAt - 10, 0, 1) * k }}>
          <div style={{ display: 'flex', gap: 22, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 66, letterSpacing: '-0.03em' }}>
            <span style={{ color: interpolate(night, [0, 1], [0, 1]) > 0.5 ? WHITE : INK }}>All day.</span>
            <span style={{ color: night > 0.5 ? WHITE : INK, opacity: tween(f, nightAt, nightAt + 24, 0, 1) }}>All night.</span>
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------- the end */

/** The last frame: the intro's logo built again on ink, "Introducing" small above it. Only that. */
export const EndCard: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const built = interpolate(f, [6, 50], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const wide = tween(f, 40, 84, 0, 1);
  return (
    <AbsoluteFill>
      <Ground tone="ink" />
      <DotGrid tone="ink" seed="end" opacity={0.7} />
      <GhostLetters />
      <MicroData rows={TAPE.slice(0, 5)} at={{ right: 64, top: 54 }} from={20} />
      <MicroData rows={TAPE.slice(5)} at={{ right: 64, bottom: 54 }} from={34} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + (f / len) * 0.03})`, willChange: 'transform' }}>
        <div style={{ marginBottom: 28, minHeight: 46 }}><Typed text="Introducing" start={70} cps={18} size={40} weight={500} color={MUTED} /></div>
        <Lockup height={128} rule reveal={wide} built={built} />
        <div style={{ marginTop: 56, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 36, color: MUTED, opacity: tween(f, 150, 180, 0, 1), transform: `translateY(${(1 - tween(f, 150, 180, 0, 1)) * 14}px)` }}>Apply for early access to new features.</div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export { BlockField, P, DOWN, FONT_NUM };
