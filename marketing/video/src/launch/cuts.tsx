/**
 * Three launch cuts. Each is a list of scenes on its own beat grid; audio/synth.mjs writes the music on
 * the same grid from the same numbers (cues.json), so every wipe and word lands on a beat.
 *
 *   signal  dark and fast: leans on the first reference (logo tile, block wipes, terminal)
 *   glass   white and told in words: leans on the second reference (heat through ribs, list and glow)
 *   flip    both, trading places: each feature is a flip between ink and paper
 */
import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { INK, PAPER, SIGNAL } from './brand';
import { BlockField, BlockWipe, Rect, Typed, WHOLE } from './kit';
import { AddressBar, BigWord, BloomWord, BotsScene, Counter, EndCard, FullHeat, Introducing, ListPanel, LogoOpen, Meet, PillWord, Roller, Say, Shot, TileSpec, Tiles } from './scenes';
import { Words } from './kit';
import { P } from './shots';
import cues from './cues.json';

type CueSet = { beatFrames: number; beats: number; wipes: Array<[number, 'ink' | 'paper']>; fields?: number[] };

const Beat: React.FC<{ b: number; at: number; len: number; children: (frames: number) => React.ReactNode }> = ({ b, at, len, children }) => {
  const from = Math.round(at * b);
  const frames = Math.round(len * b);
  return <Sequence from={from} durationInFrames={frames} layout="none"><AbsoluteFill>{children(frames)}</AbsoluteFill></Sequence>;
};

const Wipes: React.FC<{ c: CueSet }> = ({ c }) => (
  <>
    {c.wipes.map(([at, tone], i) => (
      <BlockWipe key={i} start={Math.round((at - 1) * c.beatFrames)} len={c.beatFrames} color={tone === 'ink' ? INK : PAPER} flick={tone === 'ink' ? PAPER : INK} seed={`w${i}`} open={false} />
    ))}
    {(c.fields ?? []).map((at, i) => <BlockField key={i} start={Math.round((at - 1) * c.beatFrames)} len={c.beatFrames * 2} seed={`f${i}`} />)}
  </>
);

/* ---- SIGNAL: 128.6 BPM, 28 frames a beat ---- */
export const SIGNAL_CUE = cues.signal as CueSet;
export const Signal: React.FC = () => {
  const b = SIGNAL_CUE.beatFrames;
  return (
    <AbsoluteFill style={{ background: INK }}>
      <Beat b={b} at={0} len={8}>{(n) => <LogoOpen len={n} />}</Beat>
      <Beat b={b} at={8} len={8}>{(n) => <Introducing len={n} />}</Beat>
      <Beat b={b} at={16} len={8}>{(n) => <Shot len={n} tone="ink" shot="trade" from={7.0} title="Trade on SoDEX." tag={['01', 'Trade']} />}</Beat>
      <Beat b={b} at={24} len={8}>{(n) => <Shot len={n} tone="ink" shot="heatmap" from={1.0} rect={P.heatmap.lqm} layout="side" title="See where liquidations sit." line="Every level on the chart, live and back in time." tag={['02', 'Liquidations']} />}</Beat>
      <Beat b={b} at={32} len={4}>{(n) => <Shot len={n} tone="ink" shot="liqmap" from={0.5} rect={P.liqmap.lqm} layout="side" title="Long and short." line="The map of who gets closed, and where." tag={['02', 'Liquidations']} />}</Beat>
      <Beat b={b} at={36} len={4}>{(n) => <Shot len={n} tone="ink" shot="hero" from={1} rect={P.hero.stage} layout="full" tag={['03', 'Copy']} />}</Beat>
      <Beat b={b} at={40} len={4}>{(n) => <Shot len={n} tone="ink" shot="copy" from={0.6} rect={P.copy.grid} title="Copy a trader, trade for trade." tag={['03', 'Copy']} />}</Beat>
      <Beat b={b} at={44} len={4}>{(n) => <Shot len={n} tone="ink" shot="setup" from={6.0} rect={P.setup.dialog} layout="side" title="Your rules." line="Size, leverage and limits, set by you." tag={['03', 'Copy']} />}</Beat>
      <Beat b={b} at={48} len={12}>{(n) => <Roller len={n} tone="ink" stepFrames={b} tag={['04', 'Advanced orders']} />}</Beat>
      <Beat b={b} at={60} len={4}>{(n) => <Shot len={n} tone="ink" shot="news" from={0.5} rect={P.news.nw} layout="side" title="The news, beside the chart." tag={['05', 'News']} />}</Beat>
      <Beat b={b} at={64} len={4}>{(n) => <Shot len={n} tone="ink" shot="custom" from={P.customAt} title="Build your own desk." tag={['06', 'Layouts']} />}</Beat>
      <Beat b={b} at={68} len={8}>{(n) => <BotsScene len={n} tone="ink" flipAt={b * 2} />}</Beat>
      <Beat b={b} at={76} len={12}>{(n) => <EndCard len={n} />}</Beat>
      <Wipes c={SIGNAL_CUE} />
    </AbsoluteFill>
  );
};

