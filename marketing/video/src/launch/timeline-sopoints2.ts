/**
 * THE SHORT SOPOINTS FILM (2026-11-27, ~27 s): the new /points page (Stage, live v0.2.269-271) on the demo account of
 * the page's localhost sample mode. Same language as the first SoPoints film, four beats and the outro.
 *
 *   node marketing/video/capture/assemble.mjs --film sp2            changed scenes, then the film
 *   node marketing/video/capture/assemble.mjs --film sp2 stage      one scene as a clip
 *
 * Takes: capture/sopoints2.mts (q-stage, q-live, q-weekly, q-total), then capture/frames.mjs q-... and capture/shots.mjs.
 */
import { P } from './shots';
import type { Scene } from './timeline';

type R = { x: number; y: number; width: number; height: number };
const WHOLE: R = { x: 0, y: 0, width: 1920, height: 1080 };
const at = (take: string, part: string, pad = 0): R => {
  const r = (P as Record<string, Record<string, R>>)[take]?.[part];
  return r ? { x: r.x - pad, y: r.y - pad, width: r.width + pad * 2, height: r.height + pad * 2 } : WHOLE;
};

/* The live card in the stage take's frame, and the stage with the plan's sliders open (owner 2026-11-27: "show the live
   estimation element in detail"). */
const LIVE_RECT: R = { x: 360, y: 16, width: 1290, height: 690 };

export const SP2_SCENES: Scene[] = [
  { id: 'title', kind: 'sp2-title', seconds: 2.6 },

  /* The week's activity, then its estimate (owner 2026-11-28: no planning; "the current week's activity gets
     automatically estimated in points"): close on the activity list, then up to the figure and its range. */
  { id: 'live', kind: 'macro', seconds: 6.0, take: 'q-auto', from: 0.4, rect: LIVE_RECT, width: 1290, blur: 4,
    a: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 }, b: { rx: 0, ry: 0, rz: 0, x: 0, y: 0, s: 1 },
    path: [
      { at: 0, rx: 10, ry: -14, rz: -1, x: -150, y: -120, s: 1.55, fx: 0.72, fy: 0.58, fr: 0.32 },
      { at: 2.6, rx: 9, ry: -12, rz: -1, x: -170, y: -80, s: 1.55, fx: 0.72, fy: 0.55, fr: 0.32 },
      { at: 4.0, rx: 9, ry: -12, rz: -1, x: -170, y: 150, s: 1.5, fx: 0.8, fy: 0.3, fr: 0.34 },
      { at: 6.0, rx: 8, ry: -10, rz: -1, x: -190, y: 160, s: 1.54, fx: 0.8, fy: 0.3, fr: 0.34 },
    ],
    lines: [{ at: 0.1, until: 2.9, text: 'Your trading this week,' }, { at: 3.1, until: 5.8, text: 'estimated in SoPoints, live.' }] },

  /* Weekly with the projection switched on, then Total: one take (the switch in it), the last Weekly frame melting into
     the first Total frame under one camera. Little blur, so the estimate's hatching reads as on the page. */
  { id: 'proj', kind: 'macro', seconds: 7.0, take: 'q-proj', take2: 'q-proj', from: 1.2, hold1: 3.6, from2: 1.85, crossAt: 3.6, crossOver: 0.8, rect: at('q-proj', 'panel', 14), width: 1000,
    a: { rx: 12, ry: -9, rz: -1, x: 330, y: 20, s: 0.95 }, b: { rx: 10, ry: -6, rz: -1, x: 310, y: 0, s: 0.99 }, focus: { x: 0.6, y: 0.5, r: 0.95 }, blur: 2,
    lines: [{ at: 0.1, until: 3.4, text: 'Your season, projected.' }, { at: 3.6, until: 6.8, text: 'Week by week, or in total.' }] },

  { id: 'levers', kind: 'sp2-levers', seconds: 4.6 },

  { id: 'outro', kind: 'sp-outro', seconds: 3.8 },
];

export const SP2_FILM = {
  name: 'valuedesk-sopoints-page-launch',
  song: 'beat-film.wav',
  fadeOut: 2,
  order: SP2_SCENES.map((s) => s.id),
};
