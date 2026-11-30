/**
 * Post image, 1600x900: ValueDesk's bot fee tiers (2026-11). Same look as the SoPoints
 * posts — ink, dots, glints, the tilted glass card on the right (shared from sopointsFit).
 *
 * The numbers (commit 6cd89d10, owner 2026-11-23): the old ladder was 0.4 bp under $100k,
 * 0.3 bp from $100k, 0.2 bp from $1M, VIP 0.1 bp from $5M (14-day volume). Now: one tier,
 * 0.2 bp for everyone; VIP's fee is UNCHANGED at 0.1 bp — its threshold drops $5M → $1M,
 * or an assigned program. Lower for every wallet; a beta-list wallet is VIP for its first
 * 30 days either way (BETA_VIP_DAYS).
 */
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { DOWN, FAINT, FONT_NUM, FONT_TEXT, INK, MUTED, SIGNAL, WHITE } from './brand';
import { CardHead, Dots, Glints, Glass, Ground, Lead } from './sopointsFit';

/* Gold for VIP; the brand palette (brand.ts) has none. */
const GOLD = '#d9a441';

const Struck: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span style={{ position: 'relative', color: MUTED, whiteSpace: 'nowrap' }}>
    {children}
    <span style={{ position: 'absolute', left: -4, right: -4, top: '52%', height: 3, borderRadius: 2, background: DOWN, transform: 'rotate(-4deg)', opacity: 0.9 }} />
  </span>
);
const Arrow: React.FC = () => (
  <svg width={34} height={24} style={{ flex: 'none' }}>
    <path d="M4 12 H26 M18 4 L28 12 L18 20" fill="none" stroke={SIGNAL} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const XFeeTiers: React.FC = () => (
  <AbsoluteFill style={{ background: INK, overflow: 'hidden' }}>
    <Ground /><Dots />
    <Glints at={[[2, 1, 3], [13, 16, 2], [31, 15, 1, true]]} />
    <AbsoluteFill style={{ background: 'radial-gradient(640px 500px at 1170px 450px, rgba(0,180,129,0.15) 0%, rgba(0,180,129,0) 100%)' }} />
    <Lead top={150} badge="BOT FEES"
      headline={<>Bot fees,<br /><span style={{ color: SIGNAL }}>halved.</span></>}
      sub={<>Four tiers become two. Everyone pays 0.2 bp a fill —<br />half of yesterday&apos;s default. VIP&apos;s 0.1 bp is unchanged;<br />its bar drops from $5M to $1M of 14-day volume.</>} />
    <div style={{ position: 'absolute', left: 120, top: 650, display: 'inline-flex', alignItems: 'center', gap: 24, padding: '20px 30px 20px 26px', borderRadius: 20, background: 'linear-gradient(170deg, #1a1a1a, #111 70%)', boxShadow: '0 0 0 1px rgba(255,255,255,0.1), 0 30px 80px rgba(0,0,0,0.6)' }}>
      <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 78, lineHeight: 1, color: GOLD, letterSpacing: '-0.02em' }}>5×</span>
      <span style={{ fontFamily: FONT_TEXT, fontSize: 23, lineHeight: 1.3, color: WHITE, whiteSpace: 'nowrap' }}>easier VIP<br /><span style={{ color: MUTED }}>$5M → $1M of 14-day volume</span></span>
    </div>
    <div style={{ position: 'absolute', left: 872, top: 190 }}>
      <Glass width={620}>
        <CardHead label="Bot fee per fill, then and now" pill="Live" />
        <div style={{ marginTop: 26, display: 'grid', rowGap: 16 }}>
          {[
            { who: 'Any volume', was: '0.4 bp', now: '0.2 bp' },
            { who: 'From $100k', was: '0.3 bp', now: '0.2 bp' },
          ].map((r) => (
            <div key={r.who} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', borderRadius: 16, background: 'rgba(255,255,255,0.04)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08)' }}>
              <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 20, lineHeight: 1.3, color: WHITE }}>{r.who}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 26 }}><Struck>{r.was}</Struck></span>
                <Arrow />
                <span style={{ fontFamily: FONT_NUM, fontWeight: 700, fontSize: 38, lineHeight: 1, color: SIGNAL, letterSpacing: '-0.02em' }}>{r.now}</span>
              </span>
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', borderRadius: 16, background: 'rgba(217,164,65,0.10)', boxShadow: 'inset 0 0 0 1px rgba(217,164,65,0.5), 0 0 30px rgba(217,164,65,0.12)' }}>
            <span style={{ fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 20, lineHeight: 1.3, color: GOLD }}>VIP <span style={{ fontWeight: 400, fontSize: 16, color: MUTED }}>0.1 bp, unchanged</span></span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span style={{ fontFamily: FONT_NUM, fontWeight: 600, fontSize: 26 }}><Struck>$5M</Struck></span>
              <Arrow />
              <span style={{ fontFamily: FONT_NUM, fontWeight: 700, fontSize: 38, lineHeight: 1, color: GOLD, letterSpacing: '-0.02em', textShadow: '0 0 30px rgba(217,164,65,0.4)' }}>$1M</span>
            </span>
          </div>
          <div style={{ paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.09)', fontFamily: FONT_TEXT, fontSize: 16, lineHeight: 1.5, color: FAINT }}>
            Volumes are 14-day. VIP can also be assigned — and a beta-list wallet is VIP for its first 30 days, as before.
          </div>
        </div>
      </Glass>
    </div>
  </AbsoluteFill>
);
