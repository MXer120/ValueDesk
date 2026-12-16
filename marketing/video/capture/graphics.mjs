/**
 * The brand's stills, into desk/marketing/graphics:
 *   X header 1500x500, profile picture 800x800, link card 1200x630, six feature cards 1600x900, the brand sheet.
 *
 *   node marketing/video/capture/graphics.mjs [id ...]
 */
import { createRequire } from 'node:module';
import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, makeBundle } from './bundle.mjs';

const require = createRequire(join(ROOT, 'package.json'));
const { selectComposition, renderStill } = require('@remotion/renderer');
const CHROME = process.env.VS_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const DESK = join(ROOT, '..', '..', 'desk', 'marketing', 'graphics');
mkdirSync(DESK, { recursive: true });
const ALL = {
  'banner-1-candles': 'valuedesk-set-1-candles-x-banner',
  'logo-candles': 'valuedesk-set-1-candles-logo',
  'mark-candles': 'valuedesk-set-1-candles-mark-transparent',
  'lockup-candles': 'valuedesk-set-1-candles-lockup-transparent',
  'banner-2-rebound': 'valuedesk-set-2-rebound-x-banner',
  'logo-rebound': 'valuedesk-set-2-rebound-logo',
  'mark-rebound': 'valuedesk-set-2-rebound-mark-transparent',
  'lockup-rebound': 'valuedesk-set-2-rebound-lockup-transparent',
  'banner-3-levels': 'valuedesk-set-3-levels-x-banner',
  'logo-levels': 'valuedesk-set-3-levels-logo',
  'mark-levels': 'valuedesk-set-3-levels-mark-transparent',
  'lockup-levels': 'valuedesk-set-3-levels-lockup-transparent',
  'x-avatar': 'valuedesk-x-profile-800',
  'box-totals': 'valuedesk-blindbox-1-totals-1600x900',
  'box-tiers': 'valuedesk-blindbox-2-rarity-1600x900',
  'box-qqq': 'valuedesk-blindbox-3-qqq-1600x900',
  'box-merge': 'valuedesk-blindbox-4-merge-1600x900',
  'box-board': 'valuedesk-blindbox-top10-wallets-1600x900',
  'box-wallet': 'valuedesk-blindbox-wallet-0xff39-1600x900',
  'x-banner': 'valuedesk-x-header-figures-1500x500',
  'x-banner-desk': 'valuedesk-x-header-1500x500',
  'x-banner-read': 'valuedesk-x-header-2-flow-bots-cohorts-1500x500',
  'x-bots-cost': 'valuedesk-post-bots-cost-14h-1600x900',
  'x-bots-btc-24h': 'valuedesk-post-bots-btc-cost-24h-1600x900',
  'x-referrals': 'valuedesk-post-referrals-launch-1600x900',
  'x-telegram-alerts': 'valuedesk-post-telegram-alerts-1600x900',
  'x-sopoints-launch': 'valuedesk-post-sopoints-launch-1600x900',
  'x-bots-public': 'valuedesk-post-bots-public-1600x900',
  'x-phone-rework': 'valuedesk-post-phone-rework-1600x900',
  'x-phone-speed': 'valuedesk-post-phone-speed-1600x900',
  'x-bots-spot': 'valuedesk-post-bots-spot-1600x900',
  'x-base-deposit': 'valuedesk-post-base-deposit-1600x900',
  'x-weekend-spot': 'valuedesk-post-weekend-spot-sopoints-1600x900',
  'x-three-updates': 'valuedesk-post-three-updates-a-cards-1600x900',
  'x-three-updates-stage': 'valuedesk-post-three-updates-b-stage-1600x900',
  'x-three-updates-list': 'valuedesk-post-three-updates-c-list-1600x900',
  'x-sopoints': 'valuedesk-post-sopoints-week10-epic-1600x900',
  'x-sopoints-w11': 'valuedesk-post-sopoints-week11-epic-1600x900',
  'x-sopoints-w12': 'valuedesk-post-sopoints-week12-epic-1600x900',
  'x-sp-fit-curve': 'valuedesk-post-sopoints-curve-1600x900',
  'x-sp-fit-forms': 'valuedesk-post-sopoints-forms-1600x900',
  'x-sp-fit-spot': 'valuedesk-post-sopoints-spot-1600x900',
  'x-sp-fit-spot-s1': 'valuedesk-post-sopoints-spot-season1-1600x900',
  'x-sp-fit-spot-both': 'valuedesk-post-sopoints-spot-both-1600x900',
  'x-sp-fit-wash': 'valuedesk-post-sopoints-wash-1600x900',
  'x-sp-fit-cost': 'valuedesk-post-sopoints-cost-1600x900',
  'x-fee-tiers': 'valuedesk-post-fee-tiers-1600x900',
  'x-bots-intro': 'valuedesk-post-bots-intro-1600x900',
  'x-vip-post': 'valuedesk-post-early-access-vip-1600x900',
  'x-vip-post-gold': 'valuedesk-post-early-access-vip-gold-1600x900',
  'x-vip-post-fees': 'valuedesk-post-early-access-vip-fees-1600x900',
  'x-vip-post-gold-fees': 'valuedesk-post-early-access-vip-gold-fees-1600x900',
  'x-vip-post-gold-pop': 'valuedesk-post-early-access-vip-gold-benefits-1600x900',
  'share-trade': 'valuedesk-share-trade-1200x675',
  'share-trade-loss': 'valuedesk-share-trade-loss-1200x675',
  'share-portfolio': 'valuedesk-share-portfolio-1200x675',
  'share-copy': 'valuedesk-share-copy-1200x675',
  'share-bot': 'valuedesk-share-bot-1200x675',
  'share-trade-hidden': 'valuedesk-share-trade-hidden-1200x675',
  'share-portfolio-hidden': 'valuedesk-share-portfolio-hidden-1200x675',
  'share-trade-sq': 'valuedesk-share-trade-1080',
  'share-portfolio-sq': 'valuedesk-share-portfolio-1080',
  'share-copy-sq': 'valuedesk-share-copy-1080',
  'share-bot-sq': 'valuedesk-share-bot-1080',
  'brand-og': 'valuedesk-link-card-1200x630',
  'og-trade': 'og/trade',
  'og-copy': 'og/copy',
  'og-bots': 'og/bots',
  'og-markets': 'og/markets',
  'og-orders': 'og/orders',
  'brand-sheet': 'valuedesk-brand-sheet',
  'card-trade': 'valuedesk-card-trade',
  'card-heatmap': 'valuedesk-card-heatmap',
  'card-copy': 'valuedesk-card-copy',
  'card-orders': 'valuedesk-card-orders',
  'card-news': 'valuedesk-card-news',
  'card-desk': 'valuedesk-card-desk',
};
const serveUrl = await makeBundle();
const browser = { browserExecutable: CHROME, chromiumOptions: { gl: 'angle' } };
for (const id of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ALL)) {
  const composition = await selectComposition({ serveUrl, id, ...browser });
  const output = join(DESK, `${ALL[id]}.png`);
  await renderStill({ composition, serveUrl, output, imageFormat: 'png', ...browser, logLevel: 'error', ...(/^(mark|lockup)-/.test(id) ? { overwrite: true } : {}) });
  console.log(ALL[id], `${(statSync(output).size / 1e6).toFixed(2)} MB`);
}
process.exit(0);
