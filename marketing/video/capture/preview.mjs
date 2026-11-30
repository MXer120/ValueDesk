/**
 * Look at a cut without rendering it: chosen frames of a composition as one contact sheet.
 *
 *   node marketing/video/capture/preview.mjs launch-glass out.jpg 0,60,120,... [--w 480] [--cols 5]
 *   node marketing/video/capture/preview.mjs launch-glass out.jpg every:90
 *   node marketing/video/capture/preview.mjs brand-banner out.jpg still
 *
 * Uses one bundle and the installed Chrome. Public files come from ~/vd-video-deps/public.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBundle } from './bundle.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const require = createRequire(join(ROOT, 'package.json'));
const { selectComposition, renderStill } = require('@remotion/renderer');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const [comp, out, list] = process.argv.slice(2);
const W = Number(arg('w', 480));
const COLS = Number(arg('cols', 5));
const serveUrl = await makeBundle();
const browser = { browserExecutable: CHROME, chromiumOptions: { gl: 'angle', enableMultiProcessOnLinux: false } };
const composition = await selectComposition({ serveUrl, id: comp, ...browser });
const frames = list === 'still' ? [0]
  : list.startsWith('every:') ? Array.from({ length: Math.ceil(composition.durationInFrames / Number(list.slice(6))) }, (_, i) => i * Number(list.slice(6)))
    : list.split(',').map(Number);
const dir = join(tmpdir(), `vd-preview-${process.pid}`);
mkdirSync(dir, { recursive: true });
const shots = [];
for (const frame of frames) {
  const p = join(dir, `${frame}.jpg`);
  await renderStill({ composition, serveUrl, frame, output: p, imageFormat: 'jpeg', jpegQuality: 85, scale: list === 'still' ? 1 : Math.min(1, (W * 2) / composition.width), ...browser, logLevel: 'error' });
  shots.push([frame, p]);
}
if (list === 'still') { writeFileSync(resolve(out), readFileSync(shots[0][1])); console.log(out); process.exit(0); }
const appRequire = createRequire(join(ROOT, '..', '..', 'apps', 'web', 'package.json'));
const { chromium } = appRequire('playwright-core');
const b = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await b.newPage({ viewport: { width: COLS * (W + 3), height: 600 } });
const cells = shots.map(([f, p]) => `<div style="position:relative"><img style="width:${W}px;display:block" src="data:image/jpeg;base64,${readFileSync(p).toString('base64')}"><b style="position:absolute;left:2px;top:2px;background:#000;color:#ff0;font:11px monospace;padding:0 3px">${f} / ${(f / composition.fps).toFixed(2)}s</b></div>`).join('');
await page.setContent(`<body style="margin:0;background:#555;display:grid;grid-template-columns:repeat(${COLS},${W}px);gap:3px">${cells}</body>`);
await page.waitForTimeout(500);
await page.screenshot({ path: resolve(out), fullPage: true, type: 'jpeg', quality: 84 });
await b.close();
console.log(out, shots.length);
process.exit(0);