/* ---- GLASS: 112.5 BPM, 32 frames a beat ---- */
export const GLASS_CUE = cues.glass as CueSet;
const glassTiles: TileSpec[] = [
  { shot: 'heatmap', from: 2, rect: P.heatmap.lqm, x: 70, y: 70, w: 560 },
  { shot: 'trade', from: 2, rect: P.trade.book, x: 1560, y: 60, w: 280 },
  { shot: 'trade', from: 3, rect: P.trade.ticket, x: 1240, y: 70, w: 280 },
  { shot: 'liqmap', from: 1, rect: P.liqmap.lqm, x: 90, y: 590, w: 480 },
  { shot: 'news', from: 1, rect: P.news.nw, x: 700, y: 640, w: 240 },
  { shot: 'copy', from: 1, rect: P.copy.grid, x: 1040, y: 760, w: 790 },
];
export const Glass: React.FC = () => {
  const b = GLASS_CUE.beatFrames;
  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <Beat b={b} at={0} len={4}>{(n) => <BloomWord len={n} text="Liquidations." size={128} />}</Beat>
      <Beat b={b} at={4} len={4}>{(n) => <PillWord len={n} text="Wallets." />}</Beat>
      <Beat b={b} at={8} len={4}>{(n) => <FullHeat len={n}><Words text="Headlines." start={8} end={n} size={170} color="#fff" /></FullHeat>}</Beat>
      <Beat b={b} at={12} len={6}>{(n) => <Tiles len={n} tone="paper" tiles={glassTiles} text="They move the market." size={84} />}</Beat>
      <Beat b={b} at={18} len={3}>{(n) => <BigWord len={n} tone="paper" text="Now" size={420} />}</Beat>
      <Beat b={b} at={21} len={3}>{(n) => <Say len={n} tone="paper" text="all on one desk." size={116} />}</Beat>
      <Beat b={b} at={24} len={5}>{(n) => <Meet len={n} tone="paper" at={b * 2} />}</Beat>
      <Beat b={b} at={29} len={3}>{(n) => <AddressBar len={n} />}</Beat>
      <Beat b={b} at={32} len={24}>{(n) => (
        <ListPanel len={n} tone="paper" items={[
          { word: 'Trade', shot: 'trade', from: 7.0, frames: b * 6, line: 'Perps and spot on SoDEX, non-custodial.' },
          { word: 'Heatmaps', shot: 'heatmap', from: 1.0, rect: P.heatmap.lqm, frames: b * 6, line: 'Every level on the chart, live and back in time.' },
          { word: 'Copy', shot: 'copy', from: 0.6, rect: P.copy.grid, frames: b * 6, line: 'Copy a trader, trade for trade. Or trade against one.' },
          { word: 'News', shot: 'news', from: 0.5, rect: P.news.nw, frames: b * 6, line: 'Headlines and the calendar, beside the chart.' },
        ]} />
      )}</Beat>
      <Beat b={b} at={56} len={8}>{(n) => <Roller len={n} tone="paper" stepFrames={Math.round(b * 0.75)} />}</Beat>
      <Beat b={b} at={64} len={4}>{(n) => <Counter len={n} tone="paper" to={14} label="ways to work an order" />}</Beat>
      <Beat b={b} at={68} len={6}>{(n) => <Shot len={n} tone="paper" shot="custom" from={P.customAt} title="Your desk, your layout." halo />}</Beat>
      <Beat b={b} at={74} len={8}>{(n) => <BotsScene len={n} tone="paper" flipAt={b * 1.5} nightAt={b * 4} />}</Beat>
      <Beat b={b} at={82} len={10}>{(n) => <EndCard len={n} />}</Beat>
      <Wipes c={GLASS_CUE} />
    </AbsoluteFill>
  );
};

