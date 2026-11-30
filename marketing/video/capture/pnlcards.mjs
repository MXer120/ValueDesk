/**
 * Every PnL share card: kind x gain/loss x $/% lead x size, into desk/marketing/graphics/share-cards/, then one
 * overview sheet per kind (all its versions side by side).
 *
 *   node capture/pnlcards.mjs            all
 *   node capture/pnlcards.mjs trade      one kind (trade, portfolio, copy, bot, volume)
 *   ONLY=trade-up-usd-wide node capture/pnlcards.mjs
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, makeBundle } from './bundle.mjs';

const require = createRequire(join(ROOT, 'package.json'));
const { selectComposition, renderStill } = require('@remotion/renderer');
const { chromium } = require('playwright-core');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = join(ROOT, '..', '..', 'desk', 'marketing', 'graphics', 'share-cards');
mkdirSync(OUT, { recursive: true });

const KINDS = process.argv[2] ? [process.argv[2]] : ['trade', 'portfolio', 'copy', 'botvol', 'bot'];
const DIRS = ['up', 'down'];
const LEADS = ['usd', 'pct'];
const RATIOS = { wide: 'pnl-wide', square: 'pnl-square', portrait: 'pnl-portrait', story: 'pnl-story' };
const DIRNAME = { up: 'gain', down: 'loss' };
const name = (k, d, l, r) => `valuedesk-${k}-${k === 'botvol' ? (d === 'up' ? 'volume-bot' : 'grid-bot') : DIRNAME[d]}-${l}-${r}`;

const serveUrl = await makeBundle();
const browser = { browserExecutable: CHROME, chromiumOptions: { gl: 'angle' } };
const comps = {};
void comps;

for (const k of KINDS) for (const d of DIRS) for (const l of LEADS) for (const r of Object.keys(RATIOS)) {
  const n = name(k, d, l, r);
  if (process.env.ONLY && process.env.ONLY !== `${k}-${d}-${l}-${r}`) continue;
  const inputProps = { kind: k, dir: d, lead: l };
  const composition = await selectComposition({ serveUrl, id: RATIOS[r], inputProps, ...browser });
  await renderStill({ composition, serveUrl, output: join(OUT, `${n}.png`), imageFormat: 'png', inputProps, ...browser, logLevel: 'error' });
  console.log(n);
}

// one overview per kind: rows = gain/loss x $/%, columns = sizes, each scaled to the same height
if (!process.env.ONLY) {
  const b = await chromium.launch({ executablePath: CHROME });
  for (const k of KINDS) {
    const rows = DIRS.flatMap((d) => LEADS.map((l) => ({ d, l })));
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      body { margin: 0; padding: 48px; background: #050505; font: 500 20px 'IBM Plex Sans', system-ui, sans-serif; color: #a8a8a8; }
      h1 { margin: 0 0 28px; color: #f4f4f4; font: 600 34px 'Space Grotesk', system-ui; letter-spacing: -0.02em; }
      .row { display: flex; align-items: flex-end; gap: 24px; margin-bottom: 34px; }
      .tag { width: 130px; flex: none; align-self: center; }
      figure { margin: 0; } figcaption { margin-top: 8px; font-size: 16px; }
      img { display: block; height: 420px; border-radius: 10px; box-shadow: 0 0 0 1px rgba(255,255,255,0.08); }
    </style></head><body><h1>${k === 'botvol' ? 'Bot · volume and cost (default)' : k === 'bot' ? 'Bot · PnL' : k[0].toUpperCase() + k.slice(1)} share cards</h1>
    ${rows.map(({ d, l }) => `<div class="row"><div class="tag">${k === 'botvol' ? (d === 'up' ? 'Volume bot' : 'Grid bot') : DIRNAME[d] === 'gain' ? 'Gain' : 'Loss'}<br>${k === 'botvol' ? (l === 'usd' ? 'Volume lead' : 'bp lead') : l === 'usd' ? '$ lead' : '% lead'}</div>
      ${Object.keys(RATIOS).map((r) => `<figure><img src="${name(k, d, l, r)}.png"><figcaption>${r}</figcaption></figure>`).join('')}</div>`).join('')}
    </body></html>`;
    const file = join(OUT, `_overview-${k}.html`);
    writeFileSync(file, html);
    const p = await b.newPage({ viewport: { width: 2300, height: 800 }, deviceScaleFactor: 1 });
    await p.goto('file:///' + file.replace(/\\/g, '/'));
    await p.waitForTimeout(800);
    await p.screenshot({ path: join(OUT, `valuedesk-${k}-overview.png`), fullPage: true });
    console.log('overview', k);
    await p.close();
  }
  await b.close();
}
process.exit(0);
