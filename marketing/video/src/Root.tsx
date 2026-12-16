import React from 'react';
import { ShareBot, ShareBotSq, ShareCopy, ShareCopySq, SharePortfolio, SharePortfolioHidden, SharePortfolioSq, ShareTrade, ShareTradeHidden, ShareTradeLoss, ShareTradeSq } from './launch/sharecards';
import { PnlPortrait, PnlSquare, PnlStory, PnlWide } from './launch/pnlcards';
import { BoxBoard, BoxMerge, BoxMergePage, BoxQqq, BoxTiers, BoxTotals, BoxWallet } from './launch/blindbox';
import { XAvatar, XBanner, XBannerDesk, XBannerRead, XBlindBoxes, XTelegramAlerts, XPhoneRework, XPhoneSpeed, XSoPointsW11, XSoPointsW12, XBotsSpot, XBaseDeposit, XWeekendSpot, XThreeUpdates, XThreeUpdatesStage, XThreeUpdatesList, XBotsBtc24h, XBotsCost, XReferrals, XSoPointsLaunch, XBotsIntro, XBotsPublic, XSoPoints, XVipPost, XVipPostFees, XVipPostGold, XVipPostGoldFees, XVipPostGoldPop } from './launch/xbrand';
import { XSpFitCost, XSpFitCurve, XSpFitForms, XSpFitSpot, XSpFitSpotBoth, XSpFitSpotS1, XSpFitWash } from './launch/sopointsFit';
import { XFeeTiers } from './launch/feeTiers';
import { Composition, Still } from 'remotion';
import { GIF_FPS, GifTrailing, TRAILING_FRAMES } from './launch/gifs';
import { HeatmapClip, HEATMAP_CLIP_FRAMES } from './HeatmapClip';
import { HeatmapCard } from './HeatmapCard';
import { Flip, FLIP_CUE, Glass, GLASS_CUE, Signal, SIGNAL_CUE } from './launch/cuts';
import { FILM, SCENES } from './launch/timeline';
import { SP_FILM, SP_SCENES } from './launch/timeline-sopoints';
import { SP2_FILM, SP2_SCENES } from './launch/timeline-sopoints2';
import { WL_FILM, WL_SCENES } from './launch/timeline-wealth';
import { FilmOrder, SceneView } from './launch/SceneView';
import { Avatar, Banner, BrandSheet, FeatureCard, OgCard, OgPage } from './launch/graphics';
import { BannerDesk, BannerGlass, BannerLevels, LogoBare, LogoLockup, LogoTile } from './launch/identity';

