/**
 * The ValueDesk marketing brand. Everything here comes from the product, nothing is new for its own sake:
 *
 *   Mark      the V of five rounded blocks (components/BrandMark.tsx). A block is the system's one shape:
 *             wipes, dot fields, tiles and level marks are all that block.
 *   Ink/paper the app's dark floor and its text white. Film moves between the two.
 *   Signal    #00b481, the point of the V and the app's "up". One accent, used for what matters now.
 *   Heat      the app's liquidation heatmap ramp (chart/liqHeatIndicator.ts, viridis). The only big colour
 *             field in the brand, always through ribbed glass, because that is what the product shows.
 *   Type      Space Grotesk 600 display, IBM Plex Sans text, Asap numbers: the app's three faces, self-hosted.
 *   Line      "The market, on one desk."
 */
export const INK = '#0b0b0b';
export const INK_2 = '#121212';
export const INK_3 = '#1c1c1c';
export const PAPER = '#f7f7f5';
export const WHITE = '#f4f4f4';
export const MUTED = '#a8a8a8';
export const FAINT = '#6f6f6f';
export const SIGNAL = '#00b481';
export const SIGNAL_LIGHT = '#5fe0b6';
export const DOWN = '#d64a3a';

/** The heatmap's dark ramp, weak to strong. */
export const HEAT = ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'] as const;

export const FONT_DISPLAY = 'Space Grotesk';
export const FONT_TEXT = 'IBM Plex Sans';
export const FONT_NUM = 'Asap';

export const LINE = 'The market, on one desk.';
export const URL = 'valuedesk.so';
/** The app's own sentence (the welcome dialog), kept on every end card. */
export const RISK = 'Non-custodial trading on SoDEX. Perpetual futures are high-risk: you can lose everything you put in.';

export const FPS = 60;
