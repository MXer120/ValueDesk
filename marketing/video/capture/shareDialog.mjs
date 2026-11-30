/**
 * Design mock of the in-app Share dialog, built from the app's real stylesheet and dialog pieces (styles.css,
 * components/dialog.css: .modal.fx, .dlg-label / .dlg-card / .dlg-row, .dlg-seg, .dlg-switch, .dlg-foot, .dlg-btn),
 * over a frame of the desk, with a rendered share card as the preview. Desktop 1440x900 and phone 390x844.
 *
 *   node capture/shareDialog.mjs
 *
 * Writes desk/marketing/graphics/valuedesk-share-dialog-{desktop,phone}.png. A design picture only: no app code.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = 'C:/Users/lutzs/OneDrive - Fam. Steinfartz/Lutz Schriftgut/.work/valuescan';
const OUT = join(ROOT, 'desk', 'marketing', 'graphics');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const f = (p) => 'file:///' + p.replace(/\\/g, '/').replace(/ /g, '%20');
const css = [
  `${ROOT}/node_modules/@fontsource/space-grotesk/600.css`,
  `${ROOT}/node_modules/@fontsource/asap/400.css`,
  `${ROOT}/node_modules/@fontsource/asap/500.css`,
  `${ROOT}/apps/web/node_modules/@fontsource/ibm-plex-sans/400.css`,
  `${ROOT}/apps/web/node_modules/@fontsource/ibm-plex-sans/500.css`,
  `${ROOT}/apps/web/src/styles.css`,
  `${ROOT}/apps/web/src/components/dialog.css`,
];
const DESK = join(homedir(), 'vd-video-deps', 'takes', 't-heat100', 'f00001.jpg');

const ICON = {
  down: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M17.8 3h3.1l-6.8 7.8L22 21h-6.3l-4.9-6.4L5.2 21H2.1l7.3-8.3L1.8 3h6.4l4.4 5.9L17.8 3Zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5Z"/></svg>',
  share: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
};

const sw = (on, label) => `<button type="button" role="switch" aria-checked="${on}" aria-label="${label}" class="dlg-switch${on ? ' is-on' : ''}"><span class="dlg-track"><i></i></span><span>${on ? 'Shown' : 'Hidden'}</span></button>`;
const seg = (opts, on) => `<span class="dlg-seg" role="group">${opts.map((o) => `<button type="button" class="${o === on ? 'is-on' : ''}">${o}</button>`).join('')}</span>`;
const row = (title, line, ctl, off = false) => `<div class="dlg-row${off ? ' is-off' : ''}"><div class="dlg-rowtext"><b>${title}</b>${line ? `<small>${line}</small>` : ''}</div><div class="dlg-ctl">${ctl}</div></div>`;

function page({ title, card, format, amounts, prices, wallet, phone, second = 'Entry and exit prices', third = 'Wallet address', thirdLine = 'Hidden unless you show it' }) {
  return `<!doctype html><html><head><meta charset="utf-8">
${css.map((c) => `<link rel="stylesheet" href="${f(c)}">`).join('\n')}
<style>
  html, body { margin: 0; height: 100%; background: var(--bg); overflow: hidden; }
  .desk { position: fixed; inset: 0; background: url('${f(DESK)}') ${phone ? '62% top' : 'center top'} / cover; }
  .modal-scrim { animation: none; }
  .modal { animation: none; }
  .share-preview { display: block; width: 100%; border-radius: 12px; box-shadow: 0 0 0 1px rgb(var(--ink) / 0.08), 0 18px 50px rgba(0,0,0,0.55); }
  .share-preview.is-square { width: ${phone ? '78%' : '58%'}; margin: 0 auto; }
  .share-stage { padding: 6px 0 2px; }
  .share-made { color: var(--dim); font-size: 12px; display: inline-flex; align-items: center; gap: 6px; }
  .share-made i { width: 6px; height: 6px; border-radius: 50%; background: var(--pos); display: inline-block; }
  .modal-body { max-height: none; }
  ${phone ? '.modal-scrim { padding: 10px; align-items: flex-end; } .modal { max-height: calc(100vh - 20px); }' : ''}
</style></head><body>
<div class="desk"></div>
<div class="modal-scrim">
  <div class="modal modal-md fx" role="dialog" aria-label="${title}">
    <div class="modal-head"><h2>${title}</h2><button class="modal-close" aria-label="Close">×</button></div>
    <div class="modal-body"><div class="dlg">
      <div class="share-stage"><img class="share-preview${format === 'Square' ? ' is-square' : ''}" src="${f(card)}" alt=""></div>
      <div class="dlg-label"><span>Picture</span>${seg(['Wide', 'Square'], format)}</div>
      <div class="dlg-card">
        ${row('Dollar amounts', 'Hidden shows returns in % only', sw(amounts, 'Dollar amounts'))}
        ${row(second, '', sw(prices, second))}
        ${row(third, thirdLine, sw(wallet, third), !wallet)}
      </div>
    </div></div>
    <div class="modal-foot"><div class="dlg-foot">
      <span class="share-made"><i></i>Made on this device, nothing is uploaded</span>
      <div class="dlg-actions">
        ${phone ? `<button class="dlg-btn">${ICON.down}Save</button><button class="dlg-btn is-go">${ICON.share}Share</button>` : `<button class="dlg-btn">${ICON.down}Download</button><button class="dlg-btn">${ICON.copy}Copy image</button><button class="dlg-btn is-go">${ICON.x}Post on X</button>`}
      </div>
    </div></div>
  </div>
</div></body></html>`;
}

const shots = [
  { name: 'desktop', vp: { width: 1440, height: 900 }, opt: { title: 'Share trade', card: join(OUT, 'valuedesk-share-trade-1200x675.png'), format: 'Wide', amounts: true, prices: true, wallet: false } },
  { name: 'desktop-hidden', vp: { width: 1440, height: 900 }, opt: { title: 'Share portfolio', card: join(OUT, 'valuedesk-share-portfolio-hidden-1200x675.png'), format: 'Wide', amounts: false, prices: true, wallet: false, second: 'Win rate and trades' } },
  { name: 'phone', vp: { width: 390, height: 844 }, opt: { title: 'Share copy', card: join(OUT, 'valuedesk-share-copy-1080.png'), format: 'Square', amounts: true, prices: true, wallet: false, phone: true, second: 'Trader address', third: 'My wallet address' } },
];

const tmp = join(homedir(), 'vd-video-deps', 'share-dialog');
mkdirSync(tmp, { recursive: true });
const b = await chromium.launch({ executablePath: CHROME });
for (const s of shots) {
  const file = join(tmp, `${s.name}.html`);
  writeFileSync(file, page(s.opt));
  const p = await b.newPage({ viewport: s.vp, deviceScaleFactor: 2, colorScheme: 'dark' });
  await p.goto(f(file));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(400);
  await p.screenshot({ path: join(OUT, `valuedesk-share-dialog-${s.name}.png`) });
  console.log('dialog', s.name);
  await p.close();
}
await b.close();
