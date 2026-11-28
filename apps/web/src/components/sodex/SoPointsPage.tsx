/**
 * SoPoints (/points): SoDEX's points programme, laid out in the order of its own page. The week and its
 * countdown, the boosted markets, the squad boost, the wallet's part, how points are earned, then the
 * tier ladder, the wallet's standing and the rules.
 *
 * The wallet's balance, weeks and squad need SoDEX's token, so they sit behind SODEX_SIGNIN_LIVE. The
 * panels themselves (components/Points.tsx) are the ones built for that; with the switch off they render
 * on demo data behind a blur, so the section shows what it becomes. Every figure is the API's: the pool
 * is the API's 1,000,000, not the 900,000 in SoDEX's page text.
 */
import { useMemo, useState } from 'react';
import { CoinIcon } from '../CoinIcon';
import { Card, Group } from '../portfolio/parts';
import { Fact, POINTS_PANELS, usePointsContext, type PointsContext } from '../Points';
import { DASH, fmt } from '../../format';
import {
  RULES, difficultyByWeek, seasonStats,
  type PointsSummary, type PointsWeek, type ReferralMode, type VenueWeek,
} from '../../points';
import { SODEX_SIGNIN_LIVE, SODEX_SITE } from '../../sodexProgrammes';
import type { Eip1193Provider } from '../../wallet';
import { Pill, ProgrammeHero, ProgrammePage, SkelRows, Tile, Tiles, fmtLeft, fmtWhen, useNow } from './parts';

/** The panels of components/Points.tsx, on the page instead of in a movable grid. */
const panel = (id: string, c: PointsContext) => {
  const p = POINTS_PANELS.find((x) => x.id === id);
  return p ? p.render(c, 'lg') : null;
};

const fmtEnergy = (raw: string): string => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DASH;
  return n >= 1_000_000 ? `$${fmt(n / 1_000_000, n % 1_000_000 ? 1 : 0)}M` : `$${fmt(n / 1000, 0)}K`;
};

export function SoPointsPage({ address, provider }: { address: string | null; provider: Eip1193Provider | null }) {
  const c = usePointsContext(address, provider);
  /* Localhost-only design switch: with the demo open, the whole page renders
   * on the fabricated context, not just the locked block. */
  const demo = useDemoPointsContext(c);
  const [demoOpen, setDemoOpen] = useState(false);
  const cBottom = demoOpen && !SODEX_SIGNIN_LIVE ? demo : c;
  const now = useNow();
  const w = c.week;
  const ends = w ? w.nextWeekStartTime * 1000 : null;
  const pays = w ? w.distributionTime * 1000 : null;

  return (
    <ProgrammePage label="SoPoints">
      <ProgrammeHero
        title="SoPoints"
        line={`${RULES.season} · up to +${c.boost?.maxTotalBonusPct ?? DASH}% with a squad`}
        pills={w && <Pill tone={w.weekStatus === 'LIVE' ? 'live' : 'quiet'} dot={w.weekStatus === 'LIVE'}>{w.weekName} · {w.weekStatus}</Pill>}
      />

      <Tiles>
        <Tile label="Pool this week" value={w ? fmt(w.weekPoolPoints, 0) : DASH} sub="SoPoints to split" />
        <Tile label="Week ends in" value={ends ? fmtLeft(ends, now) : DASH} sub={ends ? fmtWhen(ends) : undefined} />
        <Tile label="Next distribution" value={pays ? fmtLeft(pays, now) : DASH} sub={pays ? fmtWhen(pays) : undefined} />
        <Tile
          label="Boosted markets"
          value={c.weights ? String(c.weights.weights.length) : DASH}
          sub={c.weights ? `round ${c.weights.round.round_id}` : undefined}
        />
      </Tiles>

      <div className="sdx-duo">
        <BoostedMarkets c={c} />
        <SquadBoost c={c} />
      </div>

      {/* The estimator needs no sign-in: it is the fitted model over manual inputs. */}
      <div className="sdx-trio">
        <div className="sdx-span">{panel('estimate', c)}</div>
      </div>

      {SODEX_SIGNIN_LIVE ? (
        <div className="sdx-trio sdx-trio--mine">
          {panel('mine', c)}
          {panel('economics', c)}
          {panel('difficulty', c)}
          <div className="sdx-span">{panel('weeks', c)}</div>
        </div>
      ) : (
        <LockedPointsDemo demo={demo} open={demoOpen} onToggle={setDemoOpen} />
      )}

      <div className="sdx-trio">
        {panel('tiers', cBottom)}
        {panel('standing', cBottom)}
        {panel('programme', cBottom)}
      </div>
    </ProgrammePage>
  );
}

