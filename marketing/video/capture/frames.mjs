/**
 * Unpacks each take (~/vd-video-deps/takes/<shot>.mp4, a constant 60 fps) into one JPEG per frame, for
 * the film to read directly: exact, and with no video decoder in the render. 2400 px wide is more than
 * any shot draws, as no panel is ever enlarged past the page's own 1.25x.
 *
 *   node marketing/video/capture/frames.mjs [shot ...]
 *
 * Writes ~/vd-video-deps/takes/<shot>/f00001.jpg ..., and counts.json. About 300 MB a take, outside the
 * repo and OneDrive.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DEPS = join(homedir(), 'vd-video-deps');
const TAKES = join(DEPS, 'takes');
const FFMPEG = join(DEPS, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe');
const shots = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(TAKES).filter((f) => f.endsWith('.mp4')).map((f) => f.replace('.mp4', ''));
for (const s of shots) {
  const dir = join(TAKES, s);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', join(TAKES, `${s}.mp4`), '-an', '-s', s.startsWith('l-') ? '3072x1920' : (s.startsWith('d-') || s.startsWith('p-') || s.startsWith('q-')) ? '3840x2160' : '2400x1350', '-q:v', '3', join(dir, 'f%05d.jpg')]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  console.log(s, readdirSync(dir).length);
}
const counts = {};
for (const f of readdirSync(TAKES)) if (existsSync(join(TAKES, `${f}.mp4`))) counts[f] = readdirSync(join(TAKES, f)).length;
writeFileSync(join(TAKES, 'counts.json'), JSON.stringify(counts));
console.log(counts);
