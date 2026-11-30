/**
 * Original music for the launch cuts, written from code: every sample is computed here, no sample
 * library, no loop pack, no third-party recording. So there is no licence to clear: the track belongs to
 * whoever owns this code. It follows src/launch/cues.json, the film's own beat grid, so wipes, words and
 * cuts land on the music.
 *
 *   node marketing/video/audio/synth.mjs [signal glass flip]
 *
 * Writes ~/vd-video-deps/public/audio/<name>.wav and an AAC .m4a at about -14 LUFS (X's players and
 * most social platforms normalise near there).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CUES = JSON.parse(readFileSync(join(HERE, '..', 'src', 'launch', 'cues.json'), 'utf8'));
const DEPS = join(homedir(), 'vd-video-deps');
const OUT = join(DEPS, 'public', 'audio');
const FFMPEG = join(DEPS, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe');
const SR = 48000;

/* Seeded noise, so a re-render is the same track. */
let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const noise = () => rnd() * 2 - 1;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

class Bus {
  constructor(n) { this.l = new Float32Array(n); this.r = new Float32Array(n); this.n = n; }
  add(i, l, r = l) { if (i >= 0 && i < this.n) { this.l[i] += l; this.r[i] += r; } }
}

/** One-pole lowpass as a closure. */
const lp = (fc) => { let y = 0; const a = 1 - Math.exp((-2 * Math.PI * fc) / SR); return (x, f2) => { const k = f2 ? 1 - Math.exp((-2 * Math.PI * f2) / SR) : a; y += k * (x - y); return y; }; };
/** State-variable filter: resonant low/band. */
const svf = () => { let lo = 0; let ba = 0; return (x, fc, q = 0.7) => { const f = 2 * Math.sin((Math.PI * Math.min(fc, SR / 6.5)) / SR); const hi = x - lo - q * ba; ba += f * hi; lo += f * ba; return { lo, ba, hi }; }; };

