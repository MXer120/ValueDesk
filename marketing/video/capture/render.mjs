/**
 * Renders the launch cuts: picture first, then the music muxed on with ffmpeg, then straight to desk/.
 *
 *   node marketing/video/capture/render.mjs signal glass flip
 *
 * X's limits (read 2026-11-05): H.264 High, YUV 4:2:0, at most 60 fps, AAC LC.
 */
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DEPS, ROOT, makeBundle } from './bundle.mjs';

const require = createRequire(join(ROOT, 'package.json'));
const { selectComposition, renderMedia } = require('@remotion/renderer');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FFMPEG = join(DEPS, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe');
const OUT = join(DEPS, 'out');
const DESK = join(ROOT, '..', '..', 'desk', 'marketing', 'videos');
mkdirSync(OUT, { recursive: true });
mkdirSync(DESK, { recursive: true });
const NAMES = { signal: 'valuedesk-launch-1-signal', glass: 'valuedesk-launch-2-glass', flip: 'valuedesk-launch-3-flip' };

const serveUrl = await makeBundle();
const browser = { browserExecutable: CHROME, chromiumOptions: { gl: 'angle' } };
for (const cut of process.argv.slice(2)) {
  const t0 = Date.now();
  const composition = await selectComposition({ serveUrl, id: `launch-${cut}`, ...browser });
  const silent = join(OUT, `${cut}.silent.mp4`);
  let last = -1;
  await renderMedia({
    composition, serveUrl, codec: 'h264', crf: 12, pixelFormat: 'yuv420p', colorSpace: 'bt709', x264Preset: 'medium', outputLocation: silent, muted: true,
    imageFormat: 'jpeg', jpegQuality: 96, timeoutInMilliseconds: 120000, concurrency: 8, ...browser, logLevel: 'error',
    onProgress: ({ progress }) => { const p = Math.floor(progress * 10); if (p !== last) { last = p; console.log(cut, `${p * 10}%`, `${Math.round((Date.now() - t0) / 1000)} s`); } },
  });
  const final = join(OUT, `${NAMES[cut]}.mp4`);
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', silent, '-i', join(DEPS, 'public', 'audio', `${cut}.m4a`), '-map', '0:v', '-map', '1:a',
    // the picture is already High profile, limited range, BT.709: copied, not encoded again
    '-c:v', 'copy', '-c:a', 'copy', '-movflags', '+faststart', '-shortest', final]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  copyFileSync(final, join(DESK, `${NAMES[cut]}.mp4`));
  console.log(cut, 'done', `${(statSync(final).size / 1e6).toFixed(1)} MB`, `${Math.round((Date.now() - t0) / 1000)} s`);
}
process.exit(0);
