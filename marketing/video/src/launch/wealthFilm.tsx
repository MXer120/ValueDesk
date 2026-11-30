/**
 * The Wealth page launch film's own scenes (2026-11-28): the title and the outro with the early-access ask, on the
 * SoPoints films' ground.
 */
import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { FONT_TEXT, MUTED, SIGNAL, WHITE } from './brand';
import { Lockup, Typed, tween } from './kit';
import { InkGround, Rise, SheenWord } from './sopointsFilm';

export const WlTitle: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill>
      <InkGround seed="wl-title" />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + (f / len) * 0.03})` }}>
        <div style={{ marginBottom: 30, minHeight: 44 }}><Typed text="The new page" start={4} cps={22} size={38} weight={500} color={MUTED} /></div>
        <Rise at={20}><SheenWord text="Wealth" at={20} len={len} size={196} /></Rise>
        <Rise at={50} style={{ marginTop: 34, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 38, color: MUTED }}>Stocks, yield and indexes, on-chain.</Rise>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const WlOutro: React.FC<{ len: number }> = ({ len }) => {
  const f = useCurrentFrame();
  const built = interpolate(f, [6, 50], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const wide = tween(f, 40, 84, 0, 1);
  const glow = 0.5 + 0.5 * Math.sin(f / 12);
  return (
    <AbsoluteFill>
      <InkGround seed="wl-end" />
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', transform: `scale(${1 + (f / len) * 0.03})` }}>
        <Lockup height={112} rule reveal={wide} built={built} />
        <Rise at={80} style={{ marginTop: 56, fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 40, color: WHITE, textAlign: 'center' }}>
          Creating your own index: early access for beta testers.
        </Rise>
        <Rise at={100} style={{ marginTop: 34, display: 'flex', alignItems: 'center', gap: 18 }}>
          <span style={{ padding: '14px 30px', borderRadius: 999, background: SIGNAL, fontFamily: FONT_TEXT, fontWeight: 600, fontSize: 36, color: '#04140f', boxShadow: `0 0 ${30 + 30 * glow}px rgba(0,180,129,${0.35 + 0.25 * glow})` }}>Apply for the beta</span>
          <span style={{ fontFamily: FONT_TEXT, fontWeight: 500, fontSize: 36, color: MUTED }}>valuedesk.so/wealth</span>
        </Rise>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
