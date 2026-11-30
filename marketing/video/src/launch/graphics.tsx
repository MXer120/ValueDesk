/**
 * The brand on the things that stay: X banner, profile picture, link card, feature cards, the brand sheet.
 * Same parts as the film: the mark, the block, ink and paper, heat through ribs. Product pictures are
 * real frames of the takes, whole panels.
 */
import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { FAINT, FONT_DISPLAY, FONT_NUM, FONT_TEXT, HEAT, INK, INK_2, LINE, MUTED, PAPER, SIGNAL, URL, WHITE } from './brand';
import { Lockup, Mark, Rect, Ribbed, HeatLight, heatGradient, fit } from './kit';
import { P } from './shots';

const Dots: React.FC<{ tone?: 'ink' | 'paper'; cell?: number }> = ({ tone = 'ink', cell = 44 }) => (
  <AbsoluteFill style={{ backgroundImage: `radial-gradient(${tone === 'ink' ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.13)'} 1.3px, transparent 1.6px)`, backgroundSize: `${cell}px ${cell}px`, backgroundPosition: `${cell / 2}px ${cell / 2}px` }} />
);
const Floor: React.FC = () => <AbsoluteFill style={{ background: `radial-gradient(90% 80% at 50% 10%, #171717 0%, ${INK} 74%)` }} />;

/** A whole panel from a still frame of a take (stills/<shot>.jpg, written by capture/stills.mjs). */
const Panel: React.FC<{ shot: string; rect: Rect; box: Rect; radius?: number; style?: React.CSSProperties }> = ({ shot, rect, box, radius = 14, style }) => {
  const b = fit(rect, box);
  const k = b.width / rect.width;
  return (
    <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.width, height: b.height, overflow: 'hidden', borderRadius: radius, boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 30px 80px rgba(0,0,0,0.6)', ...style }}>
      <Img src={staticFile(`stills/${shot}.jpg`)} style={{ position: 'absolute', left: -rect.x * k, top: -rect.y * k, width: 1920 * k, height: 1080 * k, maxWidth: 'none' }} />
    </div>
  );
};

/** X header: 1500x500. X covers a band of the lower left with the profile picture, so the left stays quiet. */
export const Banner: React.FC = () => (
  <AbsoluteFill style={{ background: INK }}>
    <AbsoluteFill style={{ WebkitMaskImage: 'linear-gradient(100deg, transparent 18%, #000 62%)', maskImage: 'linear-gradient(100deg, transparent 18%, #000 62%)' }}>
      <Ribbed rib={22} strips={26} width={1500} height={500} phase={1.2} shade={0.2}>
        <HeatLight phase={1.1} spread={1.6} />
      </Ribbed>
    </AbsoluteFill>
    <Dots cell={40} />
    <div style={{ position: 'absolute', left: 92, top: 120 }}>
      <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 82, letterSpacing: '-0.035em', lineHeight: 1.04, color: '#fff' }}>The market,<br />on one desk.</div>
      <div style={{ marginTop: 22, fontFamily: FONT_NUM, fontSize: 26, color: 'rgba(255,255,255,0.72)' }}>{URL}</div>
    </div>
  </AbsoluteFill>
);

/** Profile picture: the app's own tab icon, ink tile, mark. X crops to a circle, so the mark sits in the safe middle. */
export const Avatar: React.FC = () => (
  <AbsoluteFill style={{ background: INK_2, alignItems: 'center', justifyContent: 'center' }}>
    <Mark size={520} />
  </AbsoluteFill>
);

/** Link card: 1200x630. */
export const OgCard: React.FC = () => (
  <AbsoluteFill style={{ background: INK }}>
    <Floor />
    <Dots cell={36} />
    <Panel shot="trade" rect={{ x: 0, y: 0, width: 1920, height: 1080 }} box={{ x: 540, y: 124, width: 620, height: 349 }} />
    <div style={{ position: 'absolute', left: 64, top: 58 }}><Lockup height={44} /></div>
    <div style={{ position: 'absolute', left: 64, top: 180, width: 440, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 60, lineHeight: 1.05, letterSpacing: '-0.03em', color: WHITE }}>The market, on one desk.</div>
    <div style={{ position: 'absolute', left: 64, bottom: 60, fontFamily: FONT_NUM, fontSize: 26, color: MUTED }}>{URL}</div>
  </AbsoluteFill>
);

