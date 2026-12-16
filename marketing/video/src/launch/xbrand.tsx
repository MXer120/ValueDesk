/**
 * X profile picture and header in the launch film's intro look: ink ground with its soft top light, the dot grid with
 * a few signal glints, the outlined VALUE / DESK letters at the edges, the desk's own figures in the corners.
 *
 * The mark is centred by its weight, not its box: its squares sit 2-2-1, so the middle of their area is 1.64 of 32
 * units above the box's middle and a box-centred mark reads high in a circle. It is moved down by that much.
 */
import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { FAINT, FONT_DISPLAY, FONT_NUM, FONT_TEXT, INK, MUTED, SIGNAL, URL, WHITE } from './brand';
import { Lockup, Mark, Pill } from './kit';
import { MergeMath } from './blindbox';
import { TAPE } from './shots';

/** Rows' centres 7.8, 16, 24.2 (2, 2 and 1 squares): weight at 14.36 of 32, box middle at 16. */
export const MARK_WEIGHT_DROP = (16 - (2 * 7.8 + 2 * 16 + 24.2) / 5) / 32;

const Ground: React.FC = () => <AbsoluteFill style={{ background: `radial-gradient(90% 75% at 50% 18%, #191919 0%, ${INK} 72%)` }} />;

const Dots: React.FC<{ cell: number }> = ({ cell }) => (
  <AbsoluteFill style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.1) 1.4px, transparent 1.7px)', backgroundSize: `${cell}px ${cell}px`, backgroundPosition: `${cell / 2}px ${cell / 2}px` }} />
);

/** The intro's glints, held still: thin signal strokes lying on the grid. [x, y, length, vertical] in grid cells. */
const Glints: React.FC<{ cell: number; at: Array<[number, number, number, boolean?]>; color?: string }> = ({ cell, at, color = SIGNAL }) => (
  <>
    {at.map(([x, y, l, v], i) => (
      <div key={i} style={{ position: 'absolute', left: x * cell + cell / 2 - 1, top: y * cell + cell / 2 - 1, width: v ? 3 : l * cell, height: v ? l * cell : 3, borderRadius: 2, background: color, opacity: 0.8 }} />
    ))}
  </>
);

/** Outlined letters standing up the left and right edges. */
const Ghost: React.FC<{ size: number; left: React.CSSProperties; right: React.CSSProperties }> = ({ size, left, right }) => {
  const style: React.CSSProperties = { position: 'absolute', fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: size, lineHeight: 1, color: 'transparent', WebkitTextStroke: '1.5px rgba(255,255,255,0.09)', whiteSpace: 'nowrap' };
  return (
    <>
      <div style={{ ...style, ...left, transformOrigin: 'left bottom', transform: 'rotate(-90deg) translateY(100%)' }}>VALUE</div>
      <div style={{ ...style, ...right, transformOrigin: 'right top', transform: 'rotate(-90deg) translateY(-100%)' }}>DESK</div>
    </>
  );
};

const Tape: React.FC<{ rows: Array<[string, string]>; at: React.CSSProperties; size?: number }> = ({ rows, at, size = 17 }) => (
  <div style={{ position: 'absolute', display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 18, rowGap: 3, fontFamily: FONT_TEXT, fontSize: size, color: 'rgba(255,255,255,0.4)', ...at }}>
    {rows.map(([a, b]) => <React.Fragment key={a}><span>{a}</span><span style={{ textAlign: 'right' }}>{b}</span></React.Fragment>)}
  </div>
);

/** Profile picture, 800x800; X shows it in a circle, so the letters and glints sit inside the round. */
export const XAvatar: React.FC = () => {
  const size = 330;
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground />
      <Dots cell={44} />
      <Ghost size={128} left={{ left: 92, bottom: 238 }} right={{ right: 92, top: 238 }} />
      <Glints cell={44} at={[[7, 2, 3], [8, 15, 2], [3, 13, 1, true]]} />
      <AbsoluteFill style={{ background: 'radial-gradient(circle at 50% 50%, #0b0b0b00 40%, #0b0b0b99 72%)' }} />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ transform: `translateY(${MARK_WEIGHT_DROP * size}px)` }}><Mark size={size} /></div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Header, 1500x500: the outro's frame. X lays the profile picture over the lower left and crops phones top and bottom, so the lockup sits in the middle and the figures stay right. */
export const XBanner: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Ghost size={150} left={{ left: 34, bottom: 46 }} right={{ right: 34, top: 46 }} />
    <Glints cell={50} at={[[7, 1, 3], [21, 0, 2, true], [5, 7, 1, true], [17, 8, 2], [23, 6, 1, true]]} />
    <Tape rows={TAPE.slice(0, 5)} at={{ right: 190, top: 34 }} />
    <Tape rows={TAPE.slice(5)} at={{ right: 190, bottom: 34 }} />
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ marginBottom: 22, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 30, color: MUTED }}>One desk for perp traders.</div>
      <Lockup height={104} rule />
      <div style={{ height: 52 }} />
    </AbsoluteFill>
  </AbsoluteFill>
);

/** Real panels from the desk, laid on one tilted plane: [image, x, y, width, height] in plane pixels. */
type Laid = Array<[string, number, number, number, number]>;

/** Trading: the ticket, the chart with the liquidation heatmap on, the book, a trader to copy and one to counter. */
const DESK_PANELS: Laid = [
  ['panels/kind-trailing-stop.jpg', 0, 34, 150, 265],
  ['panels/heat-chart.jpg', 166, 0, 440, 349],
  ['panels/book.jpg', 622, 18, 132, 349],
  ['panels/trader-0.jpg', 70, 268, 214, 150],
  ['panels/counter-0.jpg', 498, 286, 214, 150],
];

/** Everything: the heatmap chart and the copy and counter cards, with who traded (trade flow), cohorts and the bots' markets. */
const ALL_PANELS: Laid = [
  ['panels/flow.jpg', 0, 50, 168, 305],
  ['panels/heat-chart.jpg', 184, 0, 412, 327],
  ['panels/bots-kpis.jpg', 184, 343, 412, 59],
  ['panels/cohort-card-0.jpg', 612, 0, 188, 114],
  ['panels/trader-0.jpg', 612, 130, 188, 131],
  ['panels/counter-0.jpg', 612, 277, 188, 131],
];

const DeskBanner: React.FC<{ panels: Laid; line: React.ReactNode; plane?: { left: number; width: number } }> = ({ panels, line, plane = { left: 700, width: 760 } }) => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Ghost size={150} left={{ left: 34, bottom: 46 }} right={{ right: 34, top: 46 }} />
    <Glints cell={50} at={[[5, 0, 3], [11, 9, 2]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(420px 260px at 1080px 250px, rgba(0,180,129,0.10) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: plane.left, top: 34, width: plane.width, height: 446, perspective: 1600 }}>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: 'rotateY(-16deg) rotateX(9deg) rotateZ(-2deg)', transformOrigin: '50% 50%' }}>
        {panels.map(([src, x, y, w, h]) => (
          <Img key={src} src={staticFile(src)} style={{ position: 'absolute', left: x, top: y, width: w, height: h, objectFit: 'cover', objectPosition: 'top left', borderRadius: 10, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 24px 60px rgba(0,0,0,0.7)' }} />
        ))}
      </div>
    </div>
    <div style={{ position: 'absolute', left: 150, top: 110 }}>
      <Lockup height={60} rule />
      <div style={{ marginTop: 34, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 60, lineHeight: 1.04, letterSpacing: '-0.035em', color: WHITE }}>{line}</div>
      <div style={{ marginTop: 16, fontFamily: FONT_TEXT, fontSize: 22, color: MUTED }}>{URL}</div>
    </div>
  </AbsoluteFill>
);

/** Header, 1500x500: the name and line left (above where X lays the profile picture), the desk itself right. */
export const XBannerDesk: React.FC = () => <DeskBanner panels={DESK_PANELS} line={<>Every venue.<br />One desk.</>} />;
/** The second header: the first one's panels plus trade flow, cohorts and bots. */
export const XBannerRead: React.FC = () => <DeskBanner panels={ALL_PANELS} plane={{ left: 620, width: 800 }} line={<>Every venue.<br />One desk.</>} />;

/**
 * Post image, 1600x900: everyone who applies for early access gets the VIP tier for 30 days. The intro look on the
 * left with the offer; on the right a VIP pass in the app's glass with what it holds. Fees are the owner's ladder
 * (bots 0.5 bp standard, 0.1 bp VIP).
 */
/** Gold for the gold pass: a dark metal card with a sheen, a bright gold mark and VIP. */
const GOLD = { light: '#f6dc8e', mid: '#d4a748', text: '#f8e7b5', muted: 'rgba(248,231,181,0.62)', line: 'rgba(246,220,142,0.18)' };
const GoldDefs: React.FC = () => (
  <svg width={0} height={0} style={{ position: 'absolute' }} aria-hidden>
    <defs>
      <linearGradient id="vd-gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff1c2" /><stop offset="0.45" stopColor={GOLD.light} /><stop offset="0.75" stopColor={GOLD.mid} /><stop offset="1" stopColor="#fbe3a0" />
      </linearGradient>
    </defs>
  </svg>
);

/**
 * The lowest ValueDesk fee per product, on top of the venue's fee: futures and spot are production's builder tiers
 * (server 1 builder-tiers.json, top tier 5 tenths = 0.5 bp), copy trading the copy ladder's last step (10 = 1 bp),
 * bots the owner's ladder (0.1 bp).
 */
const VIP_FEES: Array<[string, string]> = [['Futures', '0.5 bp'], ['Spot', '0.5 bp'], ['Copy trading', '1 bp'], ['Bots', '0.1 bp']];

const PassRow: React.FC<{ label: string; value: React.ReactNode; gold?: boolean; tight?: boolean }> = ({ label, value, gold, tight }) => (
  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: tight ? '13px 0' : '20px 0', borderTop: `1px solid ${gold ? GOLD.line : 'rgba(255,255,255,0.09)'}` }}>
    <span style={{ fontFamily: FONT_TEXT, fontSize: tight ? 22 : 24, color: gold ? GOLD.muted : MUTED }}>{label}</span>
    <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: tight ? 24 : 26, color: gold ? GOLD.text : WHITE }}>{value}</span>
  </div>
);

/**
 * Post image, 1600x900: everyone who applies for early access gets VIP for 30 days. The intro look on the left with
 * the offer; on the right a VIP pass with what it holds. `gold` makes the pass gold, `fees` lists the fee per product.
 */