/* ---- FLIP: 120 BPM, 30 frames a beat ---- */
export const FLIP_CUE = cues.flip as CueSet;
export const Flip: React.FC = () => {
  const b = FLIP_CUE.beatFrames;
  return (
    <AbsoluteFill style={{ background: PAPER }}>
      <Beat b={b} at={0} len={6}>{(n) => <LogoOpen len={n} />}</Beat>
      <Beat b={b} at={6} len={6}>{(n) => <Introducing len={n} />}</Beat>
      <Beat b={b} at={12} len={2}>{(n) => <BigWord len={n} tone="ink" text="Trade" size={330} />}</Beat>
      <Beat b={b} at={14} len={6}>{(n) => <Shot len={n} tone="ink" shot="trade" from={7.0} />}</Beat>
      <Beat b={b} at={20} len={2}>{(n) => <BigWord len={n} tone="paper" text="Heat" size={380} />}</Beat>
      <Beat b={b} at={22} len={5}>{(n) => <Shot len={n} tone="paper" shot="heatmap" from={1.0} rect={P.heatmap.lqm} layout="side" title="See where liquidations sit." halo dots={false} />}</Beat>
      <Beat b={b} at={27} len={3}>{(n) => <Shot len={n} tone="paper" shot="liqmap" from={0.5} rect={P.liqmap.lqm} layout="side" title="Long and short." halo dots={false} />}</Beat>
      <Beat b={b} at={30} len={2}>{(n) => <BigWord len={n} tone="ink" text="Copy" size={360} />}</Beat>
      <Beat b={b} at={32} len={4}>{(n) => <Shot len={n} tone="ink" shot="hero" from={1} rect={P.hero.stage} layout="full" />}</Beat>
      <Beat b={b} at={36} len={4}>{(n) => <Shot len={n} tone="ink" shot="copy" from={0.6} rect={P.copy.grid} title="Or trade against one." />}</Beat>
      <Beat b={b} at={40} len={8}>{(n) => <Roller len={n} tone="paper" stepFrames={b} />}</Beat>
      <Beat b={b} at={48} len={4}>{(n) => <Shot len={n} tone="ink" shot="news" from={0.5} rect={P.news.nw} layout="side" title="The news, beside the chart." />}</Beat>
      <Beat b={b} at={52} len={4}>{(n) => <Shot len={n} tone="ink" shot="custom" from={P.customAt} title="Build your own desk." />}</Beat>
      <Beat b={b} at={56} len={8}>{(n) => <BotsScene len={n} tone="paper" flipAt={b * 2} />}</Beat>
      <Beat b={b} at={64} len={12}>{(n) => <EndCard len={n} />}</Beat>
      <Wipes c={FLIP_CUE} />
    </AbsoluteFill>
  );
};

export { Rect, WHOLE, Typed, SIGNAL };
