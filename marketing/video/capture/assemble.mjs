/**
 * Builds the film from src/launch/timeline.ts, one segment per scene. A segment is only rendered when
 * its scene changed: its line in the timeline, the take it reads, or the code that draws it. The film
 * is then stitched without re-encoding, so changing one scene costs one scene.
 *
 *   node marketing/video/capture/assemble.mjs              changed scenes, then the whole film
 *   node marketing/video/capture/assemble.mjs heat flow    only these scenes, each as its own clip in desk/
 *   node marketing/video/capture/assemble.mjs --list       each scene and whether it is up to date
 *   node marketing/video/capture/assemble.mjs --force heat render it even if unchanged
 *
 * Music: film.song in the timeline (a file in ~/vd-video-deps/public/audio), none: silent.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEPS, ROOT, makeBundle } from './bundle.mjs';

const require = createRequire(join(ROOT, 'package.json'));
const { selectComposition, renderMedia } = require('@remotion/renderer');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FFMPEG = join(DEPS, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe');
const SEG = join(DEPS, 'segments');
const DESK = join(ROOT, '..', '..', 'desk', 'marketing', 'videos');
mkdirSync(SEG, { recursive: true });
mkdirSync(DESK, { recursive: true });

const argv = process.argv.slice(2);
/* --film sp: the SoPoints film (timeline-sopoints.ts); its scenes are sp-scene-*. */
const fi = argv.indexOf('--film');
const PRE = fi >= 0 ? `${argv[fi + 1]}-` : '';
const args = fi >= 0 ? argv.filter((_, i) => i !== fi && i !== fi + 1) : argv;
const force = args.includes('--force');
const list = args.includes('--list');
const only = args.filter((a) => !a.startsWith('--'));

const serveUrl = await makeBundle();
const browser = { browserExecutable: CHROME, chromiumOptions: { gl: 'angle' } };
// The timeline as the bundle sees it: every scene is a composition, its props the timeline's line.
const all = await require('@remotion/renderer').getCompositions(serveUrl, browser);
const scenes = all.filter((c) => c.id.startsWith(`${PRE}scene-`)).map((c) => ({ ...c, id: c.id.slice(PRE.length), full: c.id }));
const film = all.find((c) => c.id === `${PRE}film-order`)?.props ?? {};
const order = film.order ?? scenes.map((c) => c.id.slice(6));

const code = createHash('sha1');
for (const f of ['wealthFilm.tsx', 'sopointsFilm.tsx', 'kit.tsx', 'scenes.tsx', 'Feature.tsx', 'Stage.tsx', 'SceneView.tsx', 'Present.tsx', 'Laptop3D.tsx', 'brand.ts']) code.update(readFileSync(join(ROOT, 'src', 'launch', f)));
const codeHash = code.digest('hex');
const keyOf = (c) => {
  const h = createHash('sha1').update(codeHash).update(JSON.stringify(c.props)).update(String(c.durationInFrames));
  const take = c.props?.take;
  if (take && existsSync(join(DEPS, 'takes', `${take}.mp4`))) h.update(String(statSync(join(DEPS, 'takes', `${take}.mp4`)).mtimeMs));
  return h.digest('hex').slice(0, 12);
};
const segOf = (c) => join(SEG, `${PRE}${c.id.slice(6)}-${keyOf(c)}.mp4`);

if (list) {
  for (const id of order) { const c = scenes.find((x) => x.id === `scene-${id}`); if (c) console.log(existsSync(segOf(c)) ? 'ok     ' : 'render ', id, `${(c.durationInFrames / 60).toFixed(1)} s`); }
  process.exit(0);
}

const want = only.length ? only : order;
for (const id of want) {
  const c = scenes.find((x) => x.id === `scene-${id}`);
  if (!c) throw new Error(`no scene "${id}": ${order.join(', ')}`);
  const out = segOf(c);
  if (existsSync(out) && !force) { console.log('kept', id); continue; }
  const t0 = Date.now();
  const composition = await selectComposition({ serveUrl, id: c.full, ...browser });
  await renderMedia({ composition, serveUrl, codec: 'h264', crf: 12, pixelFormat: 'yuv420p', colorSpace: 'bt709', x264Preset: 'medium', outputLocation: out, muted: true, imageFormat: 'jpeg', jpegQuality: 96, timeoutInMilliseconds: 180000, concurrency: 8, ...browser, logLevel: 'error' });
  console.log('rendered', id, `${(c.durationInFrames / 60).toFixed(1)} s in ${Math.round((Date.now() - t0) / 1000)} s`);
}

if (only.length) {
  for (const id of only) {
    const c = scenes.find((x) => x.id === `scene-${id}`);
    const dst = join(DESK, 'clips');
    mkdirSync(dst, { recursive: true });
    copyFileSync(segOf(c), join(dst, `valuedesk-${PRE}scene-${id}.mp4`));
  }
  console.log('clips ->', join(DESK, 'clips'));
  process.exit(0);
}

const listFile = join(SEG, `${PRE}film.txt`);
writeFileSync(listFile, order.map((id) => `file '${segOf(scenes.find((x) => x.id === `scene-${id}`)).replace(/\\/g, '/')}'`).join('\n') + '\n');
const silent = join(SEG, `${PRE}film.silent.mp4`);
const filmSec = order.reduce((a, id) => a + scenes.find((x) => x.id === `scene-${id}`).durationInFrames / 60, 0);

let r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', silent]);
if (r.status !== 0) throw new Error(String(r.stderr));
let song = film.song ? join(DEPS, 'public', 'audio', film.song) : null;
/* fadeOut: the song is cut at the film's end and faded here, in the samples (Remotion's ffmpeg has no afade). */
if (song && film.fadeOut && existsSync(song)) {
  const a = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', song, '-t', filmSec.toFixed(3), '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-f', 'wav', '-'], { maxBuffer: 2 ** 31 - 1 });
  if (a.status !== 0) throw new Error(String(a.stderr));
  const at = a.stdout.indexOf('data');
  const pcm = Buffer.from(a.stdout.subarray(at + 8));
  const frames = Math.floor(pcm.length / 4);
  const from = frames - Math.round(film.fadeOut * 48000);
  for (let i = Math.max(0, from); i < frames; i++) { const g = (1 - (i - from) / (frames - from)) ** 2; for (const c of [0, 2]) pcm.writeInt16LE(Math.round(pcm.readInt16LE(i * 4 + c) * g), i * 4 + c); }
  const head = Buffer.from(a.stdout.subarray(0, at + 8));
  head.writeUInt32LE(36 + pcm.length, 4);
  head.writeUInt32LE(pcm.length, at + 4);
  song = join(SEG, `${PRE}song.wav`);
  writeFileSync(song, Buffer.concat([head, pcm]));
}
const final = join(DESK, `${film.name ?? 'valuedesk-launch'}.mp4`);
r = spawnSync(FFMPEG, song && existsSync(song)
  ? ['-hide_banner', '-loglevel', 'error', '-y', '-i', silent, '-i', song, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-shortest', final]
  : ['-hide_banner', '-loglevel', 'error', '-y', '-i', silent, '-c', 'copy', '-movflags', '+faststart', final]);
if (r.status !== 0) throw new Error(String(r.stderr));
console.log('film ->', final, `${(statSync(final).size / 1e6).toFixed(1)} MB`, readdirSync(SEG).length, 'files in segments');
process.exit(0);