/**
 * Link cards per page (2026-11-14, SEO): what X, Telegram, Discord and chats show for a valuedesk.so link.
 * 1200x630, the link card's layout with the page's own line and a whole panel of that page.
 * Written to apps/web/public/og/<kind>.png (capture/graphics.mjs og-*, then copied by hand).
 */
const OG_PAGES: Record<string, { title: string; line: string; shot: string; rect: Rect }> = {
  trade: { title: 'Trade SoDEX on one desk.', line: 'Perps and spot, non-custodial.', shot: 'trade', rect: { x: 0, y: 0, width: 1920, height: 1080 } },
  copy: { title: 'Copy a trader, trade for trade.', line: 'Every trade lands in your own SoDEX account.', shot: 'copy', rect: P.copy.grid },
  bots: { title: 'Bots that rest on the book.', line: 'Market-making and grid bots in your own SoDEX account.', shot: '', rect: { x: 0, y: 0, width: 1, height: 1 } },
  markets: { title: 'See where liquidations sit.', line: 'Every level on the chart, live and back in time.', shot: 'heatmap', rect: P.heatmap.lqm },
  orders: { title: 'Work every order your way.', line: 'TWAP, VWAP, Scale, Bracket, Basket and more.', shot: 'algo', rect: P.algo.dialog },
};

export const OgPage: React.FC<{ kind: string }> = ({ kind }) => {
  const c = OG_PAGES[kind]!;
  return (
    <AbsoluteFill style={{ background: INK }}>
      <Floor />
      <Dots cell={36} />
      {c.shot ? (
        <Panel shot={c.shot} rect={c.rect} box={{ x: 560, y: 110, width: 600, height: 410 }} />
      ) : (
        /* Bots: the preset list and the bot card, the panels of the bots post (panels/, whole panels). */
        ([['panels/bots-presets.jpg', 560, 92, 400, 446], ['panels/bots-card.jpg', 976, 112, 184, 406]] as Array<[string, number, number, number, number]>).map(([src, x, y, w, h]) => (
          <Img key={src} src={staticFile(src)} style={{ position: 'absolute', left: x, top: y, width: w, height: h, objectFit: 'cover', objectPosition: 'top left', borderRadius: 12, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 30px 80px rgba(0,0,0,0.6)' }} />
        ))
      )}
      <div style={{ position: 'absolute', left: 64, top: 58 }}><Lockup height={44} /></div>
      <div style={{ position: 'absolute', left: 64, top: 170, width: 450 }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 54, lineHeight: 1.06, letterSpacing: '-0.03em', color: WHITE }}>{c.title}</div>
        <div style={{ marginTop: 22, fontFamily: FONT_TEXT, fontSize: 25, lineHeight: 1.36, color: MUTED }}>{c.line}</div>
      </div>
      <div style={{ position: 'absolute', left: 64, bottom: 60, fontFamily: FONT_NUM, fontSize: 26, color: MUTED }}>{URL}</div>
    </AbsoluteFill>
  );
};

const CARDS: Record<string, { title: string; line: string; shot: string; rect: Rect; wide?: boolean }> = {
  trade: { title: 'Trade on SoDEX.', line: 'Perps and spot, non-custodial.', shot: 'trade', rect: { x: 0, y: 0, width: 1920, height: 1080 }, wide: true },
  heatmap: { title: 'See where liquidations sit.', line: 'Every level on the chart, live and back in time.', shot: 'heatmap', rect: P.heatmap.lqm },
  copy: { title: 'Copy a trader, trade for trade.', line: 'Or trade against one. Every trade lands in your own SoDEX account.', shot: 'copy', rect: P.copy.grid, wide: true },
  orders: { title: '14 ways to work an order.', line: 'TWAP, VWAP, Scale, Bracket, Basket and more, with a live preview.', shot: 'algo', rect: P.algo.dialog },
  news: { title: 'The news, beside the chart.', line: 'Headlines and the calendar, in one panel.', shot: 'news', rect: P.news.nw },
  desk: { title: 'Build your own desk.', line: 'Drag in the widgets you trade with, save the layouts you use.', shot: 'custom', rect: { x: 0, y: 0, width: 1920, height: 1080 }, wide: true },
};

/** A 16:9 post card for one feature. */
export const FeatureCard: React.FC<{ kind: string }> = ({ kind }) => {
  const c = CARDS[kind]!;
  return (
    <AbsoluteFill style={{ background: INK }}>
      <Floor />
      <Dots cell={40} />
      <div style={{ position: 'absolute', left: 56, top: 44 }}><Lockup height={38} /></div>
      {c.wide ? (
        <>
          <div style={{ position: 'absolute', left: 0, right: 0, top: 104, textAlign: 'center', fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 68, letterSpacing: '-0.03em', color: WHITE }}>{c.title}</div>
          <div style={{ position: 'absolute', left: 0, right: 0, top: 192, textAlign: 'center', fontFamily: FONT_TEXT, fontSize: 28, color: MUTED }}>{c.line}</div>
          <Panel shot={c.shot} rect={c.rect} box={{ x: 170, y: 262, width: 1260, height: 590 }} />
        </>
      ) : (
        <>
          <div style={{ position: 'absolute', left: 56, top: 0, bottom: 0, width: 620, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 76, lineHeight: 1.05, letterSpacing: '-0.03em', color: WHITE }}>{c.title}</div>
            <div style={{ marginTop: 24, fontFamily: FONT_TEXT, fontSize: 30, lineHeight: 1.36, color: MUTED }}>{c.line}</div>
          </div>
          <Panel shot={c.shot} rect={c.rect} box={{ x: 720, y: 70, width: 830, height: 760 }} />
        </>
      )}
    </AbsoluteFill>
  );
};

const Swatch: React.FC<{ c: string; name: string; note: string; ink?: boolean }> = ({ c, name, note, ink }) => (
  <div style={{ flex: 1, height: 190, borderRadius: 18, background: c, padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.1)', color: ink ? INK : WHITE }}>
    <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 24 }}>{name}</div>
    <div style={{ fontFamily: FONT_NUM, fontSize: 18, opacity: 0.8 }}>{note}</div>
  </div>
);

