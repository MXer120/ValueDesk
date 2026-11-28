/**
 * The terms line by a Wealth button (owner 2026-11-28: "add the screenshot with actual links and add ValueDesk Terms of
 * Use. If possible just make it says by clicking subscribe ... if thats legally sound. & if legally ok only once then
 * its gone from there").
 *
 * SoDEX's USDC Earn page (sodex.com/wealth/usdc-earn, read 2026-11-28) puts a checkbox above its Subscribe button:
 * "I acknowledge that I have read and understood the SoDEX Terms of Use, Morpho's Disclaimer, and the risks
 * involved", linking sodex.com/documentation/resources/terms-of-use and morpho.org/disclaimers/. Its other fund pages
 * (vVGT, ANTB) show none. Here it is one sentence right above the button, naming the button the user then presses,
 * with ValueDesk's Terms of use and Risk disclosure linked. A notice next to the action and an action that says what
 * it means is how a click-to-accept works; a checkbox is not needed for it. Morpho's disclaimer is named only where
 * USDC Earn (a Morpho vault) is part of what is bought.
 *
 * Once per wallet: the press is kept in this browser with the wording's version (ValueDesk's terms version included),
 * and the line does not show again for that wallet until a version changes. Not legal advice: counsel's review of the
 * terms is still open (docs/legal/OWNER-DECISIONS.md).
 */
import { useCallback } from 'react';
import { useSharedStored } from '../../hooks';
import { SITE_TERMS_VERSION } from '../../legal/acceptance';
import './wealthConsent.css';

/** Where SoDEX's own Earn page links them (read 2026-11-28). */
export const SODEX_TERMS_URL = 'https://sodex.com/documentation/resources/terms-of-use';
export const MORPHO_DISCLAIMER_URL = 'https://morpho.org/disclaimers/';

/** Raise when this line's wording, SoDEX's terms or Morpho's disclaimer change: every wallet sees it once more. */
const WORDING = 1;
const VERSION = `${WORDING}|${SITE_TERMS_VERSION}`;
const KEY = 'vs.wealth.consent';

interface Pressed {
  /** WORDING|SITE_TERMS_VERSION the wallet pressed under. */
  v: string;
  at: number;
  /** When the line it pressed also named Morpho's disclaimer. */
  morpho?: number;
}
const NONE: Readonly<Record<string, Pressed>> = {};

export interface WealthConsent {
  /** The line still shows for this wallet. */
  needed: boolean;
  /** Keep the press. Call it as the button's action starts. */
  accept: () => void;
}

export function useWealthConsent(address: string | null, morpho: boolean): WealthConsent {
  const [all, setAll] = useSharedStored<Readonly<Record<string, Pressed>>>(KEY, NONE);
  const id = address?.toLowerCase() ?? '';
  const rec = id ? all[id] : undefined;
  const current = rec?.v === VERSION ? rec : undefined;
  const needed = !!id && (!current || (morpho && !current.morpho));
  const accept = useCallback(() => {
    if (!id || !needed) return;
    const at = Date.now();
    setAll({ ...all, [id]: { v: VERSION, at, ...(morpho ? { morpho: at } : current?.morpho ? { morpho: current.morpho } : {}) } });
  }, [id, needed, all, setAll, morpho, current]);
  return { needed, accept };
}

/** "By clicking Subscribe, you agree to the ValueDesk Terms of Use and confirm that you have read and understood ...". */
export function ConsentLine({ action, morpho, className = 'fx-note' }: { action: string; morpho: boolean; className?: string }) {
  const out = { target: '_blank', rel: 'noopener noreferrer' } as const;
  return (
    <p className={`${className} wc-line`}>
      {`By clicking ${action}, you agree to the`}{' '}
      <a href="/terms" {...out}>ValueDesk Terms of Use</a>{' '}
      {'and confirm that you have read and understood the'}{' '}
      <a href={SODEX_TERMS_URL} {...out}>SoDEX Terms of Use</a>
      {morpho ? <>{', '}<a href={MORPHO_DISCLAIMER_URL} {...out}>Morpho’s Disclaimer</a></> : null}
      {' '}{'and'}{' '}
      <a href="/risk" {...out}>the risks involved</a>.
    </p>
  );
}