function kick(bus, t, gain = 1, body = 1) {
  const i0 = Math.round(t * SR); const len = Math.round(0.42 * SR);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    const f = 44 + 150 * Math.exp(-s * 34) + 30 * Math.exp(-s * 300);
    ph += (2 * Math.PI * f) / SR;
    const env = Math.exp(-s * 7.5 / body);
    const click = i < 240 ? noise() * 0.22 * (1 - i / 240) : 0;
    const x = Math.tanh(Math.sin(ph) * env * 2.1) * 0.78 + click;
    bus.add(i0 + i, x * gain);
  }
}
function clap(bus, t, gain = 1) {
  const i0 = Math.round(t * SR); const len = Math.round(0.26 * SR);
  const f = svf();
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    const bursts = s < 0.03 ? (Math.sin(s * 2 * Math.PI * 95) > 0 ? 1 : 0.15) : 1;
    const env = (s < 0.03 ? 0.9 : Math.exp(-(s - 0.03) * 22)) * bursts;
    const { ba } = f(noise(), 1500, 0.8);
    const w = ba * env * 0.9;
    bus.add(i0 + i, w * gain * (1 + 0.15 * Math.sin(i * 0.002)), w * gain * (1 - 0.15 * Math.sin(i * 0.002)));
  }
}
function hat(bus, t, gain = 1, open = false, pan = 0) {
  const i0 = Math.round(t * SR); const len = Math.round((open ? 0.22 : 0.05) * SR);
  let prev = 0;
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    const env = Math.exp(-s * (open ? 18 : 90));
    const x = noise(); const hi = x - prev; prev = x;
    const m = Math.sin(s * 2 * Math.PI * 7300) * 0.3 + Math.sin(s * 2 * Math.PI * 10300) * 0.2;
    const v = (hi * 0.55 + m * hi) * env * gain;
    bus.add(i0 + i, v * (1 - pan), v * (1 + pan));
  }
}
function tick(bus, t, gain = 1, pan = 0, freq = 3200) {
  const i0 = Math.round(t * SR); const len = Math.round(0.03 * SR);
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    const v = Math.sin(s * 2 * Math.PI * freq) * Math.exp(-s * 240) * gain;
    bus.add(i0 + i, v * (1 - pan), v * (1 + pan));
  }
}
/** A digital block burst for the wipes: a run of tiny blips, rising. */
function wipeFx(bus, t, dur, gain = 1, up = true) {
  const n = 22;
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1);
    const when = t + dur * u * (0.9 + 0.1 * rnd());
    const f = up ? 700 + 3800 * u ** 1.5 + rnd() * 500 : 3800 - 2600 * u + rnd() * 400;
    tick(bus, when, gain * (0.22 + 0.5 * u), (rnd() * 2 - 1) * 0.8, f);
  }
}
/** A low hit with air on a cut: felt, not heard as a drum. */
function impact(bus, t, gain = 1) {
  const i0 = Math.round(t * SR); const len = Math.round(1.5 * SR);
  let ph = 0; const f1 = lp(2400);
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    const f = 36 + 60 * Math.exp(-s * 16);
    ph += (2 * Math.PI * f) / SR;
    const sub = Math.sin(ph) * Math.exp(-s * 3.4);
    const air = f1(noise(), 400 + 3000 * Math.exp(-s * 5)) * Math.exp(-s * 4.2) * 0.55;
    const w = 0.012 * Math.sin(s * 40);
    bus.add(i0 + i, (Math.tanh(sub * 1.3) * 0.85 + air * (1 + w)) * gain, (Math.tanh(sub * 1.3) * 0.85 + air * (1 - w)) * gain);
  }
}
/** A short, hard filter-noise rise into a beat. */
function riser(bus, tEnd, dur, gain = 1) {
  const i0 = Math.round((tEnd - dur) * SR); const len = Math.round(dur * SR);
  const f = svf(); const g = svf();
  for (let i = 0; i < len; i++) {
    const u = i / len;
    const { ba } = f(noise(), 300 + 7000 * u ** 2.6, 0.5);
    const { ba: bb } = g(noise(), 340 + 7600 * u ** 2.6, 0.5);
    const env = u ** 2.2 * gain * (u > 0.985 ? (1 - u) / 0.015 : 1);
    bus.add(i0 + i, ba * env * 0.5, bb * env * 0.5);
  }
}
/** A sub bass note with a little growl, for the sidechained low end. */
function bass(bus, t, dur, midi, gain = 1, growl = 0.3) {
  const i0 = Math.round(t * SR); const len = Math.round(dur * SR);
  const f0 = mtof(midi); let p1 = 0; let p2 = 0; const f = svf();
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    p1 = (p1 + f0 / SR) % 1; p2 = (p2 + (f0 * 1.003) / SR) % 1;
    const saw = (p1 * 2 - 1) * 0.5 + (p2 * 2 - 1) * 0.5;
    const { lo } = f(saw, 240 + 760 * growl * Math.exp(-s * 7), 0.5);
    const sub = Math.sin(2 * Math.PI * f0 * s);
    const env = Math.min(1, s * 200) * Math.min(1, (dur - s) * 90);
    bus.add(i0 + i, Math.tanh((sub * 0.72 + lo * 0.5) * 1.25) * env * gain * 0.72);
  }
}
/** A detuned-saw chord, as the music's body. Filter opens over `cutoff`. */
function pad(bus, t, dur, notes, gain = 1, cutoff = [500, 1400], attack = 0.09, release = 0.26, width = 1) {
  const i0 = Math.round(t * SR); const len = Math.round((dur + release) * SR);
  const voices = [];
  for (const m of notes) for (const d of [-0.11, -0.04, 0.05, 0.12]) voices.push({ f: mtof(m) * 2 ** (d / 12), p: rnd(), pan: d * 5.2 * width });
  const fl = svf(); const fr = svf();
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    const u = Math.min(1, s / dur);
    let l = 0; let r = 0;
    for (const v of voices) {
      v.p = (v.p + v.f / SR) % 1;
      const x = v.p * 2 - 1;
      l += x * (1 - v.pan * 0.8); r += x * (1 + v.pan * 0.8);
    }
    const c = cutoff[0] + (cutoff[1] - cutoff[0]) * u;
    const env = Math.min(1, s / attack) * (s > dur ? Math.max(0, 1 - (s - dur) / release) : 1);
    const a = fl(l, c, 0.75).lo; const b = fr(r, c, 0.75).lo;
    const k = (0.2 * gain * env) / Math.sqrt(voices.length);
    bus.add(i0 + i, a * k, b * k);
  }
}
/** A plucked note: the arpeggio voice. Square-ish, with a quick filter blip. */
function pluck(bus, t, midi, gain = 1, pan = 0, tone = 2600, decay = 9) {
  const i0 = Math.round(t * SR); const len = Math.round(0.55 * SR);
  const f0 = mtof(midi); let p1 = rnd(); let p2 = rnd(); const f = svf();
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    p1 = (p1 + f0 / SR) % 1; p2 = (p2 + (f0 * 1.005) / SR) % 1;
    const x = (p1 < 0.42 ? 1 : -1) * 0.5 + (p2 * 2 - 1) * 0.5;
    const { lo } = f(x, 300 + tone * Math.exp(-s * 13), 0.6);
    const v = lo * Math.exp(-s * decay) * Math.min(1, s * 900) * gain * 0.34;
    bus.add(i0 + i, v * (1 - pan), v * (1 + pan));
  }
}
/** A warm bell for the logo and the end: sine partials. */
function bell(bus, t, midi, gain = 1, pan = 0, decay = 2.6) {
  const i0 = Math.round(t * SR); const len = Math.round(2.6 * SR);
  const f0 = mtof(midi);
  for (let i = 0; i < len; i++) {
    const s = i / SR;
    const x = Math.sin(2 * Math.PI * f0 * s) * Math.exp(-s * decay) + 0.45 * Math.sin(2 * Math.PI * f0 * 2.01 * s) * Math.exp(-s * decay * 1.8) + 0.22 * Math.sin(2 * Math.PI * f0 * 3.98 * s) * Math.exp(-s * decay * 3.2) + 0.08 * Math.sin(2 * Math.PI * f0 * 7.03 * s) * Math.exp(-s * 18);
    const v = x * Math.min(1, s * 800) * gain * 0.3;
    bus.add(i0 + i, v * (1 - pan), v * (1 + pan));
  }
}