/** X plays 1080p for Premium accounts and takes at most 60 fps, H.264 High, AAC LC. The launch cuts are 60 fps, so the app's own motion stays smooth. */
export const Root: React.FC = () => (
  <>
    {SCENES.map((x) => (
      <Composition key={x.id} id={`scene-${x.id}`} component={SceneView as React.FC<any>} defaultProps={x as any} durationInFrames={Math.round(x.seconds * 60)} fps={60} width={1920} height={1080} />
    ))}
    <Composition id="gif-trailing" component={GifTrailing} durationInFrames={TRAILING_FRAMES} fps={GIF_FPS} width={1200} height={675} />
    <Composition id="film-order" component={FilmOrder} defaultProps={FILM as any} durationInFrames={1} fps={60} width={1920} height={1080} />
    {SP_SCENES.map((x) => (
      <Composition key={x.id} id={`sp-scene-${x.id}`} component={SceneView as React.FC<any>} defaultProps={x as any} durationInFrames={Math.round(x.seconds * 60)} fps={60} width={1920} height={1080} />
    ))}
    <Composition id="sp-film-order" component={FilmOrder} defaultProps={SP_FILM as any} durationInFrames={1} fps={60} width={1920} height={1080} />
    {SP2_SCENES.map((x) => (
      <Composition key={x.id} id={`sp2-scene-${x.id}`} component={SceneView as React.FC<any>} defaultProps={x as any} durationInFrames={Math.round(x.seconds * 60)} fps={60} width={1920} height={1080} />
    ))}
    <Composition id="sp2-film-order" component={FilmOrder} defaultProps={SP2_FILM as any} durationInFrames={1} fps={60} width={1920} height={1080} />
    {WL_SCENES.map((x) => (
      <Composition key={x.id} id={`wl-scene-${x.id}`} component={SceneView as React.FC<any>} defaultProps={x as any} durationInFrames={Math.round(x.seconds * 60)} fps={60} width={1920} height={1080} />
    ))}
    <Composition id="wl-film-order" component={FilmOrder} defaultProps={WL_FILM as any} durationInFrames={1} fps={60} width={1920} height={1080} />
    <Composition id="launch-signal" component={Signal} durationInFrames={SIGNAL_CUE.beatFrames * SIGNAL_CUE.beats} fps={60} width={1920} height={1080} />
    <Composition id="launch-glass" component={Glass} durationInFrames={GLASS_CUE.beatFrames * GLASS_CUE.beats} fps={60} width={1920} height={1080} />
    <Composition id="launch-flip" component={Flip} durationInFrames={FLIP_CUE.beatFrames * FLIP_CUE.beats} fps={60} width={1920} height={1080} />
    <Still id="banner-1-candles" component={BannerDesk} width={1500} height={500} />
    <Still id="banner-2-rebound" component={BannerGlass} width={1500} height={500} />
    <Still id="banner-3-levels" component={BannerLevels} width={1500} height={500} />
    {(['candles', 'rebound', 'levels'] as const).map((name) => (
      <React.Fragment key={name}>
        <Still id={`logo-${name}`} component={LogoTile} defaultProps={{ name }} width={1024} height={1024} />
        <Still id={`mark-${name}`} component={LogoBare} defaultProps={{ name }} width={1024} height={1024} />
        <Still id={`lockup-${name}`} component={LogoLockup} defaultProps={{ name }} width={1400} height={400} />
      </React.Fragment>
    ))}
    <Still id="brand-banner" component={Banner} width={1500} height={500} />
    <Still id="x-avatar" component={XAvatar} width={800} height={800} />
    <Still id="x-banner" component={XBanner} width={1500} height={500} />
    <Still id="x-banner-desk" component={XBannerDesk} width={1500} height={500} />
    <Still id="x-banner-read" component={XBannerRead} width={1500} height={500} />
    <Still id="x-bots-cost" component={XBotsCost} width={1600} height={900} />
    <Still id="x-bots-btc-24h" component={XBotsBtc24h} width={1600} height={900} />
    <Still id="x-referrals" component={XReferrals} width={1600} height={900} />
    <Still id="x-blind-boxes" component={XBlindBoxes} width={1600} height={900} />
    <Still id="x-telegram-alerts" component={XTelegramAlerts} width={1600} height={900} />
    <Still id="x-sopoints-launch" component={XSoPointsLaunch} width={1600} height={900} />
    <Still id="x-bots-public" component={XBotsPublic} width={1600} height={900} />
    <Still id="x-phone-rework" component={XPhoneRework} width={1600} height={900} />
    <Still id="x-phone-speed" component={XPhoneSpeed} width={1600} height={900} />
    <Still id="x-bots-spot" component={XBotsSpot} width={1600} height={900} />
    <Still id="x-base-deposit" component={XBaseDeposit} width={1600} height={900} />
    <Still id="x-weekend-spot" component={XWeekendSpot} width={1600} height={900} />
    <Still id="x-three-updates" component={XThreeUpdates} width={1600} height={900} />
    <Still id="x-three-updates-stage" component={XThreeUpdatesStage} width={1600} height={900} />
    <Still id="x-three-updates-list" component={XThreeUpdatesList} width={1600} height={900} />
    <Still id="x-sopoints" component={XSoPoints} width={1600} height={900} />
    <Still id="x-sopoints-w11" component={XSoPointsW11} width={1600} height={900} />
    <Still id="x-sopoints-w12" component={XSoPointsW12} width={1600} height={900} />
    <Still id="x-sp-fit-curve" component={XSpFitCurve} width={1600} height={900} />
    <Still id="x-sp-fit-forms" component={XSpFitForms} width={1600} height={900} />
    <Still id="x-sp-fit-spot" component={XSpFitSpot} width={1600} height={900} />
    <Still id="x-sp-fit-spot-s1" component={XSpFitSpotS1} width={1600} height={900} />
    <Still id="x-sp-fit-spot-both" component={XSpFitSpotBoth} width={1600} height={900} />
    <Still id="x-sp-fit-wash" component={XSpFitWash} width={1600} height={900} />
    <Still id="x-sp-fit-cost" component={XSpFitCost} width={1600} height={900} />
    <Still id="x-fee-tiers" component={XFeeTiers} width={1600} height={900} />
    <Still id="x-bots-intro" component={XBotsIntro} width={1600} height={900} />
    <Still id="x-vip-post" component={XVipPost} width={1600} height={900} />
    <Still id="x-vip-post-gold" component={XVipPostGold} width={1600} height={900} />
    <Still id="x-vip-post-fees" component={XVipPostFees} width={1600} height={900} />
    <Still id="x-vip-post-gold-fees" component={XVipPostGoldFees} width={1600} height={900} />
    <Still id="x-vip-post-gold-pop" component={XVipPostGoldPop} width={1600} height={900} />
    <Still id="share-trade" component={ShareTrade} width={1200} height={675} />
    <Still id="share-trade-loss" component={ShareTradeLoss} width={1200} height={675} />
    <Still id="share-portfolio" component={SharePortfolio} width={1200} height={675} />
    <Still id="share-copy" component={ShareCopy} width={1200} height={675} />
    <Still id="share-bot" component={ShareBot} width={1200} height={675} />
    <Still id="box-totals" component={BoxTotals} width={1600} height={900} />
    <Still id="box-tiers" component={BoxTiers} width={1600} height={900} />
    <Still id="box-qqq" component={BoxQqq} width={1600} height={900} />
    <Still id="box-merge" component={BoxMerge} width={1600} height={900} />
    <Still id="box-merge-page" component={BoxMergePage} width={1600} height={900} />
    <Still id="box-board" component={BoxBoard} width={1600} height={900} />
    <Still id="box-wallet" component={BoxWallet} width={1600} height={900} />
    <Still id="pnl-wide" component={PnlWide} width={1200} height={675} defaultProps={{ kind: 'trade', dir: 'up', lead: 'pct' }} />
    <Still id="pnl-square" component={PnlSquare} width={1080} height={1080} defaultProps={{ kind: 'trade', dir: 'up', lead: 'pct' }} />
    <Still id="pnl-portrait" component={PnlPortrait} width={1080} height={1350} defaultProps={{ kind: 'trade', dir: 'up', lead: 'pct' }} />
    <Still id="pnl-story" component={PnlStory} width={1080} height={1920} defaultProps={{ kind: 'trade', dir: 'up', lead: 'pct' }} />
    <Still id="share-trade-hidden" component={ShareTradeHidden} width={1200} height={675} />
    <Still id="share-portfolio-hidden" component={SharePortfolioHidden} width={1200} height={675} />
    <Still id="share-trade-sq" component={ShareTradeSq} width={1080} height={1080} />
    <Still id="share-portfolio-sq" component={SharePortfolioSq} width={1080} height={1080} />
    <Still id="share-copy-sq" component={ShareCopySq} width={1080} height={1080} />
    <Still id="share-bot-sq" component={ShareBotSq} width={1080} height={1080} />
    <Still id="brand-avatar" component={Avatar} width={800} height={800} />
    <Still id="brand-og" component={OgCard} width={1200} height={630} />
    {['trade', 'copy', 'bots', 'markets', 'orders'].map((k) => (
      <Still key={`og-${k}`} id={`og-${k}`} component={OgPage} defaultProps={{ kind: k }} width={1200} height={630} />
    ))}
    <Still id="brand-sheet" component={BrandSheet} width={1920} height={1080} />
    {['trade', 'heatmap', 'copy', 'orders', 'news', 'desk'].map((k) => (
      <Still key={k} id={`card-${k}`} component={FeatureCard} defaultProps={{ kind: k }} width={1600} height={900} />
    ))}
    <Composition id="heatmap-clip" component={HeatmapClip} durationInFrames={HEATMAP_CLIP_FRAMES} fps={30} width={1920} height={1080} />
    <Still id="heatmap-card" component={HeatmapCard} width={1600} height={900} />
  </>
);