/** One page: the brand at a glance. */
export const BrandSheet: React.FC = () => (
  <AbsoluteFill style={{ background: INK, padding: 72, color: WHITE, fontFamily: FONT_TEXT }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <Lockup height={62} />
      <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 46, letterSpacing: '-0.03em' }}>{LINE}</div>
    </div>
    <div style={{ display: 'flex', gap: 24, marginTop: 52 }}>
      <div style={{ width: 280, height: 280, borderRadius: 62, background: INK_2, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.1)' }}><Mark size={190} /></div>
      <div style={{ width: 280, height: 280, borderRadius: 62, background: PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Mark size={190} ink={INK} /></div>
      <div style={{ flex: 1, height: 280, borderRadius: 28, overflow: 'hidden', position: 'relative' }}>
        <Ribbed rib={22} strips={22} width={1170} height={280} phase={0.8} shade={0.2}>
          <HeatLight phase={0.8} spread={1.5} />
        </Ribbed>
        <div style={{ position: 'absolute', left: 30, bottom: 22, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 30, color: '#fff' }}>Heat, through ribbed glass</div>
      </div>
    </div>
    <div style={{ display: 'flex', gap: 18, marginTop: 24 }}>
      <Swatch c={INK} name="Ink" note="#0b0b0b" />
      <Swatch c={PAPER} name="Paper" note="#f7f7f5" ink />
      <Swatch c={SIGNAL} name="Signal" note="#00b481, the point of the V" />
      <div style={{ flex: 2, height: 190, borderRadius: 18, background: heatGradient('90deg'), padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 24 }}>Heat</div>
        <div style={{ fontFamily: FONT_NUM, fontSize: 18, opacity: 0.9 }}>{HEAT.join('  ')}, the heatmap's own ramp</div>
      </div>
    </div>
    <div style={{ display: 'flex', gap: 60, marginTop: 40, alignItems: 'flex-end' }}>
      <div><div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 84, letterSpacing: '-0.03em', lineHeight: 1, whiteSpace: 'nowrap' }}>Space Grotesk</div><div style={{ color: FAINT, fontSize: 22, marginTop: 8 }}>Display, 600, tight</div></div>
      <div><div style={{ fontSize: 46, lineHeight: 1, whiteSpace: 'nowrap' }}>IBM Plex Sans</div><div style={{ color: FAINT, fontSize: 22, marginTop: 8 }}>Text, 400 and 500</div></div>
      <div><div style={{ fontFamily: FONT_NUM, fontSize: 46, lineHeight: 1, whiteSpace: 'nowrap' }}>Asap 75,864.5</div><div style={{ color: FAINT, fontSize: 22, marginTop: 8 }}>Numbers</div></div>
      <div style={{ marginLeft: 'auto', color: MUTED, fontSize: 24, lineHeight: 1.4, width: 440 }}>One shape: the mark's block. One accent. Real screens only, whole panels. No one-sided colour edges.</div>
    </div>
  </AbsoluteFill>
);