/** Stereo feedback delay, for the plucks and bells. */
function delay(bus, time, fb, mix, hpFc = 300) {
  const n = Math.round(time * SR);
  const dl = new Float32Array(bus.n + n); const dr = new Float32Array(bus.n + n);
  const out = new Bus(bus.n);
  const f1 = lp(3800); const f2 = lp(3800); const h1 = lp(hpFc); const h2 = lp(hpFc);
  for (let i = 0; i < bus.n; i++) {
    const a = i >= n ? dl[i - n] : 0; const b = i >= n ? dr[i - n] : 0;
    out.add(i, a * mix, b * mix);
    const fa = f1(a); const fb2 = f2(b);
    dl[i] = bus.r[i] + (fb2 - h2(fb2)) * fb; dr[i] = bus.l[i] + (fa - h1(fa)) * fb;
  }
  return out;
}
/** A small plate: four comb filters, then the highs roll off. For space, never wash. */
function plate(bus, secs = 1.4, mix = 0.2) {
  const out = new Bus(bus.n);
  for (const [ch, offs] of [[bus.l, [1553, 1871, 2213, 2593]], [bus.r, [1621, 1933, 2269, 2647]]]) {
    const dst = ch === bus.l ? out.l : out.r;
    for (const d of offs) {
      const g = 10 ** ((-3 * d) / (SR * secs));
      const b = new Float32Array(d); let w = 0; let damp = 0;
      for (let i = 0; i < bus.n; i++) {
        const y = b[w];
        damp += 0.3 * (y - damp);
        b[w] = ch[i] + damp * g;
        w = (w + 1) % d;
        dst[i] += y * (mix / offs.length);
      }
    }
  }
  return out;
}
/** The pumping that glues it: dips on each kick. */
function duck(bus, beats, depth = 0.7, recover = 0.2) {
  const env = new Float32Array(bus.n).fill(1);
  for (const t of beats) {
    const i0 = Math.round(t * SR); const len = Math.round(recover * SR);
    for (let i = 0; i < len; i++) {
      const u = i / len;
      const g = 1 - depth * (1 - u * u * (3 - 2 * u));
      if (i0 + i < bus.n) env[i0 + i] = Math.min(env[i0 + i], g);
    }
  }
  for (let i = 0; i < bus.n; i++) { bus.l[i] *= env[i]; bus.r[i] *= env[i]; }
}
const mix = (dst, src, g = 1) => { for (let i = 0; i < dst.n; i++) { dst.l[i] += src.l[i] * g; dst.r[i] += src.r[i] * g; } };

