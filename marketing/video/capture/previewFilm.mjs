/**
 * The whole film at a glance, without rendering it: frames from every scene on one sheet, from one bundle.
 *
 *   node marketing/video/capture/previewFilm.mjs out.jpg [scene ...] [--at 0.2,0.75] [--w 460] [--cols 4]
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ROOT, makeBundle } from './bundle.mjs';

const require = createRequire(join(ROOT, 'package.json'));
const { getCompositions, renderStill } = require('@remotion/renderer');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const at = opt('at', '0.25,0.75').split(',').map(Number);
const W = Number(opt('w', 460));
const COLS = Number(opt('cols', 4));
const [out, ...only] = args;
const serveUrl = await makeBundle();
const browser = { browserExecutable: CHROME, chromiumOptions: { gl: 'angle' } };
const all = await getCompositions(serveUrl, browser);
const order = all.find((c) => c.id === 'film-order').props.order;
const dir = join(tmpdir(), `vd-film-${process.pid}`);
mkdirSync(dir, { recursive: true });
const shots = [];
for (const id of only.length ? only : order) {
  const composition = all.find((c) => c.id === `scene-${id}`);
  for (const a of at) {
    const frame = Math.min(composition.durationInFrames - 1, Math.round(composition.durationInFrames * a));
    const p = join(dir, `${id}-${frame}.jpg`);
    await renderStill({ composition, serveUrl, frame, output: p, imageFormat: 'jpeg', jpegQuality: 85, scale: Math.min(1, (W * 1.6) / 1920), ...browser, logLevel: 'error' });
    shots.push([`${id} ${(frame / 60).toFixed(1)}s`, p]);
  }
}
const { chromium } = createRequire(join(ROOT, '..', '..', 'apps', 'web', 'package.json'))('playwright-core');
const b = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await b.newPage({ viewport: { width: COLS * (W + 3), height: 600 } });
await page.setContent(`<body style="margin:0;background:#555;display:grid;grid-template-columns:repeat(${COLS},${W}px);gap:3px">${shots.map(([l, p]) => `<div style="position:relative"><img style="width:${W}px;display:block" src="data:image/jpeg;base64,${readFileSync(p).toString('base64')}"><b style="position:absolute;left:2px;top:2px;background:#000;color:#ff0;font:11px monospace;padding:0 3px">${l}</b></div>`).join('')}</body>`);
await page.waitForTimeout(500);
await page.screenshot({ path: resolve(out), fullPage: true, type: 'jpeg', quality: 84 });
await b.close();
console.log(out, shots.length);
process.exit(0);
