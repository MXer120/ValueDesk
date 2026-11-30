/**
 * THE FILM. One entry per scene, in order. This file is all you edit:
 *
 *   remove a scene     delete its id from `order` (its entry can stay)
 *   move a scene       move its id in `order`
 *   change wording     edit its `text`
 *   change timing      edit `seconds` or `from`
 *   change a shot      edit its camera `a` (start) and `b` (end), or `focus`
 *   new UI             re-record its take (capture/demo.mts <take>, capture/frames.mjs <take>, capture/shots.mjs)
 *   new song           put the file in ~/vd-video-deps/public/audio, name it in `song`
 *
 * Then `node marketing/video/capture/assemble.mjs`: only the scenes that changed are rendered, the rest
 * are kept, and the film is stitched without re-encoding. `assemble.mjs <id>` renders one scene as a clip.
 */
import { M, P } from './shots';
import type { FeatureProps } from './Feature';
import type { TiltProps, WallProps } from './Stage';
import type { MacroProps } from './Present';
import type { Laptop3DProps } from './Laptop3D';

type Flag = { id: string; wipe?: boolean };
export type Scene = Flag & (
  | { kind: 'intro' | 'venues' | 'end' | 'bots' | 'kinds' | 'logo' | 'sp-title' | 'sp2-title' | 'sp2-levers' | 'sp-decode' | 'sp-outro' | 'wl-title' | 'wl-outro'; seconds: number }
  | { kind: 'line'; seconds: number; text: string; size?: number }
  | ({ kind: 'feature' } & FeatureProps)
  | ({ kind: 'tilt' } & TiltProps)
  | ({ kind: 'wall' } & WallProps)
  | ({ kind: 'macro'; seconds: number } & MacroProps)
  | ({ kind: 'laptop3d'; seconds: number } & Laptop3DProps)
);

const WHOLE = { x: 0, y: 0, width: 1920, height: 1080 };
const lqm = (take: string) => P[take]?.lqm ?? WHOLE;
const FEED = P['d-news']?.feed;

/** The beat's hits, measured from the file: every cut lands on one. The first drop is 7.76, the breakdown 51.91, the second drop 59.38. */
const HIT = { drop: 7.76, h3: 12.82, h6: 20.33, h7: 22.92, h8: 25.54, h9: 28.09, h12: 35.81, h13: 38.41, h15: 43.31, breakdown: 51.91, mid: 55.62, drop2: 59.38, h21: 64.54, h22: 67.17, end: 73.35 };
const between = (a: number, b: number) => Math.round((b - a) * 60) / 60;