/** Gold icons for the benefits: a tag (fees), a server stack (infrastructure), a spark (early access). */
const BenefitIcon: React.FC<{ kind: 'fee' | 'server' | 'spark' }> = ({ kind }) => (
  <div style={{ width: 58, height: 58, flex: 'none', borderRadius: 16, background: 'linear-gradient(145deg, #fff1c2 0%, #f6dc8e 40%, #d4a748 100%)', boxShadow: '0 6px 18px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <svg width={30} height={30} viewBox="0 0 24 24" fill="none" stroke="#2a1f0b" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {kind === 'fee' && <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z" /><circle cx="7.5" cy="7.5" r="1.6" fill="#2a1f0b" /></>}
      {kind === 'server' && <><rect x="3" y="3.5" width="18" height="7" rx="2" /><rect x="3" y="13.5" width="18" height="7" rx="2" /><path d="M7 7h.01M7 17h.01" strokeWidth={3} /></>}
      {kind === 'spark' && <path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-2.2Z" fill="#2a1f0b" />}
    </svg>
  </div>
);

const Benefit: React.FC<{ kind: 'fee' | 'server' | 'spark'; title: string; children?: React.ReactNode }> = ({ kind, title, children }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '17px 0', borderTop: `1px solid ${GOLD.line}` }}>
    <BenefitIcon kind={kind} />
    <div>
      <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 29, letterSpacing: '-0.02em', color: '#fff6dc', whiteSpace: 'nowrap' }}>{title}</div>
      <div style={{ marginTop: 7 }}>{children}</div>
    </div>
  </div>
);

