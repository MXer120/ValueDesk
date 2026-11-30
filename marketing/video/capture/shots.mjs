/**
 * After a capture: turns the panels' rectangles in footage/*.json into src/launch/shots.ts, reads the
 * live site's figures for the film's micro data, and pulls one real frame per take for the graphics.
 *
 *   node marketing/video/capture/shots.mjs [--tape]
 *
 * Moments in a take (where a dialog is open, say) are set by hand in MOMENTS after looking at it.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEPS = join(homedir(), 'vd-video-deps');
const F = join(DEPS, 'takes');
const FFMPEG = join(DEPS, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe');
const TARGET = join(HERE, '..', 'src', 'launch', 'shots.ts');

/** Seconds into a take. */
const MOMENTS = JSON.parse(readFileSync(join(HERE, 'moments.json'), 'utf8'));

const P = {};
for (const f of readdirSync(F).filter((x) => x.endsWith('.json') && x !== 'tape.json' && x !== 'counts.json')) P[f.replace('.json', '')] = JSON.parse(readFileSync(join(F, f), 'utf8')).panels ?? {};
const round = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
for (const s of Object.values(P)) for (const k of Object.keys(s)) s[k] = round(s[k]);

/* The headline and the whole whale, nothing cut. */
if (P.hero) P.hero.stage = { x: 130, y: 66, width: 1660, height: 830 };
/* The book and the ticket, side by side: the open menu of order kinds lies over them. */
if (P.algo && P.trade) P.algo.side = { x: P.trade.book.x, y: P.trade.book.y, width: P.trade.ticket.x + P.trade.ticket.width - P.trade.book.x, height: P.trade.book.height };

/* Named moments of each take, set by the capture as it acts. */
const M = {};
for (const f of readdirSync(F).filter((x) => x.endsWith('.json') && x !== 'tape.json' && x !== 'counts.json')) { const j = JSON.parse(readFileSync(join(F, f), 'utf8')); if (j.marks) M[f.replace('.json', '')] = j.marks; }

const tapeFile = join(F, 'tape.json');
const TAPE = existsSync(tapeFile) ? JSON.parse(readFileSync(tapeFile, 'utf8')) : [];

writeFileSync(TARGET, `/* Written by capture/shots.mjs from the takes. Whole panels, in the page's own pixels. Do not edit. */
export type R = { x: number; y: number; width: number; height: number };
export const P = ${JSON.stringify({ ...P, algoPreviewAt: MOMENTS.algoPreviewAt, algoMenuAt: MOMENTS.algoMenuAt, customAt: MOMENTS.customAt }, null, 1)} as Record<string, Record<string, R>> & { algoPreviewAt: number; algoMenuAt: number; customAt: number };
/** Read from the live site at capture time. */
export const TAPE: Array<[string, string]> = ${JSON.stringify(TAPE)};
export const M: Record<string, Record<string, number>> = ${JSON.stringify(M)};
/** Whole panels for the walls (capture/panels.mts). */
export const PANELS: Array<{ name: string; set: string; w: number; h: number }> = ${existsSync(join(DEPS, 'public', 'panels', 'index.json')) ? readFileSync(join(DEPS, 'public', 'panels', 'index.json'), 'utf8') : '[]'};
/** Frames in each take. */
export const COUNTS: Record<string, number> = ${JSON.stringify(existsSync(join(F, 'counts.json')) ? JSON.parse(readFileSync(join(F, 'counts.json'), 'utf8')) : {})};
`);

const stills = join(DEPS, 'public', 'stills');
mkdirSync(stills, { recursive: true });
for (const [shot, at] of Object.entries(MOMENTS.stills)) {
  const src = join(F, `${shot}.mp4`);
  if (!existsSync(src)) continue;
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(at), '-i', src, '-frames:v', '1', '-q:v', '2', join(stills, `${shot}.jpg`)]);
  if (r.status !== 0) console.log('still failed', shot, String(r.stderr));
}
console.log('shots.ts', Object.keys(P).join(' '), 'tape', TAPE.length);