const PROGRESS = {
  signal: { root: 45, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 65]], basses: [33, 29, 36, 31], arp: [69, 72, 76, 79, 76, 72, 69, 67] },
  glass: { root: 41, chords: [[53, 57, 60, 64], [50, 53, 57, 60], [46, 50, 53, 57], [48, 52, 55, 58]], basses: [29, 26, 34, 36], arp: [72, 77, 81, 84, 81, 77, 72, 79] },
  flip: { root: 38, chords: [[50, 53, 57, 60], [46, 50, 53, 57], [41, 48, 53, 57], [45, 49, 52, 55]], basses: [26, 34, 29, 33], arp: [69, 74, 77, 81, 77, 74, 69, 72] },
};

function render(name) {
  seed = name.length * 7919 + 13;
  const c = CUES[name];
  const beat = 60 / c.bpm;
  const secs = c.beats * beat + 3;
  const n = Math.round(secs * SR);
  const T = (b) => b * beat;
  const P = PROGRESS[name];
  const drums = new Bus(n); const low = new Bus(n); const body = new Bus(n); const lead = new Bus(n); const fx = new Bus(n);
  const [dropA, dropB] = c.drop;
  const [breakA, breakB] = c.break;
  const endBeat = c.end;

  const kicks = [];
  const inBreak = (b) => b >= breakA && b < breakB;
  const full = (b) => b >= dropA && b < dropB && !inBreak(b);

  for (let b = 0; b < c.beats; b += 0.25) {
    const q = Math.round(b * 4) % 4;
    const onBeat = q === 0;
    if (name === 'signal') {
      if (b >= 4 && b < dropA && onBeat && Math.floor(b) % 2 === 0) { kick(drums, T(b), 0.55); kicks.push(T(b)); }
      if (full(b)) {
        if (onBeat) { kick(drums, T(b), 1); kicks.push(T(b)); }
        if (q === 0 && Math.floor(b) % 2 === 1) clap(drums, T(b), 0.5);
        if (q === 2) hat(drums, T(b), 0.42, Math.floor(b) % 4 === 3);
        if (q === 1 || q === 3) hat(drums, T(b), 0.16, false, 0.3);
        if (q === 3 && Math.floor(b / 4) % 2 === 1 && rnd() > 0.5) tick(drums, T(b), 0.25, 0.5, 2400);
      }
    } else if (name === 'glass') {
      if (b >= 24 && b < dropA && onBeat && Math.floor(b) % 2 === 0) { kick(drums, T(b), 0.4, 1.3); kicks.push(T(b)); }
      if (full(b)) {
        if (onBeat) { kick(drums, T(b), 0.8, 1.3); kicks.push(T(b)); }
        if (q === 0 && Math.floor(b) % 2 === 1) clap(drums, T(b), 0.32);
        if (q === 2) hat(drums, T(b), 0.26, Math.floor(b) % 2 === 1);
        if (q === 3 && Math.floor(b) % 2 === 1) hat(drums, T(b), 0.12, false, -0.3);
      }
    } else {
      if (b >= 2 && b < dropA && onBeat) { kick(drums, T(b), 0.5); kicks.push(T(b)); }
      if (full(b)) {
        if (onBeat) { kick(drums, T(b), 0.92); kicks.push(T(b)); }
        if (q === 0 && Math.floor(b) % 2 === 1) clap(drums, T(b), 0.42);
        if (q === 2) hat(drums, T(b), 0.34, Math.floor(b) % 8 === 7);
        if (q === 1) hat(drums, T(b), 0.12, false, -0.35);
        if (q === 3) hat(drums, T(b), 0.14, false, 0.35);
      }
    }
  }

  // harmony: one chord a bar
  for (let bar = 0; bar * 4 < endBeat; bar++) {
    const b = bar * 4;
    const i = bar % 4;
    const chord = P.chords[i];
    const started = name === 'glass' ? true : b >= (name === 'signal' ? 8 : 6);
    const isFull = b >= dropA && b < dropB;
    const open = isFull ? (name === 'glass' ? [900, 2600] : [700, 2200]) : [300, name === 'glass' ? 1500 : 900];
    if (started && !(b >= breakA && b < breakB)) pad(body, T(b), T(4) - T(0) - 0.02, chord, name === 'glass' ? 1.15 : 0.95, open, name === 'glass' ? 0.18 : 0.08, 0.35);
    if (isFull && !inBreak(b)) {
      for (let s = 0; s < 16; s++) {
        const pattern = name === 'signal' ? [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0] : name === 'glass' ? [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0] : [1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0];
        if (pattern[s]) bass(low, T(b + s / 4), beat * (name === 'glass' ? 0.9 : 0.42), P.basses[i], 1, name === 'signal' ? 0.5 : 0.3);
      }
    }
    if (!isFull && b >= (name === 'signal' ? 12 : name === 'flip' ? 8 : 12)) bass(low, T(b), T(3.6), P.basses[i], 0.55, 0.1);
    if (isFull) {
      const arp = P.arp;
      for (let s = 0; s < 16; s++) {
        const when = b + s / 4;
        if (inBreak(when)) continue;
        const use = name === 'signal' ? s % 2 === 0 || s % 8 === 3 : name === 'glass' ? s % 3 === 0 : s % 2 === 0;
        if (use) pluck(lead, T(when), arp[(s + bar * 3) % arp.length] + (i === 1 ? -3 : i === 2 ? -5 : 0), name === 'glass' ? 0.8 : 0.62, s % 2 ? 0.45 : -0.45, name === 'glass' ? 3400 : 2400, name === 'glass' ? 7 : 11);
      }
    }
  }

  // sound for the picture
  const logoNotes = [P.root + 24, P.root + 31, P.root + 36];
  if (name !== 'glass') {
    logoNotes.forEach((m, i) => bell(lead, 0.12 + i * 0.11, m, 0.8 - i * 0.14, (i - 1) * 0.3));
    impact(fx, 0, 0.5);
    for (let k = 0; k < 18; k++) tick(fx, 0.1 + k * 0.038 + rnd() * 0.012, 0.12 + 0.2 * (k / 18), (rnd() * 2 - 1) * 0.7, 2200 + rnd() * 2600);
  } else {
    // the story opens on one soft note per word
    [0, 4, 8].forEach((b, i) => { bell(lead, T(b) + 0.05, P.root + 24 + [0, 7, 12][i], 0.75, (i - 1) * 0.3, 1.9); impact(fx, T(b), 0.18 + i * 0.06); });
    riser(fx, T(12), T(2), 0.2);
    riser(fx, T(18), T(2), 0.3);
    bell(lead, T(18), P.root + 36, 0.9, 0, 1.6); bell(lead, T(18), P.root + 43, 0.5, 0.25, 1.6);
    logoNotes.forEach((m, i) => bell(lead, T(26) + i * 0.1, m + 12, 0.8 - i * 0.14, (i - 1) * 0.3));
  }
  for (const b of c.hits) {
    if (b === 0) continue;
    const big = b === dropA || b === dropB || b === c.wipes?.[0]?.[0];
    impact(fx, T(b), big ? 0.72 : (name === 'glass' ? 0.2 : 0.3));
  }
  for (const [b] of c.wipes ?? []) wipeFx(fx, T(b - 1), beat, name === 'flip' ? 0.5 : 0.55);
  for (const b of c.fields ?? []) wipeFx(fx, T(b - 1), beat * 2, 0.32, true);
  riser(fx, T(dropA), T(4), name === 'glass' ? 0.42 : 0.55);
  riser(fx, T(dropB), T(4), name === 'glass' ? 0.42 : 0.55);
  for (const [a, z] of c.typed ?? []) {
    const cps = 15 * beat; // keys a beat, as the film types
    for (let k = 0; k < (z - a) * cps; k++) tick(fx, T(a) + (k * beat) / cps, 0.22, (rnd() - 0.5) * 0.3, 1800 + rnd() * 500);
  }
  // the switch
  for (const b of c.flip ?? []) { tick(fx, T(b), 0.9, 0, 1500); tick(fx, T(b) + 0.05, 0.7, 0, 2300); bell(lead, T(b) + 0.03, P.root + 36, 0.8, 0, 3.4); bell(lead, T(b) + 0.09, P.root + 43, 0.5, 0.2, 3.4); }
  // the last chord rings out under the end card
  pad(body, T(endBeat), T(c.beats - endBeat) + 1.6, P.chords[0], name === 'glass' ? 1.1 : 0.9, [1500, 500], 0.02, 1.2);
  bass(low, T(endBeat), T(c.beats - endBeat) + 0.8, P.basses[0], 0.5, 0.05);
  [0, 7, 12, 16].forEach((d, i) => bell(lead, T(endBeat) + i * 0.13, P.root + 24 + d, 0.8 - i * 0.12, (i - 1.5) * 0.25, 1.5));

  duck(low, kicks, 0.86, beat * 0.55);
  duck(body, kicks, name === 'glass' ? 0.42 : 0.55, beat * 0.7);
  duck(lead, kicks, 0.22, beat * 0.5);

  const echoes = delay(lead, beat * 0.75, 0.42, 0.34);
  const room = plate(lead, 1.5, 0.24);
  const roomBody = plate(body, 1.2, 0.09);
  const fxRoom = plate(fx, 1.3, 0.12);

  const master = new Bus(n);
  mix(master, drums, 0.95); mix(master, low, 0.82); mix(master, body, 0.8); mix(master, lead, 0.64); mix(master, fx, 0.74);
  mix(master, echoes, 0.6); mix(master, room, 0.7); mix(master, roomBody, 0.6); mix(master, fxRoom, 0.6);

  // bus glue, then a fade to digital silence at the film's end
  const filmEnd = c.beats * beat;
  const stop = Math.round(filmEnd * SR);
  const fadeLen = Math.round(1.2 * SR);
  for (let i = 0; i < n; i++) {
    let g = 1;
    if (i > stop - fadeLen) g = Math.max(0, (stop - i) / fadeLen);
    master.l[i] = Math.tanh(master.l[i] * 1.05) * g;
    master.r[i] = Math.tanh(master.r[i] * 1.05) * g;
  }
  // write only the film's length
  const total = stop;
  const pcm = Buffer.alloc(44 + total * 4);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + total * 4, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22);
  pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28); pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(total * 4, 40);
  let peak = 0; let e = 0;
  for (let i = 0; i < total; i++) { peak = Math.max(peak, Math.abs(master.l[i]), Math.abs(master.r[i])); e += master.l[i] ** 2 + master.r[i] ** 2; }
  const scale = 0.89 / Math.max(peak, 1e-6);
  for (let i = 0; i < total; i++) {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, master.l[i] * scale)) * 32767), 44 + i * 4);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, master.r[i] * scale)) * 32767), 46 + i * 4);
  }
  const wav = join(OUT, `${name}.wav`);
  writeFileSync(wav, pcm);
  console.log(name, `${(total / SR).toFixed(2)} s, ${c.bpm.toFixed(1)} BPM, rms ${(20 * Math.log10(Math.sqrt(e / (2 * total)) * scale)).toFixed(1)} dBFS`);

  // measure, then normalise to -14 LUFS with a true-peak ceiling, as AAC
  const m4a = join(OUT, `${name}.m4a`);
  const r = spawnSync(FFMPEG, ['-hide_banner', '-y', '-i', wav, '-af', 'loudnorm=I=-14:TP=-1.5:LRA=9:linear=true', '-ar', '48000', '-c:a', 'aac', '-b:a', '256k', '-f', 'mp4', m4a], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  console.log(' ->', m4a);
}

mkdirSync(OUT, { recursive: true });
const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(CUES)) render(name);
