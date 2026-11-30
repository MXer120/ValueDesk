/**
 * THE SOPOINTS FILM (owner 2026-11-16): the /points page with a demo account, in the first film's language,
 * cut on the same beat. Edit like timeline.ts, then:
 *
 *   node marketing/video/capture/assemble.mjs --film sp            changed scenes, then the film
 *   node marketing/video/capture/assemble.mjs --film sp card       one scene as a clip
 *
 * Takes: capture/sopoints.mts (p-signin, p-card, p-duo0..3, p-table), then capture/frames.mjs p-... and capture/shots.mjs.
 */
import { P } from './shots';
import type { Scene } from './timeline';

type R = { x: number; y: number; width: number; height: number };
const WHOLE: R = { x: 0, y: 0, width: 1920, height: 1080 };
const at = (take: string, part: string, pad = 0): R => {
  const r = (P as Record<string, Record<string, R>>)[take]?.[part];
  return r ? { x: r.x - pad, y: r.y - pad, width: r.width + pad * 2, height: r.height + pad * 2 } : WHOLE;
};

/** The first film's beat: a bar is ~2.56 s from the drop on. */
const HIT = { drop: 7.76, h3: 12.82, h5: 17.94, h6: 20.33, h7: 22.92, h8: 25.54, h9: 28.09, h10: 30.66, h11: 33.23, h12: 35.81, h13: 38.41, h15: 43.31 };
const between = (a: number, b: number) => Math.round((b - a) * 60) / 60;

export const SP_SCENES: Scene[] = [
  { id: 'title', kind: 'sp-title', seconds: HIT.drop, wipe: true },

  /* The button, one press, the page fills: the camera leaves the button for the tier card. */
  { id: 'signin', kind: 'macro', seconds: between(HIT.drop, HIT.h3), take: 'p-signin', from: 0.2, rect: { x: 400, y: 150, width: 1200, height: 900 }, width: 1700, blur: 5,
    /* 'This week so far' is veiled 'Coming soon' in the app: softened, never shown. */
    soften: [{ x: 404, y: 405, width: 586, height: 316 }],
    a: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 }, b: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    path: [
      { at: 0, rx: 16, ry: -12, rz: -3, x: -520, y: -90, s: 1, fx: 0.9, fy: 0.58, fr: 0.42 },
      { at: 2.1, rx: 15, ry: -11, rz: -3, x: -560, y: -100, s: 1.05, fx: 0.9, fy: 0.58, fr: 0.42 },
      { at: 3.2, rx: 18, ry: 8, rz: 3, x: 140, y: 320, s: 0.96, fx: 0.3, fy: 0.2, fr: 0.6 },
      { at: 5.06, rx: 17, ry: 7, rz: 3, x: 90, y: 300, s: 0.99, fx: 0.3, fy: 0.2, fr: 0.6 },
    ],
    lines: [{ at: 0.1, until: 2.5, text: 'Sign once.' }, { at: 2.6, until: 5, text: 'Free. No gas.' }] },

  { id: 'card', kind: 'macro', seconds: between(HIT.h3, HIT.h5), take: 'p-card', from: 0.3, rect: at('p-card', 'top', 20), width: 1900, text: 'Your tier, your rank.',
    a: { rx: 20, ry: -14, rz: -3, x: 860, y: 30, s: 1 }, b: { rx: 18, ry: -11, rz: -2, x: 780, y: 10, s: 1.05 }, focus: { x: 0.2, y: 0.5, r: 0.42 }, blur: 5 },

  { id: 'squad', kind: 'macro', seconds: between(HIT.h5, HIT.h6), take: 'p-duo0', from: 4.2, rect: at('p-duo0', 'right', 16), width: 1800, text: 'Your squad boost.',
    a: { rx: 30, ry: -8, rz: -6, x: 260, y: 20, s: 1 }, b: { rx: 28, ry: -6, rz: -5, x: 200, y: 0, s: 1.04 }, focus: { x: 0.55, y: 0.5, r: 0.6 }, blur: 5 },

  { id: 'weeks', kind: 'macro', seconds: between(HIT.h6, HIT.h7), take: 'p-duo1', from: 2.4, rate: 0.9, rect: at('p-duo1', 'left', 16), width: 1800, text: 'Points, week by week.',
    a: { rx: 26, ry: 10, rz: 5, x: 240, y: 30, s: 1 }, b: { rx: 24, ry: 8, rz: 4, x: 180, y: 10, s: 1.04 }, focus: { x: 0.6, y: 0.55, r: 0.6 }, blur: 5 },

  { id: 'difficulty', kind: 'macro', seconds: between(HIT.h7, HIT.h8), take: 'p-duo1', from: 7.3, rate: 0.85, rect: at('p-duo1', 'right', 16), width: 1800, text: 'What a point costs you.',
    a: { rx: 30, ry: -10, rz: -6, x: 240, y: 30, s: 1 }, b: { rx: 28, ry: -8, rz: -5, x: 180, y: 10, s: 1.04 }, focus: { x: 0.6, y: 0.55, r: 0.6 }, blur: 5 },

  { id: 'season', kind: 'macro', seconds: between(HIT.h8, HIT.h9), take: 'p-duo2', from: 2.4, rate: 0.9, rect: at('p-duo2', 'left', 16), width: 1800, text: 'Your climb through the tiers.',
    a: { rx: 22, ry: 12, rz: 5, x: 260, y: 20, s: 1 }, b: { rx: 20, ry: 9, rz: 4, x: 190, y: 0, s: 1.04 }, focus: { x: 0.6, y: 0.5, r: 0.6 }, blur: 5 },

  { id: 'mix', kind: 'macro', seconds: between(HIT.h9, HIT.h10), take: 'p-duo3', from: 0.6, rect: at('p-duo3', 'left', 16), width: 1400, text: 'Where your points come from.',
    a: { rx: 24, ry: -12, rz: -5, x: 720, y: 20, s: 0.94 }, b: { rx: 22, ry: -9, rz: -4, x: 680, y: 0, s: 0.98 }, focus: { x: 0.45, y: 0.55, r: 0.6 }, blur: 5 },

  { id: 'table', kind: 'macro', seconds: between(HIT.h10, HIT.h11), take: 'p-table', from: 0.3, rect: WHOLE, width: 2600, text: 'Every week, every figure.',
    a: { rx: 26, ry: 8, rz: 4, x: 260, y: 40, s: 1 }, b: { rx: 24, ry: 6, rz: 3, x: 160, y: 0, s: 1.04 }, focus: { x: 0.5, y: 0.55, r: 0.5 }, blur: 5 },

  { id: 'decode', kind: 'sp-decode', seconds: between(HIT.h11, HIT.h13) },
  { id: 'outro', kind: 'sp-outro', seconds: between(HIT.h13, HIT.h15) },
];

export const SP_FILM = {
  name: 'valuedesk-sopoints-launch',
  song: 'beat-film.wav',
  /** The song is cut at the film's end: fade it over this many seconds. */
  fadeOut: 2.2,
  order: SP_SCENES.map((s) => s.id),
};