function BoostedMarkets({ c }: { c: PointsContext }) {
  const rows = c.weights?.weights ?? [];
  return (
    <Card title="Boosted markets" action={c.weights ? <span className="pf-unit">until {fmtWhen(c.weights.round.end_ts_ms)}</span> : undefined}>
      {!c.publicSettled ? <SkelRows rows={3} height={36} /> : rows.length === 0 ? (
        <p className="pf-note">{c.weights ? 'No market is boosted this round.' : DASH}</p>
      ) : (
        <>
          <ul className="sdx-markets">
            {rows.map((m) => (
              <li key={`${m.market_type}:${m.symbol_id}`}>
                <a className="sdx-market" href={`/trade?symbol=${encodeURIComponent(m.symbol)}`} title={`Trade ${m.symbol}`}>
                  <CoinIcon coin={m.symbol} size={20} />
                  <span className="sdx-market__sym">{m.symbol}</span>
                  <b className="sdx-market__x">×{m.coefficient}</b>
                </a>
              </li>
            ))}
          </ul>
          <p className="pf-note">Volume in these counts at the multiple toward your weekly snapshot. No squad needed.</p>
        </>
      )}
    </Card>
  );
}

function SquadBoost({ c }: { c: PointsContext }) {
  const b = c.boost;
  return (
    <Card title="Squad boost" action={b ? <span className="pf-unit">up to +{b.maxTotalBonusPct}%</span> : undefined}>
      {!c.publicSettled ? <SkelRows rows={3} height={36} /> : !b ? <p className="pf-note">{DASH}</p> : (
        <>
          <ol className="sdx-ladder">
            {b.tiers.map((t) => (
              <li key={t.threshold} className="sdx-ladder__step">
                <b>+{t.bonusPct}%</b>
                <span>{fmtEnergy(t.threshold)}</span>
              </li>
            ))}
          </ol>
          <Group title="How it counts">
            <Fact label="Energy" value="$1 of volume = 1" />
            <Fact label="Window" value={`Last ${b.windowRounds} weeks`} />
            <Fact label="Your boost" value="Both squads added" hint="The squad you joined plus the squad you built." />
            <Fact label="Early bird" value={`+${b.earlyBirdBonusPct}%, ${b.earlyBirdRounds} rounds`} />
          </Group>
        </>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------------------
 * The pre-sign-in demo.
 *
 * Sign-in is off (SODEX_SIGNIN_LIVE), so the four wallet panels render on a
 * FABRICATED week history behind a blur: the visitor sees what the section
 * becomes, and the veil says plainly that the figures are demo data. The
 * numbers are plausible for a mid-size wallet and internally consistent (the
 * economics and difficulty rows are computed from them with the real
 * functions) - they are nobody's actual figures.
 * ------------------------------------------------------------------------ */
const DEMO_USERS = 225_876;
/** Layer 1 week 1 start, unix seconds. */
const DEMO_W1_START = 1_788_264_000;

/** [futures volume, avg OI, points, referral points, rank] per settled week. */
const DEMO_ACTIVITY: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [8_400, 0, 31, 4, 84_120],
  [24_000, 120, 68, 6, 61_204],
  [51_000, 800, 128, 6, 40_883],
  [12_000, 200, 38, 0, 95_377],
  [96_000, 2_400, 172, 9, 21_046],
  [140_000, 5_000, 235, 9, 14_882],
  [60_000, 1_800, 108, 12, 38_113],
  [210_000, 8_000, 342, 12, 9_377],
  [180_000, 6_200, 254, 15, 11_204],
  [320_000, 12_000, 458, 15, 6_120],
];

const demoRange = (start: number, end: number): string => {
  const f = (s: number) => new Date(s * 1000).toLocaleDateString('en-US', {
    month: 'short', day: '2-digit', timeZone: 'UTC',
  });
  return `${f(start)} – ${f(end)}`;
};

const DEMO_WEEKS: PointsWeek[] = DEMO_ACTIVITY.map((row, i): PointsWeek => {
  const [futuresVolume, oi, points, referralPoints, rank] = row;
  const weekNumber = i + 1;
  const weekStart = DEMO_W1_START + i * 604_800;
  const weekEnd = weekStart + 604_799;
  return {
    weekNumber, weekName: `Week ${weekNumber}`, weekStart, weekEnd,
    distributedAt: weekEnd + 3 * 86_400,
    spotVolume: 0, futuresVolume, oi,
    accountValue: 3_800 + i * 350, vaultHolding: 0, vaultHoldingsAvgHour: 0,
    points, referralPoints, status: 'CONFIRMED', pending: false,
    dateRange: demoRange(weekStart, weekEnd), isLive: false, rank, totalUser: DEMO_USERS, raw: {},
  };
}).concat([(() => {
  const weekStart = DEMO_W1_START + 10 * 604_800;
  const weekEnd = weekStart + 604_799;
  return {
    weekNumber: 11, weekName: 'Week 11', weekStart, weekEnd, distributedAt: null,
    spotVolume: 0, futuresVolume: 95_000, oi: 4_100,
    accountValue: 7_300, vaultHolding: 0, vaultHoldingsAvgHour: 0,
    points: 0, referralPoints: 0, status: 'TBD', pending: true,
    dateRange: demoRange(weekStart, weekEnd), isLive: true, rank: null, totalUser: DEMO_USERS, raw: {},
  };
})()]);

const DEMO_VENUE_VOLUME = [6.2e9, 7.1e9, 8.4e9, 7.8e9, 9.6e9, 10.8e9, 8.9e9, 11.2e9, 9.8e9, 12.4e9];
const DEMO_VENUE: Map<number, VenueWeek> = new Map([
  ...DEMO_VENUE_VOLUME.map((volume, i): [number, VenueWeek] => [i + 1, {
    weekNumber: i + 1, volume, oi: 0.9e9 + i * 0.05e9, tvl: 2.1e9, days: 7, coverage: 1,
  }]),
  [11, { weekNumber: 11, volume: 4.1e9, oi: 1.4e9, tvl: 2.1e9, days: 3, coverage: 3 / 7 }],
]);

const DEMO_MINE: PointsSummary = {
  totalPoints: 1_922, weekPoints: null, tierName: 'Gold', rank: 4_821,
  raw: { totalUser: DEMO_USERS },
};

/** The panels' context wired to the fabricated week history, so both the
 *  locked block and, with the localhost switch, the whole page can render on it. */
function useDemoPointsContext(base: PointsContext): PointsContext {
  const [basis, setBasis] = useState<'volume' | 'oi'>('volume');
  const [refMode, setRefMode] = useState<ReferralMode>('without');
  const [band, setBand] = useState<'venue' | 'you' | 'points'>('venue');
  const [showTvl, setShowTvl] = useState(false);
  const stats = useMemo(() => seasonStats(DEMO_WEEKS, refMode, null, DEMO_VENUE), [refMode]);
  const difficulty = useMemo(
    () => difficultyByWeek(DEMO_WEEKS, DEMO_VENUE, refMode, RULES.weeklyPool),
    [refMode],
  );

  return {
    ...base,
    /* Truthy so the panels render their content instead of "connect a wallet". */
    address: '0x0000000000000000000000000000000000000001',
    provider: null,
    standing: null, referral: null,
    mine: DEMO_MINE, weeks: DEMO_WEEKS,
    venueWeeks: DEMO_VENUE, difficulty, stats,
    basis, setBasis, refMode, setRefMode, band, setBand, showTvl, setShowTvl,
    needsToken: false, tokenPresent: false,
    signIn: async () => {}, signOut: () => {}, signingIn: false, signInError: null,
    loading: false, diff: null, share: null,
  };
}

/** The real panels on the demo data, blurred, with the veil on top saying so. */
function LockedPointsDemo({ demo, open, onToggle }: {
  demo: PointsContext; open: boolean; onToggle: (open: boolean) => void;
}) {
  const trio = (
    <div className="sdx-trio sdx-trio--mine">
      {panel('mine', demo)}
      {panel('economics', demo)}
      {panel('difficulty', demo)}
      <div className="sdx-span">{panel('weeks', demo)}</div>
    </div>
  );

  return (
    <>
      {/* Localhost-only switch: render the page on the demo context to design
          the signed-in layout. Never ships: import.meta.env.DEV is false in builds. */}
      {import.meta.env.DEV && (
        <div className="sdx-locked__devbar">
          <label>
            <input
              type="checkbox"
              checked={open}
              onChange={(e) => onToggle(e.target.checked)}
            />{' '}
            Demo data (localhost only)
          </label>
        </div>
      )}
      <div className={`sdx-locked${open ? ' sdx-locked--open' : ''}`}>
        {open ? (
          trio
        ) : (
          <>
            <div className="sdx-locked__blur" aria-hidden="true">
              {trio}
            </div>
            <div className="sdx-locked__veil">
              <div className="sdx-locked__box">
                <b>Your SoPoints</b>
                <p>Sign in to view</p>
                <a className="pf-btn" href={SODEX_SITE.points} target="_blank" rel="noopener noreferrer">
                  See yours on SoDEX
                </a>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
