/**
 * The VALUEDESK referral popup, for any connected wallet SoDEX says has no inviter (referralOffer.ts has the rules).
 * It says what the wallet gets and what ValueDesk gets, each with its source, and binds on SoDEX's own join page
 * (referral.ts: binding needs SoDEX's sign-in, which only sodex.com can do).
 *
 * It opens by itself a few seconds after a wallet connects, never over another dialog, the terms or the first-signup
 * flow; and on request for another wallet (offerReferral: a hedge bot's second account).
 */
import { useEffect, useRef, useState } from 'react';
import { browseAccepted, lookedAround, useAcceptanceRevision } from '../legal/acceptance';
import { Modal } from '../components/Modal';
import { DlgFoot } from '../components/dialogParts';
import type { Eip1193Provider } from '../wallet';
import { REFERRAL_CODE, loadReferral, referralUrl, useReferral } from './referral';
import { pendingInvite, useSodexCode } from '../invites/invites';
import { OFFER_EVENT, WE_GET, YOU_GET, markOffered, offeredAt, shouldOffer, type Benefit } from './referralRules';
import './onboarding.css';

const SETTLE_MS = 3_000;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function ReferralOfferHost({ address, provider, hold }: {
  address: string | null;
  provider: Eip1193Provider | null;
  /** The first-signup flow or the account-setup sheets are deciding or open. */
  hold: boolean;
}) {
  useAcceptanceRevision();
  // A wallet that came on a referral link is offered that link's code (InviteHost first, then here), never ours over it.
  const sc = useSodexCode(provider ? address : null);
  const own = useReferral(provider ? address : null, sc.code);
  const [open, setOpen] = useState<{ wallet: string; why?: string; asked: boolean } | null>(null);
  const termsUp = !browseAccepted() && !lookedAround();

  // By itself: the connected wallet, once SoDEX has said 'none', when nothing else is on screen.
  useEffect(() => {
    if (!address || !provider || hold || termsUp || open || !sc.ready || pendingInvite()) return;
    if (!shouldOffer(own, offeredAt(address))) return;
    const t = window.setTimeout(() => {
      if (document.querySelector('[role="dialog"]')) return; // someone else's turn; asked again on the next change
      setOpen({ wallet: address.toLowerCase(), asked: false });
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [address, provider, hold, termsUp, own, open, sc.ready]);

  // On request, for any wallet (no rest period: the user is setting that wallet up right now).
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ wallet: string; why?: string }>).detail;
      if (!d?.wallet) return;
      void loadReferral(d.wallet).then((s) => {
        if (s === 'none') setOpen({ wallet: d.wallet, why: d.why, asked: true });
      });
    };
    window.addEventListener(OFFER_EVENT, on);
    return () => window.removeEventListener(OFFER_EVENT, on);
  }, []);

  if (!open) return null;
  return (
    <ReferralOffer
      wallet={open.wallet}
      code={open.asked ? REFERRAL_CODE : sc.code}
      theirs={!open.asked && sc.theirs}
      why={open.why}
      other={!!address && open.wallet !== address.toLowerCase()}
      onClose={() => { markOffered(open.wallet); setOpen(null); }}
    />
  );
}

