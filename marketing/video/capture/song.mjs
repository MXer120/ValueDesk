/**
 * The owner's beat, cut to the film's length with a fade at the end, as the film's song.
 *
 *   node marketing/video/capture/song.mjs "<file>" <seconds> [fadeSeconds]
 *
 * Writes ~/vd-video-deps/public/audio/beat-film.wav. The film's cuts are set on this file's hits (timeline.ts).
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DEPS = join(homedir(), 'vd-video-deps');
const FF = join(DEPS, 'node_modules', '@remotion', 'compositor-win32-x64-msvc', 'ffmpeg.exe');
const [file, secs, fade = '3'] = process.argv.slice(2);
const a = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-i', file, '-t', secs, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-f', 'wav', '-'], { maxBuffer: 2 ** 31 - 1 });
if (a.status !== 0) throw new Error(String(a.stderr));
const at = a.stdout.indexOf('data');
const head = a.stdout.subarray(0, at + 8);
const pcm = Buffer.from(a.stdout.subarray(at + 8));
const frames = Math.floor(pcm.length / 4);
const from = frames - Math.round(Number(fade) * 48000);
// the beat peaks over 0 dBTP; 2 dB down so a re-encode (X) does not clip it
const GAIN = 10 ** (-2 / 20);
for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(Math.round(pcm.readInt16LE(i) * GAIN), i);
for (let i = Math.max(0, from); i < frames; i++) {
  const g = 1 - (i - from) / (frames - from);
  for (const c of [0, 2]) pcm.writeInt16LE(Math.round(pcm.readInt16LE(i * 4 + c) * g * g), i * 4 + c);
}
const h = Buffer.from(head);
h.writeUInt32LE(36 + pcm.length, 4);
h.writeUInt32LE(pcm.length, at + 4);
writeFileSync(join(DEPS, 'public', 'audio', 'beat-film.wav'), Buffer.concat([h, pcm]));
console.log('beat-film.wav', secs, 's, fade', fade);
