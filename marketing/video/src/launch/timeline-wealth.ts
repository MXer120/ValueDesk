/**
 * THE WEALTH PAGE FILM (2026-11-28, ~26 s): one index's page, the indexes on /wealth ending on Create your own, the builder, then the early-access
 * ask. Localhost 5180 (unshipped Wealth work), a throwaway wallet, the beta list answered "listed" for the builder.
 *
 *   node marketing/video/capture/assemble.mjs --film wl            changed scenes, then the film
 *   node marketing/video/capture/assemble.mjs --film wl board      one scene as a clip
 *
 * Takes: capture/wealth.mts (q-wl-board, q-wl-index, q-wl-build), then capture/frames.mjs q-wl-... and capture/shots.mjs.
 */
import type { Scene } from './timeline';

export const WL_SCENES: Scene[] = [
  { id: 'title', kind: 'wl-title', seconds: 2.6 },

  { id: 'index', kind: 'macro', seconds: 6.6, take: 'q-wl-index', from: 0.4, rect: { x: 390, y: 40, width: 1210, height: 1000 }, width: 1040,
    a: { rx: 10, ry: -9, rz: -1, x: 300, y: 40, s: 0.97 }, b: { rx: 8, ry: -6, rz: -1, x: 280, y: -20, s: 1.03 }, focus: { x: 0.35, y: 0.55, r: 0.95 }, blur: 2,
    lines: [{ at: 0.1, until: 3.9, text: 'Every index, its whole history.' }, { at: 4.1, until: 6.4, text: 'And exactly what it holds.' }] },

  /* The board, ending on a click on Create your own: the builder follows. */
  { id: 'board', kind: 'macro', seconds: 5.3, take: 'q-wl-board', from: 0.3, rect: { x: 390, y: 52, width: 1210, height: 820 }, width: 1100,
    a: { rx: 12, ry: -10, rz: -1, x: 300, y: 30, s: 0.95 }, b: { rx: 9, ry: -6, rz: -1, x: 270, y: 0, s: 1.02 }, focus: { x: 0.55, y: 0.5, r: 0.95 }, blur: 2,
    lines: [{ at: 0.1, until: 2.5, text: 'Ready-made indexes.' }, { at: 2.7, until: 5.2, text: 'Or create your own.' }] },

  { id: 'build', kind: 'macro', seconds: 6.5, take: 'q-wl-build', from: 3.1, rect: { x: 404, y: 60, width: 1180, height: 1000 }, width: 1060,
    a: { rx: 12, ry: -9, rz: -1, x: 310, y: 20, s: 0.95 }, b: { rx: 9, ry: -6, rz: -1, x: 290, y: 0, s: 1.0 }, focus: { x: 0.6, y: 0.45, r: 0.95 }, blur: 2,
    lines: [{ at: 0.1, until: 3.3, text: 'Pick the funds, set the weights.' }, { at: 3.5, until: 6.4, text: 'Its history, drawn as you go.' }] },

  { id: 'outro', kind: 'wl-outro', seconds: 4.4 },
];

export const WL_FILM = {
  name: 'valuedesk-wealth-page-launch',
  song: 'beat-film.wav',
  fadeOut: 2,
  order: WL_SCENES.map((s) => s.id),
};
