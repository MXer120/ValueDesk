/**
 * Launch-picture GIFs into desk/marketing/graphics (src/launch/gifs.tsx):
 *   node marketing/video/capture/gif.mjs gif-trailing
 * Renders at the composition's fps, every 2nd frame (15 fps), Remotion's own GIF encoder; loops forever.
 */
import { createRequire } from 'node:module';
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, makeBundle } from './bundle.mjs';

const require = createRequire(join(ROOT, 'package.json'));
const { selectComposition, renderMedia } = require('@remotion/renderer');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const DESK = join(ROOT, '..', '..', 'desk', 'marketing', 'graphics');
mkdirSync(DESK, { recursive: true });
const NAMES = { 'gif-trailing': 'valuedesk-gif-trailing-stop-1200x675' };
const serveUrl = await makeBundle();
const browser = { browserExecutable: CHROME, chromiumOptions: { gl: 'angle' } };
for (const id of process.argv.slice(2)) {
  const composition = await selectComposition({ serveUrl, id, ...browser });
  const outputLocation = join(DESK, `${NAMES[id] ?? id}.gif`);
  await renderMedia({ composition, serveUrl, codec: 'gif', everyNthFrame: 2, numberOfGifLoops: null, outputLocation, ...browser, logLevel: 'error' });
  console.log(NAMES[id] ?? id, `${(statSync(outputLocation).size / 1e6).toFixed(2)} MB`);
}
process.exit(0);