const VipPost: React.FC<{ gold?: boolean; fees?: boolean; pop?: boolean }> = ({ gold = false, fees = false, pop = false }) => {
  const accent = gold ? GOLD.light : SIGNAL;
  const tint = gold ? 'rgba(246,220,142,0.16)' : 'rgba(0,180,129,0.16)';
  const line = gold ? GOLD.line : 'rgba(255,255,255,0.09)';
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      {gold && <GoldDefs />}
      <Ground />
      <Dots cell={50} />
      <Ghost size={170} left={{ left: 30, bottom: 60 }} right={{ right: 30, top: 60 }} />
      <Glints cell={50} color={gold ? GOLD.mid : SIGNAL} at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true], [26, 0, 2]]} />
      <AbsoluteFill style={{ background: gold ? 'radial-gradient(540px 440px at 1150px 450px, rgba(212,167,72,0.20) 0%, rgba(212,167,72,0) 100%)' : 'radial-gradient(520px 420px at 1150px 450px, rgba(0,180,129,0.16) 0%, rgba(0,180,129,0) 100%)' }} />
      <div style={{ position: 'absolute', left: 200, top: 205, width: 760 }}>
        <Lockup height={52} rule point={gold ? 'url(#vd-gold)' : SIGNAL} />
        <div style={{ marginTop: 56, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 70, lineHeight: 1.05, letterSpacing: '-0.04em', color: WHITE }}>
          Apply for early access.<br /><span style={{ color: accent }}>Get VIP for 30 days.</span>
        </div>
        <div style={{ marginTop: 34, fontFamily: FONT_TEXT, fontSize: 27, lineHeight: 1.4, color: MUTED, width: 690, whiteSpace: 'nowrap' }}>
          Everyone who applies gets the lowest fees everywhere,<br />VIP infrastructure and early access to new features.
        </div>
        <div style={{ marginTop: 46, display: 'flex', alignItems: 'center', gap: 22 }}>
          <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>Apply on Discord</span>
          <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</span>
        </div>
      </div>
      <div style={{ position: 'absolute', left: pop ? 935 : 905, top: fees ? 84 : pop ? 100 : 130, width: pop ? 525 : 500, perspective: 1600 }}>
        <div style={{
          position: 'relative', overflow: 'hidden', transform: 'rotateY(-12deg) rotateX(6deg) rotateZ(-1.5deg)', borderRadius: 28, padding: fees ? '34px 44px 14px' : pop ? '38px 34px 18px' : '40px 44px 22px',
          background: gold
            ? 'linear-gradient(135deg, #5a4214 0%, #2a1f0b 34%, #3d2d10 52%, #7a5a1e 74%, #2b200c 100%)'
            : 'linear-gradient(160deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.03) 55%, rgba(0,180,129,0.08) 100%)',
          backdropFilter: 'blur(24px)',
          boxShadow: gold
            ? '0 0 0 1.5px rgba(246,220,142,0.55), inset 0 1px 0 rgba(255,241,194,0.35), 0 40px 100px rgba(0,0,0,0.75), 0 0 80px rgba(212,167,72,0.18)'
            : '0 0 0 1px rgba(255,255,255,0.14), 0 40px 100px rgba(0,0,0,0.75)',
        }}>
          {gold && <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg, rgba(255,241,194,0) 30%, rgba(255,241,194,0.16) 42%, rgba(255,241,194,0) 54%)' }} />}
          <div style={{ position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Mark size={46} ink={gold ? 'url(#vd-gold)' : WHITE} point={gold ? 'url(#vd-gold)' : SIGNAL} />
              <Pill text="30 days" size={22} style={{ color: accent, background: tint }} />
            </div>
            <div style={{
              marginTop: fees ? 26 : 34, fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: fees ? 104 : 120, lineHeight: 0.9, letterSpacing: '-0.05em', color: WHITE,
              ...(gold ? { background: `linear-gradient(170deg, #fff1c2 10%, ${GOLD.light} 45%, ${GOLD.mid} 75%, #f3d58a 100%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' } : {}),
            }}>VIP</div>
            <div style={{ marginTop: 10, marginBottom: fees ? 18 : 26, fontFamily: FONT_TEXT, fontSize: 22, color: gold ? GOLD.muted : MUTED }}>Early access pass</div>
            {pop ? (
              <>
                <Benefit kind="fee" title="Lowest fees everywhere">
                  <div style={{ display: 'flex', gap: 8 }}>
                    {['Futures', 'Spot', 'Copy trading', 'Bots'].map((x) => <Pill key={x} text={x} size={16} style={{ color: GOLD.light, background: 'rgba(246,220,142,0.14)', whiteSpace: 'nowrap' }} />)}
                  </div>
                </Benefit>
                <Benefit kind="server" title="VIP infrastructure"><span style={{ fontFamily: FONT_TEXT, fontSize: 20, color: GOLD.muted }}>Dedicated VIP servers</span></Benefit>
                <Benefit kind="spark" title="Early access"><span style={{ fontFamily: FONT_TEXT, fontSize: 20, color: GOLD.muted }}>New features first</span></Benefit>
              </>
            ) : fees ? (
              <>
                {VIP_FEES.map(([k, v]) => <PassRow key={k} label={`${k} fee`} value={v} gold={gold} tight />)}
                <PassRow label="Infrastructure" value="VIP servers" gold={gold} tight />
                <PassRow label="New features" value="Early access" gold={gold} tight />
              </>
            ) : (
              <>
                <div style={{ padding: '20px 0 22px', borderTop: `1px solid ${line}` }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: gold ? GOLD.muted : MUTED }}>Fees</span>
                    <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 26, color: gold ? GOLD.text : WHITE }}>Lowest tier everywhere</span>
                  </div>
                  <div style={{ marginTop: 16, display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                    {['Futures', 'Spot', 'Copy trading', 'Bots'].map((x) => <Pill key={x} text={x} size={19} style={{ color: accent, background: gold ? 'rgba(246,220,142,0.13)' : 'rgba(0,180,129,0.14)' }} />)}
                  </div>
                </div>
                <PassRow label="Infrastructure" value="VIP servers" gold={gold} />
                <PassRow label="New features" value="Early access" gold={gold} />
              </>
            )}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const XVipPost: React.FC = () => <VipPost />;
export const XVipPostGold: React.FC = () => <VipPost gold />;
export const XVipPostFees: React.FC = () => <VipPost fees />;
export const XVipPostGoldFees: React.FC = () => <VipPost gold fees />;
export const XVipPostGoldPop: React.FC = () => <VipPost gold pop />;

/**
 * Post image, 1600x900: Bots introduced. The intro look on the left with the line; on the right two real panels of
 * the New bot page (feat/bots, capture/botsPanels.mts) on one tilted plane, side by side: the tested presets with
 * their cost per $1M on BTC, and the bot's card with its estimate.
 */
const BotsPanelsPost: React.FC<{ line: React.ReactNode; sub: React.ReactNode; cta: string; badge?: string }> = ({ line, sub, cta, badge }) => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Ghost size={170} left={{ left: 30, bottom: 60 }} right={{ right: 30, top: 60 }} />
    <Glints cell={50} at={[[3, 1, 3], [14, 16, 2], [26, 0, 2]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(560px 440px at 1170px 450px, rgba(0,180,129,0.14) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 822, top: 108, width: 742, height: 684, perspective: 2000 }}>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: 'rotateY(-11deg) rotateX(6deg) rotateZ(-1.5deg)', transformOrigin: '50% 50%' }}>
        {([['panels/bots-conditions.jpg', 0, 0, 500, 206], ['panels/bots-presets.jpg', 0, 220, 500, 464], ['panels/bots-card.jpg', 514, 91, 228, 502]] as Laid).map(([src, x, y, w, h]) => (
          <Img key={src} src={staticFile(src)} style={{ position: 'absolute', left: x, top: y, width: w, height: h, objectFit: 'cover', objectPosition: 'top left', borderRadius: 14, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 40px 100px rgba(0,0,0,0.75)' }} />
        ))}
      </div>
    </div>
    <div style={{ position: 'absolute', left: 205, top: 232, width: 620 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
        <Lockup height={52} rule />
        {badge && <Pill text={badge} size={20} style={{ color: SIGNAL, background: 'rgba(0,180,129,0.14)', whiteSpace: 'nowrap' }} />}
      </div>
      <div style={{ marginTop: 56, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 62, lineHeight: 1.06, letterSpacing: '-0.04em', color: WHITE, whiteSpace: 'nowrap' }}>
        {line}
      </div>
      <div style={{ marginTop: 32, fontFamily: FONT_TEXT, fontSize: 25, lineHeight: 1.4, color: MUTED }}>
        {sub}
      </div>
      <div style={{ marginTop: 44, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>{cta}</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</span>
      </div>
    </div>
  </AbsoluteFill>
);

/**
 * Post image, 1600x900: bot cost per $1M traded, last 14 h. Real figures from the VIP executor's bot books
 * (series [t, volume, net, fees]; net at the end less net 14 h before, over the volume in between), window
 * 2026-11-11 21:06 - 2026-11-12 11:06 UTC. All-in: fees and price moves. One wallet ran them (the test wallet).
 */
const BOT_COST: Array<{ coin: string; logo: string; cpm: number; vol: string; hero?: boolean }> = [
  { coin: 'XAUT', logo: 'coins/xaut.png', cpm: 130, vol: '$6.6K', hero: true },
  { coin: 'SOL', logo: 'coins/sol.png', cpm: 185, vol: '$44.8K' },
  { coin: 'BTC', logo: 'coins/btc.png', cpm: 186, vol: '$46.9K' },
  { coin: 'ETH', logo: 'coins/eth.png', cpm: 196, vol: '$40.0K' },
];

export const XBotsCost: React.FC = () => {
  const MAX = 220, W = 360, LINE_AT = (200 / MAX) * W;
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground />
      <Dots cell={50} />
      <Ghost size={170} left={{ left: 30, bottom: 60 }} right={{ right: 30, top: 60 }} />
      <Glints cell={50} at={[[3, 1, 3], [14, 16, 2], [26, 0, 2]]} />
      <AbsoluteFill style={{ background: 'radial-gradient(540px 440px at 1150px 450px, rgba(0,180,129,0.14) 0%, rgba(0,180,129,0) 100%)' }} />
      <div style={{ position: 'absolute', left: 205, top: 238, width: 640 }}>
        <Lockup height={52} rule />
        <div style={{ marginTop: 56, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 70, lineHeight: 1.05, letterSpacing: '-0.04em', color: WHITE, whiteSpace: 'nowrap' }}>
          <span style={{ color: SIGNAL }}>$130 per $1M</span><br />on XAUT.
        </div>
        <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 27, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
          Under $200 on BTC, ETH and SOL.
        </div>
        <div style={{ marginTop: 44, display: 'flex', alignItems: 'center', gap: 22 }}>
          <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>Get access</span>
          <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</span>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 905, top: 150, width: 560, perspective: 1600 }}>
        <div style={{ transform: 'rotateY(-10deg) rotateX(5deg) rotateZ(-1.2deg)', borderRadius: 28, padding: '36px 40px 30px', background: 'linear-gradient(160deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.03) 55%, rgba(0,180,129,0.08) 100%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.14), 0 40px 100px rgba(0,0,0,0.75)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 21, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUTED }}>Bot cost per $1M traded</span>
            <Pill text="Last 14 h" size={19} style={{ color: SIGNAL, background: 'rgba(0,180,129,0.14)' }} />
          </div>
          <div style={{ position: 'relative', marginTop: 34 }}>
            <div style={{ position: 'absolute', left: LINE_AT, top: -14, bottom: -6, borderLeft: '2px dashed rgba(255,255,255,0.28)' }} />
            <div style={{ position: 'absolute', left: LINE_AT + 8, top: -20, fontFamily: FONT_NUM, fontSize: 17, color: FAINT }}>$200</div>
            {BOT_COST.map((r) => (
              <div key={r.coin} style={{ padding: '14px 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                  <Img src={staticFile(r.logo)} style={{ width: 30, height: 30, borderRadius: 999 }} />
                  <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24, color: WHITE }}>{r.coin}</span>
                  <span style={{ fontFamily: FONT_TEXT, fontSize: 18, color: FAINT }}>{r.vol} traded</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <div style={{ width: W, flex: 'none' }}><div style={{ width: (r.cpm / MAX) * W, height: 22, borderRadius: 6, background: r.hero ? SIGNAL : 'rgba(244,244,244,0.78)', boxShadow: r.hero ? '0 0 24px rgba(0,180,129,0.35)' : undefined }} /></div>
                  <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 28, color: r.hero ? SIGNAL : WHITE }}>${r.cpm}</span>
                </div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 18, paddingTop: 18, borderTop: '1px solid rgba(255,255,255,0.09)', display: 'flex', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 17, color: FAINT }}>
            <span>All-in: fees + price moves</span>
            <span>Nov 11 21:06 – Nov 12 11:06 UTC</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Post image, 1600x900: users' average bot cost on BTC over the last 24 h, $158.81 per $1M traded. The figure is the
 * owner's (2026-11-14); 1.59 bp is the same number per volume (158.81 / 1M), nothing else is derived.
 */
export const XBotsBtc24h: React.FC = () => {
  const tile: React.CSSProperties = { flex: 1, padding: '18px 22px', borderRadius: 16, background: 'rgba(255,255,255,0.05)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)' };
  const tileLabel: React.CSSProperties = { fontFamily: FONT_TEXT, fontSize: 18, color: FAINT };
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground />
      <Dots cell={50} />
      <Glints cell={50} at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true]]} />
      <AbsoluteFill style={{ background: 'radial-gradient(620px 480px at 1150px 450px, rgba(0,180,129,0.16) 0%, rgba(0,180,129,0) 100%)' }} />
      <div style={{ position: 'absolute', left: 175, top: 220, width: 660 }}>
        <Lockup height={52} rule />
        <div style={{ marginTop: 58, display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 16px', borderRadius: 999, background: 'rgba(0,180,129,0.13)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.35)' }}>
          <span style={{ width: 11, height: 11, borderRadius: 99, background: SIGNAL, boxShadow: '0 0 0 5px rgba(0,180,129,0.22), 0 0 14px rgba(0,180,129,0.9)' }} />
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: SIGNAL }}>BOT COSTS, MEASURED</span>
        </div>
        <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 76, lineHeight: 1.02, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
          Bitcoin bots at<br /><span style={{ color: SIGNAL }}>$158.81 per $1M.</span>
        </div>
        <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 26, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
          What ValueDesk users paid on average<br />for every $1M their bots traded.
        </div>
        <div style={{ marginTop: 42, display: 'flex', alignItems: 'center', gap: 22 }}>
          <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>Start a bot</span>
          <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</span>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 900, top: 200, width: 560 }}>
        <div style={{ transform: 'perspective(1600px) rotateY(-11deg) rotateX(5deg) rotateZ(-1.5deg)', borderRadius: 28, padding: '34px 40px 32px', backdropFilter: 'blur(28px) saturate(140%)', WebkitBackdropFilter: 'blur(28px) saturate(140%)', background: 'radial-gradient(420px 300px at 30% 40%, rgba(0,180,129,0.16) 0%, rgba(0,180,129,0) 100%), linear-gradient(160deg, rgba(58,64,66,0.94) 0%, rgba(26,30,31,0.95) 50%, rgba(14,40,33,0.95) 100%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.18), 0 40px 100px rgba(0,0,0,0.75), 0 0 90px rgba(0,180,129,0.14)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <Img src={staticFile('coins/btc.png')} style={{ width: 46, height: 46, borderRadius: 999 }} />
              <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 32, letterSpacing: '-0.02em', color: WHITE }}>BTC</span>
            </div>
            <Pill text="Last 24 h" size={19} style={{ color: SIGNAL, background: 'rgba(0,180,129,0.14)' }} />
          </div>
          <div style={{ marginTop: 38, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 19, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>Average cost per $1M traded</div>
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'baseline', gap: 16 }}>
            <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 116, lineHeight: 1, letterSpacing: '-0.03em', color: SIGNAL, textShadow: '0 0 40px rgba(0,180,129,0.35)' }}>$158.81</span>
          </div>
          <div style={{ marginTop: 30, display: 'flex', gap: 12 }}>
            <div style={tile}><div style={tileLabel}>Traded</div><div style={{ marginTop: 6, fontFamily: FONT_NUM, fontWeight: 600, fontSize: 28, color: WHITE }}>$1,000,000</div></div>
            <div style={tile}><div style={tileLabel}>Per volume</div><div style={{ marginTop: 6, fontFamily: FONT_NUM, fontWeight: 600, fontSize: 28, color: WHITE }}>1.59 bp</div></div>
          </div>
          <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid rgba(255,255,255,0.09)', display: 'flex', alignItems: 'center', gap: 10, fontFamily: FONT_TEXT, fontSize: 17, color: FAINT }}>
            <Mark size={22} /><span>Average across ValueDesk users' bots</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Post image, 1600x900: referrals launch. Facts from the owner's rules (memory invites-fee-credits, 2026-11-14):
 * link = valuedesk.so/?ref=<own SoDEX code>; invited wallets pay 0 ValueDesk fee on their first $100k; inviters earn
 * fee credits of 20 / 7.5 / 2 % over three levels (owner 2026-11-15; was 25/10/5) of the fees referrals really pay, forever; credits pay own fees.
 * The card is opaque frosted glass (headless render ignores backdrop-filter). YOURCODE is a placeholder.
 */
const REF_TIERS: Array<[string, string, string]> = [['20%', 'Your invites', 'Level 1'], ['7.5%', 'Their invites', 'Level 2'], ['2%', 'One level further', 'Level 3']];
export const XReferrals: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(640px 500px at 1170px 450px, rgba(0,180,129,0.17) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 175, top: 210, width: 660 }}>
      <Lockup height={52} rule />
      <div style={{ marginTop: 58, display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 16px', borderRadius: 999, background: 'rgba(0,180,129,0.13)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.35)' }}>
        <span style={{ width: 11, height: 11, borderRadius: 99, background: SIGNAL, boxShadow: '0 0 0 5px rgba(0,180,129,0.22), 0 0 14px rgba(0,180,129,0.9)' }} />
        <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: SIGNAL }}>NEW · REFERRALS</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 80, lineHeight: 1.02, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Invite traders.<br /><span style={{ color: SIGNAL }}>Earn 20%, forever.</span>
      </div>
      <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 26, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
        Your SoDEX code is your link. Friends trade<br />their first $100K with zero ValueDesk fee.
      </div>
      <div style={{ marginTop: 42, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>Get your link</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</span>
      </div>
    </div>
    <div style={{ position: 'absolute', left: 905, top: 150, width: 560 }}>
      <div style={{ transform: 'perspective(1600px) rotateY(-11deg) rotateX(5deg) rotateZ(-1.5deg)', borderRadius: 28, padding: '32px 36px 30px', background: 'radial-gradient(420px 300px at 30% 30%, rgba(0,180,129,0.16) 0%, rgba(0,180,129,0) 100%), linear-gradient(160deg, rgba(58,64,66,0.94) 0%, rgba(26,30,31,0.95) 50%, rgba(14,40,33,0.95) 100%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.18), 0 40px 100px rgba(0,0,0,0.75), 0 0 90px rgba(0,180,129,0.14)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 19, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>Your referral link</span>
          <Pill text="Forever" size={19} style={{ color: SIGNAL, background: 'rgba(0,180,129,0.14)' }} />
        </div>
        <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderRadius: 14, background: 'rgba(0,0,0,0.32)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.10)' }}>
          <span style={{ fontFamily: FONT_NUM, fontSize: 25, color: WHITE }}>valuedesk.so/?ref=<span style={{ color: SIGNAL }}>YOURCODE</span></span>
          <span style={{ padding: '7px 16px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 18 }}>Copy</span>
        </div>
        <div style={{ marginTop: 26, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 19, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED }}>Fee credits from their fees</div>
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {REF_TIERS.map(([pct, who, lvl], i) => (
            <div key={pct} style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '14px 20px', borderRadius: 14, background: i === 0 ? 'rgba(0,180,129,0.12)' : 'rgba(255,255,255,0.05)', boxShadow: `inset 0 0 0 1px ${i === 0 ? 'rgba(0,180,129,0.35)' : 'rgba(255,255,255,0.08)'}` }}>
              <span style={{ width: 110, fontFamily: FONT_NUM, fontWeight: 600, fontSize: i === 0 ? 40 : 34, color: i === 0 ? SIGNAL : WHITE }}>{pct}</span>
              <span style={{ flex: 1, fontFamily: FONT_TEXT, fontSize: 22, color: WHITE }}>{who}</span>
              <span style={{ fontFamily: FONT_TEXT, fontSize: 17, color: FAINT }}>{lvl}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 22, padding: '16px 20px', borderRadius: 14, background: 'rgba(255,255,255,0.05)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontFamily: FONT_TEXT, fontSize: 20, color: MUTED }}>Friends&apos; welcome</span>
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 22, color: WHITE }}><span style={{ fontFamily: FONT_NUM, color: SIGNAL }}>$0</span> fee on first $100K</span>
        </div>
        <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.09)', display: 'flex', alignItems: 'center', gap: 10, fontFamily: FONT_TEXT, fontSize: 17, color: FAINT }}>
          <Mark size={22} /><span>Credits pay your own ValueDesk fees</span>
        </div>
      </div>
    </div>
  </AbsoluteFill>
);


/**
 * Post image, 1600x900: SoPoints launch (owner 2026-11-16, "just a launch image no film"). Panels are crops of the
 * /points page (feat/bots) with the film's demo account (capture/sopoints.mts): schedule real, wallet figures demo.
 * The bottom line is the page's data point: signed-in wallets' weeks are logged to decode SoDEX's formula.
 */
export const XSoPointsLaunch: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(660px 500px at 1180px 450px, rgba(0,180,129,0.16) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 830, top: 105, width: 720, height: 690, perspective: 2200 }}>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: 'rotateY(-12deg) rotateX(5deg) rotateZ(-1.5deg)' }}>
        <Img src={staticFile('panels/sp-weeks.jpg')} style={{ position: 'absolute', left: 190, top: 20, width: 540, height: 298, borderRadius: 16, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 40px 100px rgba(0,0,0,0.7)' }} />
        <Img src={staticFile('panels/sp-difficulty.jpg')} style={{ position: 'absolute', left: 190, top: 428, width: 540, height: 298, borderRadius: 16, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 40px 100px rgba(0,0,0,0.7)' }} />
        <Img src={staticFile('panels/sp-tier.jpg')} style={{ position: 'absolute', left: 0, top: 168, width: 384, height: 228, borderRadius: 18, boxShadow: '0 0 0 1.5px rgba(140,120,255,0.5), 0 50px 120px rgba(0,0,0,0.85), 0 0 90px rgba(110,90,255,0.25)' }} />
      </div>
    </div>
    <div style={{ position: 'absolute', left: 175, top: 160, width: 640 }}>
      <Lockup height={52} rule />
      <div style={{ marginTop: 56, display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 16px', borderRadius: 999, background: 'rgba(0,180,129,0.13)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.35)' }}>
        <span style={{ width: 11, height: 11, borderRadius: 99, background: SIGNAL, boxShadow: '0 0 0 5px rgba(0,180,129,0.22), 0 0 14px rgba(0,180,129,0.9)' }} />
        <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: SIGNAL }}>NEW · SOPOINTS</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 82, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Your SoPoints,<br /><span style={{ color: SIGNAL }}>week by week.</span>
      </div>
      <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 26, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
        Tier, rank, squad boost and what each<br />point costs you. Sign once, it&apos;s free.
      </div>
      <div style={{ marginTop: 40, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>See your SoPoints</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>valuedesk.so/points</span>
      </div>
      <div style={{ marginTop: 34, display: 'flex', alignItems: 'center', gap: 12, fontFamily: FONT_TEXT, fontSize: 20, color: FAINT, whiteSpace: 'nowrap' }}>
        <Mark size={22} /><span>Every wallet that checks helps us decode SoDEX&apos;s formula.</span>
      </div>
    </div>
  </AbsoluteFill>
);

export const XBotsIntro: React.FC = () => (
  <BotsPanelsPost cta="Get access" line={<>Introducing Bots.<br /><span style={{ color: SIGNAL }}>Market makers, 24/7.</span></>} sub={<>In your own SoDEX account. Pick a tested setup<br />and see what $1M of volume costs first.</>} />
);
/** Post image, 1600x900: Bots open to every user (no access list); same panels as the intro. */
/**
 * Owner 2026-11-13 "make this look a bit better": its own calmer layout. Bigger line, a live pill with a dot above
 * it, no ghost letters; two real panels only, large enough to read: the bot's card in front, the tested presets
 * behind it (the card covers only the presets' radio column, never a price). Both panels whole.
 */
export const XBotsPublic: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(640px 480px at 1180px 460px, rgba(0,180,129,0.17) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 820, top: 95, width: 720, height: 710, perspective: 2200 }}>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: 'rotateY(-12deg) rotateX(5deg) rotateZ(-1.5deg)' }}>
        <Img src={staticFile('panels/bots-presets.jpg')} style={{ position: 'absolute', left: 262, top: 150, width: 470, height: 437, borderRadius: 16, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 40px 100px rgba(0,0,0,0.7)' }} />
        <Img src={staticFile('panels/bots-card.jpg')} style={{ position: 'absolute', left: 0, top: 30, width: 292, height: 644, borderRadius: 18, boxShadow: '0 0 0 1.5px rgba(0,180,129,0.45), 0 50px 120px rgba(0,0,0,0.85), 0 0 80px rgba(0,180,129,0.18)' }} />
      </div>
    </div>
    <div style={{ position: 'absolute', left: 175, top: 205, width: 640 }}>
      <Lockup height={52} rule />
      <div style={{ marginTop: 58, display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 16px', borderRadius: 999, background: 'rgba(0,180,129,0.13)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.35)' }}>
        <span style={{ width: 11, height: 11, borderRadius: 99, background: SIGNAL, boxShadow: '0 0 0 5px rgba(0,180,129,0.22), 0 0 14px rgba(0,180,129,0.9)' }} />
        <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: SIGNAL }}>NOW LIVE FOR EVERYONE</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 86, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Bots are<br /><span style={{ color: SIGNAL }}>open to all.</span>
      </div>
      <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 26, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
        No access list, no waiting. Pick a tested<br />setup and start it in your SoDEX account.
      </div>
      <div style={{ marginTop: 42, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>Start a bot</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</span>
      </div>
    </div>
  </AbsoluteFill>
);

const SILVER = 'linear-gradient(170deg, #ffffff 10%, #d9dde3 45%, #9aa1ab 80%, #e6e9ee 100%)';
const CrownIcon: React.FC<{ size: number; color?: string; width?: number }> = ({ size, color = '#e9ecf0', width = 1.7 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
    <path d="M3.5 8l4.2 3.6L12 5l4.3 6.6L20.5 8l-1.8 10H5.3Z" /><path d="M5.6 20.5h12.8" />
  </svg>
);
const Crown: React.FC = () => (
  <div style={{ width: 76, height: 76, borderRadius: 20, background: 'linear-gradient(150deg, rgba(255,255,255,0.16), rgba(255,255,255,0.04))', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.2), 0 10px 30px rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
    <CrownIcon size={42} />
  </div>
);
/** A four-point sparkle, silver. */
const Spark: React.FC<{ x: number; y: number; s: number; o?: number }> = ({ x, y, s, o = 0.9 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" style={{ position: 'absolute', left: x - s / 2, top: y - s / 2, opacity: o, filter: 'drop-shadow(0 0 8px rgba(255,255,255,0.5))' }} aria-hidden>
    <path d="M12 0C12.6 7.6 16.4 11.4 24 12 16.4 12.6 12.6 16.4 12 24 11.4 16.4 7.6 12.6 0 12 7.6 11.4 11.4 7.6 12 0Z" fill="#eef0f3" />
  </svg>
);

/**
 * Post image, 1600x900: a week of SoPoints earned by ValueDesk bots. Its own "epic" scene (owner 2026-11-13: look
 * different from the other posts): silver instead of signal green, a spotlight with rays behind the card, sparkles.
 * The card keeps SoDEX's Epic share card format (about 1.9:1: crown + EPIC, SoDEX, label, number) without the QR
 * code and referral link; no global rank (not given). 1,756 is the owner's figure for week 10.
 */
const SoPointsWeek: React.FC<{ week: number; pts: string; cost?: { bp: string; foot: string } }> = ({ week, pts, cost }) => (
  <AbsoluteFill style={{ background: '#08090b', overflow: 'hidden' }}>
    <AbsoluteFill style={{ background: 'radial-gradient(900px 640px at 1130px 450px, #2b2f36 0%, #121418 45%, #08090b 80%)' }} />
    <Dots cell={50} />
    <AbsoluteFill style={{ background: 'radial-gradient(420px 260px at 1130px 450px, rgba(225,230,238,0.16) 0%, rgba(225,230,238,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 205, top: 200, width: 600 }}>
      <Lockup height={52} rule />
      <div style={{ marginTop: 54, display: 'inline-flex', alignItems: 'center', gap: 10, padding: '9px 18px 9px 14px', borderRadius: 999, background: 'rgba(233,236,240,0.08)', boxShadow: 'inset 0 0 0 1px rgba(233,236,240,0.22)' }}>
        <CrownIcon size={22} width={2} />
        <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: '#e9ecf0' }}>EPIC · WEEK {week}</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 88, lineHeight: 0.98, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Points on<br /><span style={{ background: SILVER, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>autopilot.</span>
      </div>
      <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 27, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
        ValueDesk bots traded my SoDEX account<br />all week. The points just came in.
      </div>
      <div style={{ marginTop: 42, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: SILVER, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24, boxShadow: '0 8px 30px rgba(220,225,232,0.18)' }}>Start a bot</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</span>
      </div>
    </div>
    <Spark x={812} y={232} s={34} />
    <Spark x={1505} y={190} s={22} o={0.7} />
    <Spark x={1530} y={cost ? 640 : 690} s={40} />
    {!cost && <Spark x={870} y={700} s={18} o={0.6} />}
    {cost && (
      <div style={{ position: 'absolute', left: 905, top: 676, display: 'flex', alignItems: 'center', gap: 22, padding: '18px 30px 18px 26px', borderRadius: 22, background: 'linear-gradient(160deg, #1d2025, #0e0f12 70%)', boxShadow: '0 0 0 1px rgba(225,230,238,0.28), 0 30px 80px rgba(0,0,0,0.7)' }}>
        <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 62, lineHeight: 1, letterSpacing: '-0.02em', color: WHITE, whiteSpace: 'nowrap' }}>{cost.bp}<span style={{ fontSize: 30, color: 'rgba(233,236,240,0.62)', marginLeft: 8 }}>bp</span></span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 22, lineHeight: 1.3, color: WHITE, whiteSpace: 'nowrap' }}>Average cost of our bots<br /><span style={{ color: MUTED }}>on weekends, all fees included*</span></span>
      </div>
    )}
    {cost && <div style={{ position: 'absolute', left: 205, bottom: 30, fontFamily: FONT_TEXT, fontSize: 15, color: FAINT, whiteSpace: 'nowrap' }}>{cost.foot}</div>}
    <div style={{ position: 'absolute', left: 830, top: 250, width: 660, perspective: 1600 }}>
      <div style={{
        position: 'relative', overflow: 'hidden', height: 360, boxSizing: 'border-box', transform: 'rotateY(-14deg) rotateX(8deg) rotateZ(-4deg)', borderRadius: 26, padding: '32px 38px',
        background: 'linear-gradient(140deg, #2c2f35 0%, #16181c 36%, #0c0d10 62%, #25282e 100%)',
        boxShadow: '0 0 0 1.5px rgba(225,230,238,0.5), inset 0 1px 0 rgba(255,255,255,0.25), 0 50px 120px rgba(0,0,0,0.85), 0 0 120px rgba(225,230,238,0.14)',
      }}>
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg, rgba(255,255,255,0) 26%, rgba(255,255,255,0.11) 40%, rgba(255,255,255,0) 54%)' }} />
        <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <Crown />
              <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 52, letterSpacing: '-0.02em', background: SILVER, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>EPIC</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Img src={staticFile('logos/sodex.svg')} style={{ width: 38, height: 38 }} />
              <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 31, letterSpacing: '-0.03em', color: WHITE }}>SoDEX</span>
            </div>
          </div>
          <div style={{ marginTop: 'auto', fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: 'rgba(233,236,240,0.62)' }}>MY WEEK {week} SOPOINTS</div>
          <div style={{ marginTop: 6, display: 'flex', alignItems: 'baseline', gap: 16 }}>
            <span style={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 112, lineHeight: 1, letterSpacing: '-0.05em', color: WHITE }}>+{pts}</span>
            <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 20, letterSpacing: '0.14em', color: 'rgba(233,236,240,0.62)' }}>SOPOINTS</span>
          </div>
          <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 10 }}>
            <Mark size={26} />
            <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 17, letterSpacing: '0.14em', color: 'rgba(233,236,240,0.62)' }}>EARNED BY VALUEDESK BOTS</span>
          </div>
        </div>
      </div>
    </div>
  </AbsoluteFill>
);
export const XSoPoints: React.FC = () => <SoPointsWeek week={10} pts="1,756" />;
/** Week 11 (owner 2026-11-20): 2,320 SoPoints from ValueDesk bots, Epic tier; the owner's figure. */
export const XSoPointsW11: React.FC = () => <SoPointsWeek week={11} pts="2,320" />;
/**
 * Week 12 (owner 2026-11-27): 1,846 SoPoints, the owner's figure. Weekend cost = what our bots actually paid (owner: "0.1 bp fee and
 * actual cost users had"): every fill logged by the executors (server 2 + VIP box), Sat/Sun UTC 11-07, 11-08, 11-21, 11-22,
 * 2,612 fills, $33.4k. Fees: SoDEX maker 1.2 / taker 4.0 bp + 0.1 bp bot fee (= recorded fees on the VIP box, 1.301 bp).
 * Trading: real PnL per bot per UTC day from its fills, open inventory valued at its own fill prices (+0.03 bp loss).
 * 1.30 + 0.03 = 1.33 bp; weekdays 2.20 bp ($977k). 11-07/08 fills predate the maker flag: post-only mm orders.
 */
export const XSoPointsW12: React.FC = () => <SoPointsWeek week={12} pts="1,846" cost={{ bp: "1.33", foot: "*Actual results of every weekend fill of our bots (2,612 fills, $33.4k): SoDEX fee + 0.1 bp bot fee + their trading PnL. Weekdays: 2.20 bp." }} />;

/* ------------------------------------------------------------------------------------------------------------------ */
/**
 * 2026-11-19 phone posts (owner: "one shows our mobile rework, another the optimization"). Screens are the phone pass's
 * own captures (desk/screenshots/phone-2026-11-18/after-phase2, 375x812 at 2x, dark), copied to deps public/phone.
 * Figures from docs/PHONE.md on claude/phone-optimization-40f0cf; every pair is the conservative end of its range
 * (before = its fastest run, after = its slowest).
 */
/** A phone frame scaled to its screen: bezel and corners grow with the width (fixed ones broke small phones). */
const Phone: React.FC<{ src: string; w: number; style?: React.CSSProperties; glow?: boolean }> = ({ src, w, style, glow }) => {
  const h = Math.round((w * 1624) / 750);
  const pad = Math.max(5, Math.round(w * 0.032));
  const r = Math.round(w * 0.115);
  return (
    <div style={{ position: 'absolute', width: w + pad * 2, height: h + pad * 2, padding: pad, boxSizing: 'border-box', borderRadius: r + pad, background: 'linear-gradient(160deg, #2a2a2a, #121212 60%, #1d1d1d)', boxShadow: `0 0 0 1px rgba(255,255,255,0.14), 0 ${Math.round(w * 0.18)}px ${Math.round(w * 0.4)}px rgba(0,0,0,0.8)${glow ? ', 0 0 90px rgba(0,180,129,0.22)' : ''}`, ...style }}>
      <Img src={staticFile(src)} style={{ width: w, height: h, borderRadius: r, display: 'block' }} />
    </div>
  );
};

const LivePill: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 16px', borderRadius: 999, background: 'rgba(0,180,129,0.13)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.35)' }}>
    <span style={{ width: 11, height: 11, borderRadius: 99, background: SIGNAL, boxShadow: '0 0 0 5px rgba(0,180,129,0.22), 0 0 14px rgba(0,180,129,0.9)' }} />
    <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: SIGNAL }}>{text}</span>
  </div>
);

/** Post image, 1600x900: the phone rework. Four whole screens, none cut by the frame. */
export const XPhoneRework: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[2, 1, 3], [12, 16, 2], [31, 1, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(700px 520px at 1150px 470px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
    <Phone src="phone/connect-phone-dark.png" w={240} style={{ left: 718, top: 222 }} />
    <Phone src="phone/trade-phone-dark.png" w={272} style={{ left: 990, top: 150 }} glow />
    <Phone src="phone/bots-new-phone-dark.png" w={240} style={{ left: 1298, top: 222 }} />
    <div style={{ position: 'absolute', left: 120, top: 190, width: 560 }}>
      <Lockup height={48} rule />
      <div style={{ marginTop: 54 }}><LivePill text="NEW ON PHONES" /></div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 84, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Built for<br /><span style={{ color: SIGNAL }}>your phone.</span>
      </div>
      <div style={{ marginTop: 34, display: 'grid', rowGap: 14 }}>
        {['Made for one hand', 'Connect in a tap', 'More room for the chart', 'Fast on any connection'].map((t) => (
          <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 14, fontFamily: FONT_TEXT, fontSize: 25, color: MUTED, whiteSpace: 'nowrap' }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: SIGNAL }} />{t}
          </div>
        ))}
      </div>
      <div style={{ marginTop: 40, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</div>
    </div>
  </AbsoluteFill>
);

const SPEED: Array<{ label: string; before: number; after: number; unit: string; fmt: (v: number) => string }> = [
  { label: 'First screen, /trade', before: 7.7, after: 1.4, unit: 's', fmt: (v) => v.toFixed(1) },
  { label: 'Tap to Trade, chart drawn', before: 979, after: 241, unit: 'ms', fmt: (v) => String(Math.round(v)) },
  { label: 'Switch to Trade, data on screen', before: 2.2, after: 1.4, unit: 's', fmt: (v) => v.toFixed(1) },
  { label: 'Leaderboard data, first visit', before: 8.3, after: 4.6, unit: 's', fmt: (v) => v.toFixed(1) },
  { label: 'Tap to tab lit', before: 80, after: 17, unit: 'ms', fmt: (v) => String(Math.round(v)) },
];

/** Post image, 1600x900: the phone speed pass, measured on Chrome's Slow 4G preset. */
export const XPhoneSpeed: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[2, 15, 3], [28, 1, 2], [31, 14, 1, true]]} />
    <div style={{ position: 'absolute', left: 120, top: 150, width: 600 }}>
      <Lockup height={48} rule />
      <div style={{ marginTop: 54 }}><LivePill text="ON A SLOW PHONE" /></div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 84, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        5x faster<br /><span style={{ color: SIGNAL }}>first screen.</span>
      </div>
      <div style={{ marginTop: 40, display: 'flex', alignItems: 'baseline', gap: 22, fontFamily: FONT_NUM, whiteSpace: 'nowrap' }}>
        <span style={{ fontSize: 108, fontWeight: 600, color: WHITE }}>1.4 s</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 30, color: FAINT }}>was 7.7 s</span>
      </div>
      <div style={{ marginTop: 10, fontFamily: FONT_TEXT, fontSize: 22, color: MUTED }}>Data before the first screen: 1,003 KB → 11 KB</div>
    </div>
    <div style={{ position: 'absolute', left: 820, top: 150, width: 660, padding: '34px 40px 30px', boxSizing: 'border-box', borderRadius: 24, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 40px 100px rgba(0,0,0,0.7)' }}>
      <div style={{ display: 'flex', gap: 26, fontFamily: FONT_TEXT, fontSize: 18, color: MUTED, marginBottom: 26 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}><span style={{ width: 12, height: 12, borderRadius: 99, background: '#4a4a4a' }} />Before</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}><span style={{ width: 12, height: 12, borderRadius: 99, background: SIGNAL }} />Now</span>
      </div>
      {SPEED.map((r) => (
        <div key={r.label} style={{ marginBottom: 26 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontFamily: FONT_TEXT, fontSize: 21, color: WHITE, marginBottom: 10 }}>
            <span>{r.label}</span>
            <span style={{ fontFamily: FONT_NUM, fontSize: 21, color: MUTED }}>{r.fmt(r.before)} → <span style={{ color: SIGNAL, fontWeight: 600 }}>{r.fmt(r.after)} {r.unit}</span></span>
          </div>
          <div style={{ display: 'grid', rowGap: 5 }}>
            <div style={{ height: 9, width: '100%', borderRadius: 9, background: '#3a3a3a' }} />
            <div style={{ height: 9, width: `${(r.after / r.before) * 100}%`, borderRadius: 9, background: SIGNAL }} />
          </div>
        </div>
      ))}
      <div style={{ marginTop: 6, fontFamily: FONT_TEXT, fontSize: 15, lineHeight: 1.45, color: FAINT }}>
        Chrome&apos;s Slow 4G preset, 4x CPU slowdown, 375×812 phone, cold cache.<br />Each pair: the fastest old run against the slowest new one.
      </div>
    </div>
    <div style={{ position: 'absolute', left: 120, bottom: 70, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</div>
  </AbsoluteFill>
);

/* ------------------------------------------------------------------------------------------------------------------ */
/**
 * 2026-11-19 spot bots launch (live since v0.2.238) and the three-updates post (spot bots, phone rework, phone speed).
 * Markets panel captured from production by capture/spotPanels.mts. "~2.5x SoPoints per $" is the owner's figure; our own
 * fit of week lists puts spot's weight at 1.85-4x futures (memory sopoints-formula), so it is marked as an estimate.
 */
export const XBotsSpot: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[2, 1, 3], [13, 16, 2], [31, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(680px 500px at 1170px 450px, rgba(0,180,129,0.16) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 790, top: 120, width: 760, height: 660, perspective: 2200 }}>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: 'rotateY(-12deg) rotateX(5deg) rotateZ(-1.5deg)' }}>
        <Img src={staticFile('panels/spot-markets.jpg')} style={{ position: 'absolute', left: 0, top: 0, width: 740, height: 634, borderRadius: 18, boxShadow: '0 0 0 1.5px rgba(0,180,129,0.4), 0 50px 120px rgba(0,0,0,0.85), 0 0 80px rgba(0,180,129,0.15)' }} />
      </div>
    </div>
    <div style={{ position: 'absolute', left: 120, top: 120, width: 640 }}>
      <Lockup height={48} rule />
      <div style={{ marginTop: 50 }}><LivePill text="NOW LIVE" /></div>
      <div style={{ marginTop: 24, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 86, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Bots, now<br /><span style={{ color: SIGNAL }}>on spot.</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_TEXT, fontSize: 26, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
        Market makers and grids on SoDEX spot,<br />in your own account.
      </div>
      <div style={{ marginTop: 36, display: 'inline-flex', alignItems: 'center', gap: 24, padding: '20px 30px 20px 26px', borderRadius: 20, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 30px 80px rgba(0,0,0,0.6)' }}>
        <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 78, lineHeight: 1, color: SIGNAL, letterSpacing: '-0.02em' }}>~2.5x</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 23, lineHeight: 1.3, color: WHITE, whiteSpace: 'nowrap' }}>SoPoints per dollar<br /><span style={{ color: MUTED }}>of volume vs futures*</span></span>
      </div>
      <div style={{ marginTop: 16, fontFamily: FONT_TEXT, fontSize: 16, color: FAINT, whiteSpace: 'nowrap' }}>*Our estimate from SoPoints week lists. SoDEX doesn&apos;t publish the formula.</div>
    </div>
    <div style={{ position: 'absolute', left: 120, bottom: 64, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</div>
  </AbsoluteFill>
);

const UpdateCard: React.FC<{ left: number; tag: string; title: string; line: string; children: React.ReactNode }> = ({ left, tag, title, line, children }) => (
  <div style={{ position: 'absolute', left, top: 300, width: 430, height: 520, boxSizing: 'border-box', borderRadius: 26, background: 'linear-gradient(170deg, #1a1a1a, #101010 75%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 40px 100px rgba(0,0,0,0.7)', overflow: 'hidden' }}>
    <div style={{ height: 340, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'radial-gradient(300px 220px at 50% 60%, rgba(0,180,129,0.13), rgba(0,180,129,0))' }}>{children}</div>
    <div style={{ padding: '22px 32px 0' }}>
      <div style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 16, letterSpacing: '0.16em', color: SIGNAL }}>{tag}</div>
      <div style={{ marginTop: 10, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 40, letterSpacing: '-0.03em', color: WHITE, whiteSpace: 'nowrap' }}>{title}</div>
      <div style={{ marginTop: 8, fontFamily: FONT_TEXT, fontSize: 21, color: MUTED, whiteSpace: 'nowrap' }}>{line}</div>
    </div>
  </div>
);

/** Post image, 1600x900: the three updates of 2026-11-19 together. */
export const XThreeUpdates: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[2, 1, 3], [29, 2, 2], [31, 6, 1, true]]} />
    <div style={{ position: 'absolute', left: 120, top: 92, right: 120, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
      <div>
        <Lockup height={40} rule />
        <div style={{ marginTop: 34, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 76, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
          Three updates, <span style={{ color: SIGNAL }}>live now.</span>
        </div>
      </div>
      <div style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED, paddingBottom: 10 }}>{URL}</div>
    </div>
    <UpdateCard left={120} tag="01  BOTS" title="Bots on spot" line="~2.5x SoPoints per $ vs futures*">
      <Img src={staticFile('panels/spot-markets.jpg')} style={{ width: 360, height: 308, borderRadius: 12, boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 24px 60px rgba(0,0,0,0.7)' }} />
    </UpdateCard>
    <UpdateCard left={585} tag="02  PHONE" title="Built for your phone" line="Made for one hand, connect in a tap">
      <div style={{ position: 'relative', width: 128 + 10, height: Math.round((128 * 1624) / 750) + 10 }}>
        <Phone src="phone/trade-phone-dark.png" w={128} style={{ left: 0, top: 0 }} />
      </div>
    </UpdateCard>
    <UpdateCard left={1050} tag="03  SPEED" title="5x faster on phones" line="First screen on slow 4G">
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 120, lineHeight: 1, color: WHITE }}>1.4 s</div>
        <div style={{ marginTop: 12, fontFamily: FONT_TEXT, fontSize: 28, color: FAINT }}>was 7.7 s</div>
        <div style={{ marginTop: 30, width: 300, display: 'grid', rowGap: 7 }}>
          <div style={{ height: 10, borderRadius: 10, background: '#3a3a3a' }} />
          <div style={{ height: 10, width: `${(1.4 / 7.7) * 100}%`, borderRadius: 10, background: SIGNAL }} />
        </div>
      </div>
    </UpdateCard>
    <div style={{ position: 'absolute', left: 120, bottom: 34, fontFamily: FONT_TEXT, fontSize: 15, color: FAINT }}>
      *Our estimate from SoPoints week lists; SoDEX doesn&apos;t publish the formula. Speed: Chrome Slow 4G preset, 4x CPU slowdown, cold cache.
    </div>
  </AbsoluteFill>
);

const Tag: React.FC<{ n: string; t: string }> = ({ n, t }) => (
  <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 16, letterSpacing: '0.16em', color: SIGNAL }}>{n}&nbsp;&nbsp;{t}</span>
);
const FOOT = "*Our estimate from SoPoints week lists; SoDEX doesn't publish the formula. Speed: Chrome Slow 4G preset, 4x CPU slowdown, cold cache.";

/** Variation B, a stage: no boxes, the three things themselves in a row under one headline, a label under each. */
export const XThreeUpdatesStage: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[2, 2, 3], [29, 1, 2], [31, 5, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(900px 420px at 800px 520px, rgba(0,180,129,0.13) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 0, right: 0, top: 70, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Lockup height={38} rule />
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 72, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Three updates, <span style={{ color: SIGNAL }}>live now.</span>
      </div>
    </div>
    {/* 01 spot panel, tilted toward the middle */}
    <div style={{ position: 'absolute', left: 90, top: 290, width: 470, height: 410, perspective: 1800 }}>
      <Img src={staticFile('panels/spot-markets.jpg')} style={{ position: 'absolute', left: 0, top: 20, width: 440, height: 377, borderRadius: 14, transform: 'rotateY(16deg) rotateX(3deg)', boxShadow: '0 0 0 1.5px rgba(0,180,129,0.35), 0 40px 100px rgba(0,0,0,0.8)' }} />
    </div>
    {/* 02 phone, centre */}
    <Phone src="phone/trade-phone-dark.png" w={196} style={{ left: 800 - 110, top: 262 }} glow />
    {/* 03 speed */}
    <div style={{ position: 'absolute', left: 1060, top: 330, width: 450, textAlign: 'center' }}>
      <div style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 136, lineHeight: 1, color: WHITE }}>1.4 s</div>
      <div style={{ marginTop: 10, fontFamily: FONT_TEXT, fontSize: 30, color: FAINT }}>was 7.7 s</div>
      <div style={{ margin: '30px auto 0', width: 320, display: 'grid', rowGap: 7 }}>
        <div style={{ height: 10, borderRadius: 10, background: '#3a3a3a' }} />
        <div style={{ height: 10, width: `${(1.4 / 7.7) * 100}%`, borderRadius: 10, background: SIGNAL }} />
      </div>
    </div>
    {[{ x: 90, n: '01', t: 'BOTS', h: 'Bots on spot', l: '~2.5x SoPoints per $ vs futures*' }, { x: 585, n: '02', t: 'PHONE', h: 'Built for your phone', l: 'One hand, connect in a tap' }, { x: 1060, n: '03', t: 'SPEED', h: '5x faster on phones', l: 'First screen on slow 4G' }].map((c) => (
      <div key={c.n} style={{ position: 'absolute', left: c.x, top: 730, width: 450, textAlign: 'center' }}>
        <Tag n={c.n} t={c.t} />
        <div style={{ marginTop: 8, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 34, letterSpacing: '-0.03em', color: WHITE }}>{c.h}</div>
        <div style={{ marginTop: 4, fontFamily: FONT_TEXT, fontSize: 19, color: MUTED }}>{c.l}</div>
      </div>
    ))}
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 22, textAlign: 'center', fontFamily: FONT_TEXT, fontSize: 14, color: FAINT }}>{FOOT}</div>
  </AbsoluteFill>
);

/** Variation C, a list: the three as numbered rows on the left, the phone and the spot panel on the right. */
export const XThreeUpdatesList: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[2, 1, 3], [14, 16, 2], [31, 2, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(680px 520px at 1200px 470px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 780, top: 200, width: 430, height: 420, perspective: 1800 }}>
      <Img src={staticFile('panels/spot-markets.jpg')} style={{ position: 'absolute', left: 0, top: 40, width: 400, height: 343, borderRadius: 14, transform: 'rotateY(-14deg) rotateX(4deg)', boxShadow: '0 0 0 1.5px rgba(0,180,129,0.35), 0 40px 100px rgba(0,0,0,0.8)' }} />
    </div>
    <Phone src="phone/trade-phone-dark.png" w={236} style={{ left: 1260, top: 175 }} glow />
    <div style={{ position: 'absolute', left: 860, top: 640, padding: '14px 22px', borderRadius: 16, background: 'linear-gradient(170deg, #1d1d1d, #121212)', boxShadow: '0 0 0 1px rgba(0,180,129,0.4), 0 30px 70px rgba(0,0,0,0.8)', display: 'flex', alignItems: 'baseline', gap: 12, whiteSpace: 'nowrap' }}>
      <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 44, color: WHITE }}>1.4 s</span>
      <span style={{ fontFamily: FONT_TEXT, fontSize: 19, color: FAINT }}>was 7.7 s</span>
    </div>
    <div style={{ position: 'absolute', left: 120, top: 110, width: 700 }}>
      <Lockup height={44} rule />
      <div style={{ marginTop: 40, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 80, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Three updates,<br /><span style={{ color: SIGNAL }}>live now.</span>
      </div>
      <div style={{ marginTop: 46, display: 'grid', rowGap: 30 }}>
        {[['01', 'Bots on spot', '~2.5x SoPoints per $ vs futures*'], ['02', 'Built for your phone', 'Made for one hand, connect in a tap'], ['03', '5x faster on phones', 'First screen in 1.4 s on slow 4G']].map(([n, h, l]) => (
          <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
            <span style={{ width: 58, height: 58, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,180,129,0.13)', boxShadow: 'inset 0 0 0 1px rgba(0,180,129,0.4)', fontFamily: FONT_NUM, fontWeight: 600, fontSize: 22, color: SIGNAL }}>{n}</span>
            <div>
              <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 36, letterSpacing: '-0.03em', color: WHITE, whiteSpace: 'nowrap' }}>{h}</div>
              <div style={{ marginTop: 2, fontFamily: FONT_TEXT, fontSize: 21, color: MUTED, whiteSpace: 'nowrap' }}>{l}</div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 44, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</div>
    </div>
    <div style={{ position: 'absolute', left: 120, bottom: 26, fontFamily: FONT_TEXT, fontSize: 14, color: FAINT }}>{FOOT}</div>
  </AbsoluteFill>
);

/* ------------------------------------------------------------------------------------------------------------------ */
/**
 * 2026-11-28 post: deposits from Base (live v0.2.267, 2026-11-27), next to ValueChain. The card mirrors the deposit
 * sheet's first option ("From your wallet", Network picker ValueChain / Base) and its Base coins (memory
 * sodex-flash-deposit: USDC, SOSO, MAG7.ssi, sMAG7.ssi, DEFI.ssi, MEME.ssi, USSI; min 5 USDC; no deposit address).
 */
const BASE_BLUE = '#0052FF';
const CHAIN_ROW: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 18, padding: '18px 22px', borderRadius: 16, fontFamily: FONT_TEXT, fontSize: 26, color: WHITE };
const BASE_COINS: Array<[string, string | null]> = [['USDC', 'USDC.png'], ['SOSO', 'soso.png'], ['MAG7.ssi', 'mag7.ssi.svg'], ['sMAG7.ssi', null], ['DEFI.ssi', 'defi.ssi.svg'], ['MEME.ssi', 'meme.ssi.svg'], ['USSI', 'ussi.svg']];
export const XBaseDeposit: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} at={[[2, 1, 3], [13, 16, 2], [31, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(640px 480px at 1170px 450px, rgba(0,82,255,0.16) 0%, rgba(0,82,255,0) 100%)' }} />
    <div style={{ position: 'absolute', left: 120, top: 120, width: 660 }}>
      <Lockup height={48} rule />
      <div style={{ marginTop: 50 }}><LivePill text="NOW LIVE" /></div>
      <div style={{ marginTop: 24, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 92, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Deposit straight<br />from <span style={{ color: SIGNAL }}>Base.</span>
      </div>
      <div style={{ marginTop: 28, fontFamily: FONT_TEXT, fontSize: 27, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
        Now next to ValueChain. Bridge and deposit<br />from your own wallet, no deposit address.
      </div>
    </div>
    <div style={{ position: 'absolute', left: 850, top: 128, width: 630, padding: '34px 36px 32px', boxSizing: 'border-box', borderRadius: 26, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 40px 100px rgba(0,0,0,0.7)' }}>
      <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 34, letterSpacing: '-0.02em', color: WHITE }}>From your wallet</div>
      <div style={{ marginTop: 26, fontFamily: FONT_TEXT, fontSize: 18, color: FAINT, letterSpacing: '0.04em' }}>Network</div>
      <div style={{ marginTop: 12, display: 'grid', rowGap: 12 }}>
        <div style={{ ...CHAIN_ROW, background: 'rgba(255,255,255,0.035)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)' }}>
          <Img src={staticFile('logos/chains/ValueChain.svg')} style={{ width: 44, height: 44 }} />
          <span>ValueChain</span>
          <span style={{ marginLeft: 'auto', fontSize: 19, color: FAINT }}>As before</span>
        </div>
        <div style={{ ...CHAIN_ROW, background: 'rgba(0,82,255,0.12)', boxShadow: 'inset 0 0 0 1.5px rgba(80,130,255,0.75), 0 0 40px rgba(0,82,255,0.25)' }}>
          <span style={{ width: 44, height: 44, borderRadius: 99, background: BASE_BLUE, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Img src={staticFile('logos/chains/base.svg')} style={{ width: 26, height: 26 }} />
          </span>
          <span style={{ fontWeight: 600 }}>Base</span>
          <span style={{ marginLeft: 'auto' }}><Pill text="NEW" size={17} style={{ fontWeight: 600, letterSpacing: "0.12em", color: SIGNAL, background: "rgba(0,180,129,0.14)" }} /></span>
        </div>
      </div>
      <div style={{ marginTop: 28, fontFamily: FONT_TEXT, fontSize: 18, color: FAINT, letterSpacing: '0.04em' }}>Coins from Base</div>
      <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {BASE_COINS.map(([name, logo]) => (
          <span key={name} style={{ display: 'inline-flex', alignItems: 'center', gap: 9, padding: logo ? '8px 15px 8px 9px' : '8px 15px', borderRadius: 999, background: 'rgba(255,255,255,0.05)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)', fontFamily: FONT_TEXT, fontSize: 19, color: WHITE }}>
            {logo ? <Img src={staticFile(`logos/chains/${logo}`)} style={{ width: 26, height: 26, borderRadius: 99 }} /> : null}
            {name}
          </span>
        ))}
      </div>
      <div style={{ marginTop: 28, paddingTop: 22, borderTop: '1px dashed rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 21, color: MUTED }}>
        <span>Into your SoDEX account in one step</span>
        <span style={{ fontFamily: FONT_NUM, color: WHITE }}>min 5 USDC</span>
      </div>
    </div>
    <div style={{ position: 'absolute', left: 120, bottom: 64, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>{URL}</div>
  </AbsoluteFill>
);

/* ------------------------------------------------------------------------------------------------------------------ */
/**
 * 2026-11-28 post: weekends are the cheapest time for SoPoints, spot earns more, and the new SoPoints page.
 * Weekend 1.33 bp / weekdays 2.20 bp = our bots' actual results (see XSoPointsW12: every fill Sat/Sun UTC 11-07, 11-08,
 * 11-21, 11-22, 2,612 fills, $33.4k, SoDEX fee + 0.1 bp bot fee + trading PnL; weekdays $977k). Spot ~3x = the server
 * model's spot weight (memory sopoints-formula: score = futures + 3·spot + ...; Season 1 fit 2.5, Layer 1 3-4).
 * Panels: /points in localhost sample mode (capture/sopoints2.mts look, 2026-11-28): wallet figures DEMO.
 */
export const XWeekendSpot: React.FC = () => {
  const card: React.CSSProperties = { borderRadius: 26, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 40px 100px rgba(0,0,0,0.7)' };
  const label: React.CSSProperties = { fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 17, letterSpacing: '0.14em', color: MUTED };
  const rows = [
    { k: 'Weekends', v: 1.33, c: SIGNAL, t: WHITE },
    { k: 'Weekdays', v: 2.2, c: 'rgba(255,255,255,0.22)', t: MUTED },
  ];
  return (
    <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
      <Ground />
      <Dots cell={50} />
      <Glints cell={50} at={[[2, 1, 3], [14, 16, 2], [31, 15, 1, true]]} />
      <AbsoluteFill style={{ background: 'radial-gradient(700px 520px at 1150px 400px, rgba(0,180,129,0.14) 0%, rgba(0,180,129,0) 100%)' }} />
      <div style={{ position: 'absolute', left: 120, top: 112, width: 640 }}>
        <Lockup height={48} rule />
        <div style={{ marginTop: 56 }}><LivePill text="WEEKEND MODE" /></div>
        <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 82, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
          Weekends are<br />the <span style={{ color: SIGNAL }}>cheapest</span><br />time to trade.
        </div>
        <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 25, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
          Same bot, same volume,<br />40% lower cost on Saturday and Sunday.
        </div>
      </div>
      <div style={{ position: 'absolute', left: 860, top: 200, width: 620 }}>
        <div style={{ ...card, padding: '30px 36px 34px' }}>
          <div style={label}>OUR BOTS&apos; COST PER TRADE</div>
          <div style={{ marginTop: 26, display: 'flex', flexDirection: 'column', gap: 24 }}>
            {rows.map((r) => (
              <div key={r.k}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: r.t }}>{r.k}</span>
                  <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 64, lineHeight: 1, color: r.k === 'Weekends' ? SIGNAL : WHITE, letterSpacing: '-0.02em' }}>{r.v.toFixed(2)}<span style={{ fontSize: 28, color: MUTED, marginLeft: 8 }}>bp</span></span>
                </div>
                <div style={{ marginTop: 12, height: 14, borderRadius: 999, background: 'rgba(255,255,255,0.06)' }}>
                  <div style={{ width: `${(r.v / 2.2) * 100}%`, height: '100%', borderRadius: 999, background: r.c, boxShadow: r.k === 'Weekends' ? '0 0 24px rgba(0,180,129,0.45)' : 'none' }} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ ...card, marginTop: 18, padding: '24px 36px 26px', display: 'flex', alignItems: 'center', gap: 28 }}>
          <div style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 66, lineHeight: 1, color: SIGNAL, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>≈159</div>
          <div style={{ fontFamily: FONT_TEXT, fontSize: 21, lineHeight: 1.35, color: WHITE, whiteSpace: 'nowrap' }}>
            SoPoints for a $10 weekend bot<br /><span style={{ color: MUTED }}>$78.7K volume · spot counts ~3x</span>
          </div>
        </div>
      </div>
      <div style={{ position: 'absolute', left: 120, bottom: 84, fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>valuedesk.so/bots</div>
    </AbsoluteFill>
  );
};

/**
 * Post image, 1600x900: Blind Boxes launch (2026-11-29). Same house style as the SoPoints launch: on the right
 * the top of the live page (the dark 1440 capture in public/stills/blindbox-page.jpg) with the merge-math
 * element (launch/blindbox.tsx) in front of it, in the same 3D perspective. The line, the $10,000 and the
 * merge values are the page's own.
 */
const BB_SHOT = { w: 1440, h: 2646 };
/** The accent for this picture (owner 2026-11-29, back to Signal after a blue pass): glow, pill, headline, the front card's frame. */
const BB_BLUE = SIGNAL;
const BB_GLOW = '0,180,129';

/** A crop of the page capture as a floating panel. (x, y, w, h) are source pixels; width is the panel's. */
const BbPanel: React.FC<{ x: number; y: number; w: number; h: number; width: number; style?: React.CSSProperties }> = ({ x, y, w, h, width, style }) => {
  const s = width / w;
  return (
    <div style={{ position: 'absolute', width, height: h * s, borderRadius: 16, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,0.12), 0 40px 100px rgba(0,0,0,0.7)', ...style }}>
      <Img src={staticFile('stills/blindbox-page.jpg')} style={{ position: 'absolute', left: -x * s, top: -y * s, width: BB_SHOT.w * s, height: BB_SHOT.h * s }} />
    </div>
  );
};

export const XBlindBoxes: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} color={BB_BLUE} at={[[3, 1, 3], [14, 16, 2], [29, 15, 1, true]]} />
    <AbsoluteFill style={{ background: `radial-gradient(660px 500px at 1180px 450px, rgba(${BB_GLOW},0.16) 0%, rgba(${BB_GLOW},0) 100%)` }} />
    <div style={{ position: 'absolute', left: 810, top: 105, width: 740, height: 690, perspective: 2200 }}>
      <div style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: 'rotateY(-12deg) rotateX(5deg) rotateZ(-1.5deg)' }}>
        <BbPanel x={159} y={55} w={1180} h={435} width={740} style={{ left: 0, top: 30 }} />
        <div style={{ position: 'absolute', left: 20, top: 300, width: 690, height: 300, display: 'flex', flexDirection: 'column', padding: '14px 0', borderRadius: 20, background: 'rgba(11,11,11,0.9)', boxShadow: `0 0 0 1.5px rgba(${BB_GLOW},0.55), 0 50px 120px rgba(0,0,0,0.85), 0 0 90px rgba(${BB_GLOW},0.22)` }}>
          <MergeMath compact />
        </div>
      </div>
    </div>
    <div style={{ position: 'absolute', left: 175, top: 160, width: 640 }}>
      <Lockup height={52} rule point={BB_BLUE} />
      <div style={{ marginTop: 56, display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 16px', borderRadius: 999, background: `rgba(${BB_GLOW},0.13)`, boxShadow: `inset 0 0 0 1px rgba(${BB_GLOW},0.35)` }}>
        <span style={{ width: 11, height: 11, borderRadius: 99, background: BB_BLUE, boxShadow: `0 0 0 5px rgba(${BB_GLOW},0.22), 0 0 14px rgba(${BB_GLOW},0.9)` }} />
        <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 19, letterSpacing: '0.16em', color: BB_BLUE }}>NEW · BLIND BOXES</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 82, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Trade to win<br /><span style={{ color: BB_BLUE }}>Blind Boxes.</span>
      </div>
      <div style={{ marginTop: 30, fontFamily: FONT_TEXT, fontSize: 26, lineHeight: 1.4, color: MUTED, whiteSpace: 'nowrap' }}>
        Every $10,000 of effective volume wins 1 box.<br />Merge to upgrade, open on SoDEX.
      </div>
      <div style={{ marginTop: 40, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 24 }}>See the boxes</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 24, color: MUTED }}>valuedesk.so/blind-boxes</span>
      </div>
      <div style={{ marginTop: 34, display: 'flex', alignItems: 'center', gap: 12, fontFamily: FONT_TEXT, fontSize: 20, color: FAINT, whiteSpace: 'nowrap' }}>
        <Mark size={22} point={BB_BLUE} /><span>Tiers, merges and live opens, read on-chain.</span>
      </div>
    </div>
  </AbsoluteFill>
);

/* ------------------------------------------------------------------------------------------------------------------ */
/**
 * Launch post (1600x900): Telegram alerts via @ValueDeskAlertsbot — bots & hedges, copy trading & algos,
 * deposits & withdrawals, and ValueDesk / SoDEX announcements & maintenance.
 */
const TG_BLUE = '#2AABEE';
const TG_GLOW = '42,171,238';
const TG_AMBER = '#f2b84b';
const TG_RED = '#f0616d';

const TelegramPlane: React.FC<{ size?: number }> = ({ size = 24 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="#fff" style={{ display: 'block' }}>
    <path d="M20.665 3.717 2.935 10.554c-1.21.486-1.203 1.161-.222 1.462l4.552 1.42 10.532-6.645c.498-.303.953-.14.579.192l-8.533 7.701h-.002l.002.001-.314 4.692c.46 0 .663-.211.921-.46l2.211-2.15 4.599 3.397c.848.467 1.457.227 1.668-.785l3.019-14.228c.309-1.239-.473-1.8-1.282-1.434Z" />
  </svg>
);

const TG_USE_CASES: Array<{
  tag: string;
  tagColor: string;
  tagBg: string;
  dot: string;
  time: string;
  title: string;
  sub: string;
  highlight?: boolean;
}> = [
  {
    tag: 'Bots & Hedges',
    tagColor: TG_BLUE,
    tagBg: 'rgba(42,171,238,0.16)',
    dot: TG_BLUE,
    time: 'now',
    title: 'BTC Maker stopped · Loss limit hit',
    sub: 'Errors, stops, liquidations, key expiry (14d → 1h) & VIP moves',
    highlight: true,
  },
  {
    tag: 'Copy & Algos',
    tagColor: '#c9d1d9',
    tagBg: 'rgba(255,255,255,0.08)',
    dot: TG_BLUE,
    time: '2m',
    title: 'Copy alert · Leader closed ETH short',
    sub: 'Copy halts, delistings, and TWAP / VWAP / Chase fills',
  },
  {
    tag: 'Transfers',
    tagColor: SIGNAL,
    tagBg: 'rgba(0,180,129,0.16)',
    dot: SIGNAL,
    time: '8m',
    title: 'Deposit credited · +$5,000 USDC',
    sub: 'Instant deposit & withdrawal alerts with minimum amount filter',
  },
  {
    tag: 'Status & News',
    tagColor: TG_AMBER,
    tagBg: 'rgba(242,184,75,0.15)',
    dot: TG_RED,
    time: '1h',
    title: 'SoDEX upgrade scheduled · 02:00 UTC',
    sub: 'Live maintenance windows, new listings & ValueDesk updates',
  },
];

export const XTelegramAlerts: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground />
    <Dots cell={50} />
    <Glints cell={50} color={TG_BLUE} at={[[2, 1, 3], [14, 16, 2], [30, 15, 1, true]]} />
    <AbsoluteFill style={{ background: `radial-gradient(680px 540px at 1160px 440px, rgba(${TG_GLOW},0.19) 0%, rgba(${TG_GLOW},0) 100%)` }} />

    {/* Left column: ValueDesk brand lockup, announcement pill, headline, subtitle, CTA */}
    <div style={{ position: 'absolute', left: 120, top: 112, width: 620 }}>
      <Lockup height={50} rule point={TG_BLUE} />
      <div style={{ marginTop: 48, display: 'inline-flex', alignItems: 'center', gap: 12, padding: '9px 20px 9px 15px', borderRadius: 999, background: `rgba(${TG_GLOW},0.13)`, boxShadow: `inset 0 0 0 1px rgba(${TG_GLOW},0.38)` }}>
        <span style={{ width: 11, height: 11, borderRadius: 99, background: TG_BLUE, boxShadow: `0 0 0 5px rgba(${TG_GLOW},0.24), 0 0 14px rgba(${TG_GLOW},0.9)` }} />
        <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 18, letterSpacing: '0.16em', color: TG_BLUE }}>NEW · TELEGRAM ALERTS</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 82, lineHeight: 1.0, letterSpacing: '-0.045em', color: WHITE, whiteSpace: 'nowrap' }}>
        Every alert,<br />straight to<br /><span style={{ color: TG_BLUE }}>Telegram.</span>
      </div>
      <div style={{ marginTop: 26, fontFamily: FONT_TEXT, fontSize: 25, lineHeight: 1.42, color: MUTED, whiteSpace: 'nowrap' }}>
        Bots, copy trading, transfers, and SoDEX<br />maintenance — link once with a QR scan.
      </div>
      <div style={{ marginTop: 36, display: 'flex', alignItems: 'center', gap: 22 }}>
        <span style={{ padding: '14px 28px', borderRadius: 999, background: WHITE, color: INK, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 23 }}>Turn on alerts</span>
        <span style={{ fontFamily: FONT_TEXT, fontSize: 23, color: MUTED }}>{URL}</span>
      </div>
      <div style={{ marginTop: 32, display: 'flex', alignItems: 'center', gap: 11, fontFamily: FONT_TEXT, fontSize: 19, color: FAINT, whiteSpace: 'nowrap' }}>
        <Mark size={20} point={TG_BLUE} /><span>@ValueDeskAlertsbot · Quiet hours &amp; custom filters.</span>
      </div>
    </div>

    {/* Right column: angled frosted Telegram alerts showcase card */}
    <div style={{ position: 'absolute', left: 790, top: 76, width: 690, height: 748, perspective: 2200 }}>
      <div
        style={{
          position: 'relative',
          width: '100%',
          padding: '28px 30px 26px',
          boxSizing: 'border-box',
          borderRadius: 28,
          background: 'linear-gradient(168deg, rgba(28,34,39,0.96), rgba(14,16,18,0.98) 72%)',
          boxShadow: `0 0 0 1.2px rgba(${TG_GLOW},0.34), inset 0 1px 0 rgba(255,255,255,0.12), 0 46px 110px rgba(0,0,0,0.78), 0 0 80px rgba(${TG_GLOW},0.16)`,
          transform: 'rotateY(-9deg) rotateX(3deg) rotateZ(-0.8deg)',
        }}
      >
        {/* Bot header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 20, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ width: 46, height: 46, borderRadius: 14, background: `linear-gradient(155deg, #5cc4f7, ${TG_BLUE})`, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 8px 22px rgba(${TG_GLOW},0.38)` }}>
              <TelegramPlane size={23} />
            </div>
            <div>
              <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 24, letterSpacing: '-0.02em', color: WHITE }}>ValueDesk Alerts</div>
              <div style={{ fontFamily: FONT_NUM, fontSize: 16, color: TG_BLUE, marginTop: 2 }}>@ValueDeskAlertsbot</div>
            </div>
          </div>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', borderRadius: 999, background: `rgba(${TG_GLOW},0.15)`, boxShadow: `inset 0 0 0 1px rgba(${TG_GLOW},0.32)`, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 15, letterSpacing: '0.08em', color: TG_BLUE }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: TG_BLUE }} />
            CONNECTED
          </span>
        </div>

        {/* 4 real use-case notification rows */}
        <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {TG_USE_CASES.map((item) => (
            <div
              key={item.tag}
              style={{
                padding: '17px 20px',
                borderRadius: 18,
                background: item.highlight ? `rgba(${TG_GLOW},0.10)` : 'rgba(255,255,255,0.04)',
                boxShadow: item.highlight
                  ? `inset 0 0 0 1px rgba(${TG_GLOW},0.36)`
                  : 'inset 0 0 0 1px rgba(255,255,255,0.075)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 7 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '3px 11px', borderRadius: 999, background: item.tagBg, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 14, color: item.tagColor }}>
                  <span style={{ width: 7, height: 7, borderRadius: 99, background: item.dot }} />
                  {item.tag}
                </span>
                <span style={{ fontFamily: FONT_NUM, fontSize: 14, color: FAINT }}>{item.time}</span>
              </div>
              <div style={{ fontFamily: FONT_DISPLAY, fontWeight: 600, fontSize: 22, letterSpacing: '-0.02em', color: WHITE, lineHeight: 1.22 }}>
                {item.title}
              </div>
              <div style={{ fontFamily: FONT_TEXT, fontSize: 16, color: MUTED, marginTop: 5, lineHeight: 1.35 }}>
                {item.sub}
              </div>
            </div>
          ))}
        </div>

        {/* Card footer */}
        <div style={{ marginTop: 20, paddingTop: 18, borderTop: '1px dashed rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontFamily: FONT_TEXT, fontSize: 17 }}>
          <span style={{ color: MUTED }}>One-scan QR · Mute or customize anytime</span>
          <span style={{ fontFamily: FONT_NUM, fontWeight: 600, color: TG_BLUE }}>Free for all wallets</span>
        </div>
      </div>
    </div>
  </AbsoluteFill>
);
