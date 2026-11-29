/**
 * Scan's card in the venue's own colours (owner 2026-11-29: "The trader card should be redesigned in venue style &
 * colors depending on selected venue"): the venue's mark and name where the Portfolio card has ValueDesk's, a ground
 * tinted by the venue's brand colour (venueBrand.ts, the same colour as its chip), its light in the top corner and its
 * mark large and faint in the bottom one. The figures keep the app's money colours: green and red say up and down
 * on every venue.
 */
import type { CSSProperties } from 'react';
import { VENUE_BRAND } from '../venueBrand';
import { VenueLogo } from '../VenueLogo';
import { VENUE_LABEL, type Venue } from '../../vsApi';

/** The card's colour, as `--vc` (wallet.css `.pfv3-card.is-venue`). */
export const venueCardStyle = (venue: Venue): CSSProperties => ({ ['--vc' as string]: VENUE_BRAND[venue] });

/** The venue's light and its large faint mark, behind the card's content. */
export function VenueCardArt({ venue }: { venue: Venue }) {
  return (
    <>
      <span className="pfv3-card__glow" aria-hidden="true" />
      <span className="pfv3-card__mark" aria-hidden="true"><VenueLogo venue={venue} size={180} /></span>
    </>
  );
}

/** The venue's mark on its tile, and its name: the card's brand. */
export function VenueCardBrand({ venue }: { venue: Venue }) {
  return (
    <span className="pfv3-card__brand is-venue">
      <span className="pfv3-card__vlogo"><VenueLogo venue={venue} size={18} /></span>
      {VENUE_LABEL[venue]}
    </span>
  );
}