export const SCENES: Scene[] = [
  { id: 'intro', kind: 'intro', seconds: HIT.drop, wipe: true },
  { id: 'venues', kind: 'venues', seconds: between(HIT.drop, HIT.h3) + 2.41 },

  /* Kept out of the film, ready to come back: put 'desk' in `order`. */
  { id: 'desk', kind: 'laptop3d', seconds: 5.2, take: 'l-desk', from: 0.3, text: 'Trade on SoDEX.',
    cam: { a: { pos: [3.4, 2.0, 4.6], look: [-0.5, 0.95, -0.5], fov: 30 }, b: { pos: [2.6, 1.7, 4.2], look: [-0.5, 1.0, -0.6], fov: 30 } } },

  /* One camera: the map becomes the leverage map under it. */
  { id: 'live', kind: 'macro', seconds: between(HIT.h3 + 2.41, HIT.h6), take: 't-live', take2: 't-map', crossAt: 2.3, crossOver: 0.5, from: 0.3, rect: lqm('t-live'), width: 2100,
    a: { rx: 36, ry: -10, rz: -8, x: 180, y: 40, s: 1 }, b: { rx: 34, ry: -5, rz: -5, x: -60, y: 10, s: 1.08 }, focus: { x: 0.5, y: 0.72, r: 0.6 }, blur: 5,
    lines: [{ at: 0.1, until: 2.5, text: 'See where liquidations sit.' }, { at: 2.6, until: 5, text: 'By leverage.' }] },
  { id: 'map-chart', kind: 'macro', seconds: between(HIT.h6, HIT.h7), take: 't-mapchart', from: 0.4, rect: lqm('t-mapchart'), width: 2300, text: 'On your chart.',
    a: { rx: 26, ry: 14, rz: 5, x: 40, y: 40, s: 1 }, b: { rx: 28, ry: 10, rz: 4, x: -130, y: 10, s: 1.05 }, focus: { x: 0.68, y: 0.55, r: 0.6 }, blur: 5 },
  { id: 'heat', kind: 'macro', seconds: between(HIT.h7, HIT.h8), take: 't-heat100', from: 0.2, rect: lqm('t-heat100'), width: 2500, text: 'Every level, back in time.',
    a: { rx: 44, ry: -6, rz: -13, x: 240, y: 60, s: 1 }, b: { rx: 40, ry: -4, rz: -11, x: -40, y: 20, s: 1.05 }, focus: { x: 0.56, y: 0.52, r: 0.5 }, blur: 6 },
  { id: 'heat-fine', kind: 'macro', seconds: between(HIT.h8, HIT.h9), take: 't-heat10', from: 0.5, rect: lqm('t-heat10'), width: 2900, text: 'Down to tick size.',
    a: { rx: 30, ry: 12, rz: 8, x: -180, y: 70, s: 1 }, b: { rx: 32, ry: 10, rz: 6, x: 60, y: 30, s: 1.05 }, focus: { x: 0.6, y: 0.6, r: 0.5 }, blur: 6 },

  /* Select a move; who moved it; one wallet. */
  { id: 'flow', kind: 'macro', seconds: between(HIT.h9, HIT.h12), take: 't-move', from: 0.4, rate: Math.max(1, ((M['t-move']?.wallet ?? 7) - 0.4) / 6.3), rect: WHOLE, width: 2600, blur: 5,
    a: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 }, b: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    path: [
      { at: 0, rx: 22, ry: -9, rz: -4, x: 120, y: -10, s: 0.8, fx: 0.5, fy: 0.45, fr: 0.62 },
      { at: 2.3, rx: 20, ry: -8, rz: -3, x: 90, y: -20, s: 0.84, fx: 0.5, fy: 0.45, fr: 0.62 },
      { at: 3.4, rx: 14, ry: -10, rz: -3, x: -830, y: -60, s: 1.0, fx: 0.87, fy: 0.55, fr: 0.36 },
      { at: 7.72, rx: 12, ry: -9, rz: -2, x: -860, y: -80, s: 1.04, fx: 0.87, fy: 0.55, fr: 0.36 },
    ],
    lines: [{ at: 0.1, until: 2.9, text: 'See who moved the market.' }] },

  { id: 'copy', kind: 'wall', set: 'copy', seconds: between(HIT.h12, HIT.h13), title: 'Copy a trader, trade for trade.', columns: 4, cellWidth: 460 },
  { id: 'cohorts', kind: 'macro', seconds: between(HIT.h13, HIT.h15), take: 'd-cohorts', from: 0.2, rate: 0.7, rect: WHOLE, width: 2300,
    stack: ['Extremely profitable', 'Profitable', 'Bearish', 'Whales'],
    a: { rx: 16, ry: -9, rz: -3, x: 120, y: 280, s: 1 }, b: { rx: 15, ry: -7, rz: -2, x: 60, y: 262, s: 1.03 }, focus: { x: 0.6, y: 0.27, r: 0.7 }, blur: 3 },

  { id: 'orders', kind: 'kinds', seconds: between(HIT.h15, HIT.breakdown) },
  { id: 'preview', kind: 'macro', seconds: between(HIT.breakdown, HIT.mid), take: 't-preview', from: 3, rate: 4.4, rect: P['t-preview']?.dialog ?? WHOLE, width: 1100, text: 'Preview every order.',
    a: { rx: 14, ry: -14, rz: -2, x: 380, y: 10, s: 1 }, b: { rx: 12, ry: -10, rz: -1, x: 370, y: 0, s: 1.04 }, focus: { x: 0.6, y: 0.5, r: 0.85 }, blur: 5 },
  { id: 'news', kind: 'macro', seconds: between(HIT.mid, HIT.drop2), take: 'd-news', from: 0.3, rect: WHOLE, width: 2300, text: 'The news, live on your desk.', soften: FEED ? [FEED] : [],
    a: { rx: 30, ry: -10, rz: -6, x: 40, y: -240, s: 1 }, b: { rx: 28, ry: -8, rz: -5, x: -90, y: -270, s: 1.04 }, focus: { x: 0.56, y: 0.72, r: 0.3 } },

  { id: 'build', kind: 'wall', set: 'desk', seconds: between(HIT.drop2, HIT.h21), title: 'Build your own desk.', columns: 5, cellWidth: 500 },
  { id: 'bots', kind: 'bots', seconds: between(HIT.h21, HIT.h22) },

  /* Kept out of the film, ready to come back: put 'close' in `order`. */
  { id: 'close', kind: 'laptop3d', seconds: 5.1, take: 'l-close', from: 0, rate: 1, camStart: 2.5, camEnd: 4.9,
    cam: { a: { pos: [0, 1.24, 2.82], look: [0, 1.16, -1.2], fov: 30 }, b: { pos: [0, 0.9, 2.5], look: [0, 0.62, -0.6], fov: 30 } },
    lid: [[0, 112], [2.6, 112], [4.9, 0]] },
  { id: 'logo', kind: 'logo', seconds: between(HIT.h22, HIT.end) },
];

export const FILM = {
  name: 'valuedesk-launch',
  /** A file in ~/vd-video-deps/public/audio (capture/song.mjs cuts and fades it to the film). */
  song: 'beat-film.wav',
  order: ['intro', 'venues', 'live', 'map-chart', 'heat', 'heat-fine', 'flow', 'copy', 'cohorts', 'orders', 'preview', 'news', 'build', 'bots', 'logo'],
};