export function ReferralOffer({ wallet, code = REFERRAL_CODE, theirs = false, why, other, onClose }: {
  wallet: string;
  /** The code offered: ours, or the code of the referral link the wallet came with (`theirs`). */
  code?: string;
  theirs?: boolean;
  why?: string;
  other: boolean;
  onClose: () => void;
}) {
  const state = useReferral(wallet, code);
  const you = theirs ? YOU_GET.map((b) => (b.id === 'squad' ? { ...b, line: b.line.replace('our Squad', "your inviter's Squad") } : b)) : YOU_GET;
  const [opened, setOpened] = useState(false);
  const joined = state === 'bound' || state === 'pending';
  const seen = useRef(false);
  useEffect(() => {
    if (!seen.current) { seen.current = true; markOffered(wallet); }
  }, [wallet]);
  const who = other ? short(wallet) : 'This wallet';
  return (
    // As the Referrals page (owner 2026-11-29: "Redesign this pop up"): the code as a ticket on the dark green stage, what
    // was checked as chips under it, then what each side gets as figures, each linked to where SoDEX says so.
    <Modal open size="md" title={joined ? 'Code applied' : theirs ? "Your inviter's SoDEX code" : "ValueDesk's SoDEX code"} className="dlg ref-offer" onClose={onClose}>
      {why && <p className="ref-offer__why">{why}</p>}
      <section className={`ref-offer__stage${joined ? ' is-on' : ''}`} aria-label="The referral code">
        <span className="ref-offer__light" aria-hidden="true" />
        <span className="ref-offer__ribs" aria-hidden="true" />
        <div className="ref-offer__ticket">
          <span className="ref-offer__tk">
            <span className="ref-offer__venue"><img src="/logos/brand/sodex.svg" width="15" height="15" alt="" />SoDEX referral code</span>
            <b>{code}</b>
          </span>
          <span className="ref-offer__stub" aria-hidden="true">{joined ? <Check size={20} /> : <Ticket />}</span>
        </div>
        <ul className="ref-offer__chips">
          {joined ? (
            <li className="is-ok"><Check />{state === 'pending' ? 'Joined. SoDEX finishes it after your first deposit' : `${other ? short(wallet) : 'Your wallet'} is on ${code}`}</li>
          ) : (
            <>
              <li className="is-ok" title="SoDEX says this wallet has no inviter yet"><Check />{who} has no inviter yet</li>
              <li>You confirm on sodex.com</li>
              <li>No funds move</li>
            </>
          )}
        </ul>
      </section>
      <div className="ref-offer__pays">
        <Gets label="You get" items={you} mine />
        <Gets label={theirs ? 'Your inviter gets' : 'ValueDesk gets'} items={WE_GET} />
      </div>
      {opened && !joined && (
        <p className="ref-offer__wait" aria-live="polite"><span className="ref-offer__spin" aria-hidden="true" />{other ? `Connect ${short(wallet)} on sodex.com and confirm there.` : 'Confirm with your wallet in the SoDEX tab.'} This updates when you come back.</p>
      )}
      <DlgFoot left={joined ? undefined : <button type="button" className="dlg-btn" onClick={onClose}>{opened ? 'Close' : 'Not now'}</button>}>
        {joined ? (
          <button type="button" className="dlg-btn is-go" onClick={onClose}>Done</button>
        ) : (
          <a className="dlg-btn is-go ref-offer__go" href={referralUrl(code)} target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)}>
            {opened ? 'Open SoDEX again' : 'Apply on SoDEX'}<Out />
          </a>
        )}
      </DlgFoot>
    </Modal>
  );
}

/** One side of the bar: its figures, each with SoDEX's mark and a link to where SoDEX says so (the Gift page's Pay). */
function Gets({ label, items, mine }: { label: string; items: readonly Benefit[]; mine?: boolean }) {
  return (
    <section className={`ref-offer__g${mine ? ' is-you' : ''}`}>
      <h3>{label}{!mine && <small>from SoDEX</small>}</h3>
      <ul>
        {items.map((b) => (
          <li key={b.id} title={b.line}>
            <b>{b.figure}</b>
            <a href={b.source.url} target="_blank" rel="noopener noreferrer" title={`${b.line} Source: ${b.source.label}`}>
              <img src="/logos/brand/sodex.svg" width="13" height="13" alt="" />{b.what}
            </a>
            <span className="ref-offer__sr">{b.line}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const Out = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6.5 3.5h-3v9h9v-3M9 3h4v4M13 3 7.5 8.5" /></svg>
);

const Check = ({ size = 13 }: { size?: number }) => (
  <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>
);

/** The stub's mark: a ticket's perforation, as the code is the ticket. */
const Ticket = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4z" /><path d="M14.5 6.5v11" strokeDasharray="1.6 2.2" /></svg>
);
