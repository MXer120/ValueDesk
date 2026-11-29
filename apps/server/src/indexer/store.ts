/**
 * The leaderboard index on disk (SQLite, node:sqlite, WAL).
 *
 * One writer (the indexer, in-process in dev or `npm run indexer` in
 * production) and any number of readers (API processes) share one file. WAL
 * lets readers run while the writer commits, so a leaderboard request never
 * waits on the crawl. Everything the API needs is precomputed into `boards`;
 * a request is one indexed SELECT.
 *
 * ONLY THE WRITER CHANGES THE FILE. It sets the journal mode, applies the
 * schema, adds columns and migrates. A reader opens the file read-only
 * (`{ readOnly: true }`, indexer/reader.ts) and runs nothing that writes; a
 * file the writer has not brought to its schema yet reads as "no index yet"
 * (schemaReady).
 *
 * Tables:
 *   accounts      venue + address, SoDEX account id, label, account value
 *   fills         every indexed fill of every tracked trader (REST or stream)
 *   closes        closed positions (SoDEX win rate; HL derives it from fills)
 *   coverage      per trader and history kind: [from_t, to_t] held completely
 *   activity_day  per account and UTC day, from the public trade streams:
 *                 order count and volume for EVERY account that traded
 *   pnl_snap      window PnL / volume per account from the venue or computed
 *   cum_pnl_day   all-time PnL per account per day, for 90d / ytd over time
 *   trader_win    per venue and window: the ranking pools (top / worst few
 *                 hundred) plus every pool address's figures on the other
 *                 venues, so any set of venues can be netted per address
 *   boards        the finished top / worst hundreds
 *   board_meta    when each board was built and how complete it is
 *
 * The path is `VALUESCAN_INDEX_DB`, else next to the device key (outside the
 * synced project tree). Nothing here throws on a read; a missing or corrupt
 * file reads as "not indexed yet".
 *
 * RETENTION (2026-10-02). Raw `fills` and `closes` are kept for
 * `VALUESCAN_INDEX_RETAIN_DAYS` whole UTC days (default 100: the longest
 * rolling window, 90d, plus a margin). Older history lives only in `fill_day`:
 * one row per trader and UTC day with everything a window reads. The rule
 * (pruneStep, a few ms at a time):
 *   - a day older than the retention whose rows the trader's held range
 *     (`coverage`) says are COMPLETE is summed from its raw rows one last
 *     time, its day row is marked `frozen`, and only then its raw rows go, a
 *     slice at a time. A frozen day is final: nothing sums it again, and a row
 *     that arrives for it later is a re-read of a row already counted, so it
 *     is dropped;
 *   - a day the held range does not vouch for stays raw (a bounded leftover
 *     per trader: partial reach-back pages), so a later read can still finish it;
 *   - a wallet with no held range at all (stream prints of a wallet no read
 *     ever landed for) loses its old days outright, raw rows and day rows,
 *     and everything once it has been quiet for two weeks.
 * Windows that start inside the retention read their first, partial day from
 * the raw rows as before. `ytd` and `all` start on a day boundary, so they are
 * exact from the day rows alone. A window whose first day is frozen starts at
 * that day's 00:00 UTC (only possible when the retention is set below a
 * window's length). Held ranges are not touched, so a trader whose raw rows
 * were pruned is still "covered" for long windows.
 *
 * SPACE. A database created by this code uses `auto_vacuum = INCREMENTAL`:
 * freed pages go back to the OS in 1 MB slices (reclaimStep), never one
 * blocking VACUUM. A file created before that (auto_vacuum = 0) reuses its
 * freed pages - it stops growing but does not shrink - until the offline
 * `src/indexer/compact.ts` is run once with the indexer stopped.
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync, writevSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Checkpointer, type CheckpointStatus } from './checkpointer.js';
import { WarmPool, warmThreads, type ScanAnswer, type WarmActivity, type WarmBook, type WarmFill, type WarmLiq } from './warmPool.js';
import { DayScanPool, dayScanThreads, type DayScanResult } from './dayScanPool.js';
import {
  ACTIVITY_DAY, ACTIVITY_HOUR, CTL_WANT, FILL_UPSERT, LIQ_ADDR_INSERT, LIQ_CUR_DELETE, LIQ_CUR_INSERT, LIQ_LOG_INSERT, WRITER_DONE_META, COHORT_REV_META, MEMBER_PUT, STREAM_DROP, type MemberWire, WriterStopped, WriterThread, writerThreadOn,
  type ActivityWire, type LiqChangedWire, type LiqClosedWire, type WriterAnswer, type WriterPending, type WriterStatus,
} from './writerThread.js';
import { deviceKeyPath } from '../deviceKey.js';
import { VENUES, type BoardWindow, type Venue } from '../valuedesk/types.js';
import type { BoardFilter, Side } from './windows.js';
import { closeRuns, type CloseFill } from '../valuedesk/winRate.js';
import { mayPrune } from '../retention.js';

export const SCHEMA_VERSION = 1;
/** Meta keys: the newest t of cohort_series and cohort_mix (lastT). */
const SERIES_LAST_T_META = 'cohort_series_last_t';
/** Rows per transaction of a sliced cohort write (putCohortSeriesSliced / putCohortMixSliced). */
const COHORT_SLICE_ROWS = 500;
const COHORT_MIX_SLICE_ROWS = 50;
const MIX_LAST_T_META = 'cohort_mix_last_t';
const LIQ_HIST_LAST_T_META = 'liq_hist_last_t';
/** Rows of a wallet's range read at a time when its stream copies are dropped (dropStreamRowsAsync): at most, at least, first. */
/** Stream copies deleted per op of the writer thread (dropStreamOffThread). */
const DROP_IDS = 2_000;
const DROP_SCAN = 2_000;
const DROP_SCAN_MIN = 50;
const DROP_SCAN_FIRST = 250;
/** What one slice of dropStreamRowsAsync (its read and its delete) should take on the indexer's thread, in ms. */
export const DROP_SLICE_MS = 25;
/** Keys counted per read by fillCountAsync before the loop is let in. */
const FILL_COUNT_PAGE = 1_000;

/**
 * The next slice of dropStreamRowsAsync from how long the last one took: halved when it took over twice DROP_SLICE_MS,
 * doubled when under half of it. Each row of the range read costs a lookup of its `src` in the table (fills_t does not hold
 * it), and on rows out of the OS's cache that is milliseconds a row: 2,000 rows a read held the indexer's thread 10-17 s
 * (production stall profiles 2026-11-22 21:20, 2026-11-23 00:45 and 01:11).
 */
export function nextDropPage(page: number, ms: number): number {
  if (ms > 2 * DROP_SLICE_MS) return Math.max(DROP_SCAN_MIN, Math.floor(page / 2));
  if (ms < DROP_SLICE_MS / 2) return Math.min(DROP_SCAN, page * 2);
  return page;
}
/** The held rows read late (a handover) hand the thread back this often (ms). */
const HELD_SLICE_MS = 20;
/**
 * The writer connection's page cache at most, in KiB (PRAGMA cache_size). Its own memory: nothing else on the machine can
 * push it out, as a backup's reads did to the OS's cache (a 413 s stall, 2026-11-05). Taken as used; the server has 46 GB.
 */
export const WRITER_CACHE_KB = 1024 * 1024; // 6 GB until 2026-11-25: two connections write, so each one's cache is emptied by the other's commits, and 12 GB were the OS's cache to lose
// With the writer thread (writerThread.ts) two connections write, and SQLite empties a connection's page cache whenever the
// other commits. PRAGMA mmap_size was tried against that on 2026-11-09 (writeBench.ts -mmap modes) and is NOT set: node's
// SQLite is built with SQLITE_MAX_MMAP_SIZE 0x7fff0000, so only the first 2 GiB of the 50 GB file could be mapped, and on
// the bench's 1.6 GB file (all of it mapped) it cut the reads' p99 from 0.5-0.85 ms to 0.37-0.41 ms but not the board-like
// reads' (p99 1.8-4.2 ms against 2.2-3.4 ms). It would also turn a disk read error into SIGBUS instead of an SQLite error.

export function defaultDbPath(): string {
  return process.env.VALUESCAN_INDEX_DB?.trim() || join(dirname(deviceKeyPath()), 'valuescan-index.db');
}

/**
 * THE LEVEL CHANGE LOG'S OWN FILE (2026-11-12). liq_addr, liq_log and liq_cur were in the index file. A writer thread
 * transaction there waits for every write of the indexer's thread: the two share one write lock, and the thread gives way
 * to each of them (writerThread.ts ctl[WANT]). On 2026-11-12 a quarter-hour step of 45,807 rows took 574 s, about 80 rows
 * a second, while the same rows go in at 0.12-0.18 ms each with the lock to themselves (measured on a 20M-row copy of the
 * table). In a file of their own they have a write lock of their own: the writer thread writes them on a second connection
 * and gives way to nothing.
 *
 * A file whose index still holds liq_log (one from before, until tools/liqSplit.ts has moved the rows during an indexer
 * stop) keeps the tables there and is written exactly as before. liqSplit.ts renames them liq_*_old in the index; they stay
 * until the owner says they can go.
 */
export function liqDbPath(indexPath: string): string {
  if (indexPath === ':memory:') return ':memory:';
  const env = process.env.VALUESCAN_LIQ_DB?.trim();
  if (env) return env;
  return indexPath.endsWith('.db') ? `${indexPath.slice(0, -3)}-liq.db` : `${indexPath}-liq`;
}

/** The level change log's writer-thread page cache, KiB (VALUESCAN_LIQ_CACHE_MB, default 2 GB; the server has 46 GB). */
export function liqCacheKb(): number {
  const mb = Number(process.env.VALUESCAN_LIQ_CACHE_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : 2048) * 1024;
}

/**
 * Every position's liquidation level as a change log (cohortTracker.ts logLevels), for the history's wallet filter: a row
 * when a position opens, flips, closes (usd 0) or its level or size moves past LIQ_LOG_MOVE / USD_LOG_MOVE, at the
 * history's 15-minute steps. Addresses by id. From 2026-10-29 a row also keeps the position as it stood: the venue's
 * symbol, signed size, entry, the mark then, isolated or cross with its leverage, the account's perps equity and cross
 * cash, and when its book was last read (null before).
 */
export const LIQ_SCHEMA = `
CREATE TABLE IF NOT EXISTS liq_addr (id INTEGER PRIMARY KEY, address TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS liq_log (
  aid INTEGER NOT NULL, coin TEXT NOT NULL, venue INTEGER NOT NULL, t INTEGER NOT NULL,
  side INTEGER NOT NULL, liq REAL NOT NULL, usd INTEGER NOT NULL,
  sym TEXT, sz REAL, entry REAL, mark REAL, iso INTEGER, lev REAL, eq REAL, cash REAL, read_at INTEGER,
  PRIMARY KEY (aid, coin, venue, t)) WITHOUT ROWID;
-- Who sat in one price cell at one time (liqAt): every row of a coin by level, then each
-- position's state at that time by its key.
CREATE INDEX IF NOT EXISTS liq_log_cell ON liq_log (coin, liq, t);
-- The last logged state of every open position: what the next step compares with, across a restart.
CREATE TABLE IF NOT EXISTS liq_cur (
  aid INTEGER NOT NULL, coin TEXT NOT NULL, venue INTEGER NOT NULL,
  side INTEGER NOT NULL, liq REAL NOT NULL, usd INTEGER NOT NULL, t INTEGER NOT NULL,
  PRIMARY KEY (aid, coin, venue)) WITHOUT ROWID;
`;
/** liq_log's columns added after it was made: an index file from before has them added (LIQ_SCHEMA has them). */
export const LIQ_ADDED_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ['sym', 'TEXT'], ['sz', 'REAL'], ['entry', 'REAL'], ['mark', 'REAL'], ['iso', 'INTEGER'], ['lev', 'REAL'], ['eq', 'REAL'], ['cash', 'REAL'], ['read_at', 'INTEGER'],
];
/** liq_log's columns in order: what liqSplit.ts copies. */
export const LIQ_LOG_COLS = 'aid, coin, venue, t, side, liq, usd, sym, sz, entry, mark, iso, lev, eq, cash, read_at';

/** Whether `db`'s main file has table `name`. */
export function hasTable(db: DatabaseSync, name: string): boolean {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

/** History kinds a coverage row can describe. HL has one fill history; SoDEX one per engine plus closes. */
export type HistoryKind = 'fills' | 'perps' | 'spot' | 'closes';

/** What a liquidation change log row keeps about its position besides side, level and size (null: not known, or a row before 2026-10-29). */
export interface LiqLogExtra {
  /** The venue's symbol ("BTC", "xyz:TSLA", "BTC-USD"). */
  sym?: string | null;
  /** Signed size in the coin (long > 0). */
  sz?: number | null;
  entry?: number | null;
  /** The mark price at the row's time. */
  mark?: number | null;
  /** Isolated (true) or cross (false). */
  iso?: boolean | null;
  /** The leverage the venue margins it at. */
  lev?: number | null;
  /** The account's perps equity, and the cross cash its liquidation prices are figured from. */
  eq?: number | null;
  cash?: number | null;
  /** When the account's book was last read from the venue (a print moves it in between). */
  readAt?: number | null;
}

/** One position as it stood at a time, with when its run began and what happened next (store.liqAt). */
export interface LiqAtRow {
  aid: number;
  address: string;
  venue: number;
  /** The row in force: its time, side (1 long, -1 short), level, USD at the level. */
  t: number;
  side: number;
  liq: number;
  usd: number;
  sym: string | null;
  sz: number | null;
  entry: number | null;
  mark: number | null;
  /** 1 isolated, 0 cross, null not known. */
  iso: number | null;
  lev: number | null;
  eq: number | null;
  cash: number | null;
  readAt: number | null;
  /** When this run of the position began (its first row after its last close). */
  since: number;
  /** Its next row after the time asked (usd 0: it closed), or null: unchanged since. */
  next: { t: number; side: number; liq: number; usd: number; mark: number | null } | null;
}

export interface FillRow {
  venue: Venue;
  address: string;
  /** Unique per venue and account: HL `tid`, SoDEX `${symbol}:${tradeID}`. */
  id: string;
  t: number;
  symbol: string;
  /** +1 bought, -1 sold (this account's side). */
  side: 1 | -1;
  px: number;
  sz: number;
  fee: number | null;
  closedPnl: number | null;
  oid: string | null;
  /** 0 = public stream (no order id / fee / pnl yet), 1 = REST. */
  src: 0 | 1;
}

/** A raw fills row as walletFillRows reads it (side +1 bought, -1 sold). */
export interface WalletFillRow {
  id: string;
  t: number;
  symbol: string;
  side: number;
  px: number;
  sz: number;
  fee: number | null;
  closed_pnl: number | null;
  oid: string | null;
  /** 1: from the venue's REST answer; 0: a public-stream print (indexer/walletFills.ts answers REST rows only). */
  src: number;
}

export interface CloseRow {
  venue: Venue;
  address: string;
  id: string;
  /** When the position closed. */
  t: number;
  /** When it opened, if known. */
  openedT: number | null;
  symbol: string;
  pnl: number;
}

export interface Coverage {
  fromT: number;
  toT: number;
  /** Nothing older than fromT exists or is reachable (history start, or the venue's cap). */
  exhausted: boolean;
  /** The venue's cap was hit: counts older than fromT are a lower bound. */
  capped: boolean;
  restAt: number;
}

export interface BoardRow {
  rank: number;
  venue: Venue;
  address: string;
  label: string | null;
  accountId: number | null;
  pnl: number;
  volume: number | null;
  trades: number | null;
  tradesCapped: boolean;
  winRate: number | null;
  /** The win rate covers every close in the window (else an estimate from `winCloses`). */
  winExact?: boolean;
  winCloses?: number | null;
  /** An estimate's oldest held close. */
  winFrom?: number | null;
  /** Rank then minus rank now, against the board's snapshot about a day earlier (board_meta.rank_since). */
  rankChange?: number | null;
  accountValue: number | null;
  assets: string[];
}

/** Per venue, window and address: the figures every surface reads (screener, cohorts, Scan). */
export interface TraderStatsRow {
  venue: Venue;
  window: BoardWindow;
  address: string;
  trades: number | null;
  tradesExact: boolean;
  wins: number;
  closes: number;
  winExact: boolean;
  winFrom: number | null;
  at: number;
}

/** One address on one venue in one window, as the netted ranking needs it. */
export interface TraderWin {
  venue: Venue;
  address: string;
  /** In that venue's top or worst pool, or 'x' = only here as another venue's pool member. */
  pool: 'top' | 'worst' | 'x';
  pnl: number;
  volume: number | null;
  /** Trades in the window, as far as known. */
  trades: number | null;
  /** `trades` is the full count (the window is covered), not a lower bound. */
  exact: boolean;
  wins: number | null;
  closes: number | null;
  /** wins / closes cover every close in the window. */
  winExact?: boolean;
  accountValue: number | null;
  label: string | null;
  assets: string[];
}

export interface NetRow {
  address: string;
  venues: Venue[];
  pnl: number;
  volume: number | null;
  trades: number | null;
  exact: boolean;
  wins: number | null;
  closes: number | null;
  /** Every venue's wins / closes cover the whole window. */
  winExact: boolean;
  accountValue: number | null;
  label: string | null;
  assets: string[];
  /** The SoDEX account id, when SoDEX is one of the venues (its curve is read by id). */
  accountId?: number | null;
}

export interface BoardMeta {
  venue: Venue;
  window: BoardWindow;
  side: Side;
  filter: BoardFilter;
  updatedAt: number;
  sourceAt: number;
  complete: boolean;
  /** Candidates still waiting for a trade check. */
  pending: number;
  /** Candidates looked at to fill the board. */
  scanned: number;
  note: string | null;
  /** When the ranks `rankChange` compares against were taken (null = no snapshot old enough yet). */
  rankSince?: number | null;
}

/** A cohort member: all-time PnL (membership), equity, and its PnL per page range. */
export interface CohortMemberRow {
  address: string;
  pnl: number | null;
  equity: number | null;
  label: string | null;
  pnl1d?: number | null;
  pnl7d?: number | null;
  pnl30d?: number | null;
}

/** A cohort wallet's PnL read from the venue itself (store.putCohortPnl). */
export interface CohortPnlRow {
  address: string;
  pnl: number | null;
  pnl1d: number | null;
  pnl7d: number | null;
  pnl30d: number | null;
}

export interface WindowStats {
  trades: number;
  volume: number;
  assets: string[];
  wins: number;
  closes: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort_pnl_flow (address TEXT PRIMARY KEY, flow REAL NOT NULL, u0 REAL NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS accounts (
  venue TEXT NOT NULL, address TEXT NOT NULL, account_id INTEGER, label TEXT,
  account_value REAL, av_at INTEGER,
  PRIMARY KEY (venue, address)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS accounts_id ON accounts (venue, account_id);
CREATE TABLE IF NOT EXISTS fills (
  venue TEXT NOT NULL, address TEXT NOT NULL, id TEXT NOT NULL, t INTEGER NOT NULL,
  symbol TEXT NOT NULL, side INTEGER NOT NULL, px REAL NOT NULL, sz REAL NOT NULL,
  fee REAL, closed_pnl REAL, oid TEXT, src INTEGER NOT NULL,
  PRIMARY KEY (venue, address, id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS fills_t ON fills (venue, address, t);
CREATE TABLE IF NOT EXISTS fill_day (
  venue TEXT NOT NULL, address TEXT NOT NULL, day INTEGER NOT NULL,
  trades INTEGER NOT NULL, volume REAL NOT NULL, closes INTEGER NOT NULL, wins INTEGER NOT NULL, syms TEXT NOT NULL,
  PRIMARY KEY (venue, address, day)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fill_agg (
  venue TEXT NOT NULL, address TEXT NOT NULL, built_at INTEGER NOT NULL,
  PRIMARY KEY (venue, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS closes (
  venue TEXT NOT NULL, address TEXT NOT NULL, id TEXT NOT NULL, t INTEGER NOT NULL,
  opened_t INTEGER, symbol TEXT NOT NULL, pnl REAL NOT NULL,
  PRIMARY KEY (venue, address, id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS closes_t ON closes (venue, address, t);
CREATE TABLE IF NOT EXISTS coverage (
  venue TEXT NOT NULL, address TEXT NOT NULL, kind TEXT NOT NULL,
  from_t INTEGER NOT NULL, to_t INTEGER NOT NULL, exhausted INTEGER NOT NULL,
  capped INTEGER NOT NULL, rest_at INTEGER NOT NULL,
  PRIMARY KEY (venue, address, kind)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS activity_hour (
  venue TEXT NOT NULL, acct TEXT NOT NULL, hour INTEGER NOT NULL,
  trades INTEGER NOT NULL, volume REAL NOT NULL,
  PRIMARY KEY (venue, hour, acct)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS activity_hour_acct ON activity_hour (venue, acct, hour);
CREATE TABLE IF NOT EXISTS activity_day (
  venue TEXT NOT NULL, acct TEXT NOT NULL, day INTEGER NOT NULL,
  trades INTEGER NOT NULL, volume REAL NOT NULL,
  PRIMARY KEY (venue, day, acct)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS activity_day_acct ON activity_day (venue, acct, day);
CREATE TABLE IF NOT EXISTS pnl_snap (
  venue TEXT NOT NULL, win TEXT NOT NULL, address TEXT NOT NULL,
  pnl REAL NOT NULL, volume REAL, snapshot INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (venue, win, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cum_pnl_day (
  venue TEXT NOT NULL, day INTEGER NOT NULL, address TEXT NOT NULL, pnl REAL NOT NULL,
  PRIMARY KEY (venue, day, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS trader_win (
  venue TEXT NOT NULL, win TEXT NOT NULL, address TEXT NOT NULL,
  pool TEXT NOT NULL, pnl REAL NOT NULL, volume REAL, trades INTEGER, exact INTEGER NOT NULL,
  wins INTEGER, closes INTEGER, account_value REAL, label TEXT, assets TEXT NOT NULL,
  PRIMARY KEY (venue, win, address)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS trader_win_addr ON trader_win (win, address);
CREATE TABLE IF NOT EXISTS boards (
  venue TEXT NOT NULL, win TEXT NOT NULL, side TEXT NOT NULL, filter TEXT NOT NULL,
  rank INTEGER NOT NULL, address TEXT NOT NULL, label TEXT, account_id INTEGER,
  pnl REAL NOT NULL, volume REAL, trades INTEGER, trades_capped INTEGER NOT NULL,
  win_rate REAL, account_value REAL, assets TEXT NOT NULL,
  PRIMARY KEY (venue, win, side, filter, rank)) WITHOUT ROWID;
DROP TABLE IF EXISTS cohort_pos;
CREATE TABLE IF NOT EXISTS cohort_member (
  venue TEXT NOT NULL, address TEXT NOT NULL, pnl REAL, equity REAL, label TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (venue, address)) WITHOUT ROWID;
-- Members that left a venue's set (dropCohortMembers): kept, as they were when they left - nothing is
-- deleted without the owner's word (retention.ts).
CREATE TABLE IF NOT EXISTS cohort_member_gone (
  venue TEXT NOT NULL, address TEXT NOT NULL, pnl REAL, equity REAL, label TEXT, at INTEGER NOT NULL,
  pnl_1d REAL, pnl_7d REAL, pnl_30d REAL, gone_at INTEGER NOT NULL,
  PRIMARY KEY (venue, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort_book (
  venue TEXT NOT NULL, address TEXT NOT NULL, equity REAL, positions TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (venue, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort_mark (
  key TEXT PRIMARY KEY, px REAL NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort_mix (
  scope TEXT NOT NULL, cohort TEXT NOT NULL, t INTEGER NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (scope, cohort, t)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort_pnl (
  venue TEXT NOT NULL, address TEXT NOT NULL, pnl REAL, pnl_1d REAL, pnl_7d REAL, pnl_30d REAL, at INTEGER NOT NULL,
  PRIMARY KEY (venue, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort_series (
  scope TEXT NOT NULL, cohort TEXT NOT NULL, t INTEGER NOT NULL, lng REAL NOT NULL, shrt REAL NOT NULL,
  wallets INTEGER NOT NULL, covered INTEGER NOT NULL,
  PRIMARY KEY (scope, cohort, t)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS cohort_hist (
  span INTEGER NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (span, kind, key)) WITHOUT ROWID;
-- The level change log (liq_addr, liq_log, liq_cur) is in a file of its own: LIQ_SCHEMA.
CREATE TABLE IF NOT EXISTS liq_hist (
  coin TEXT NOT NULL, t INTEGER NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (coin, t)) WITHOUT ROWID;
-- Each snapshot's fine layers (levels.ts FineSnap: a tenth and a hundredth of its step near the
-- price, exact from the live engine), deflated JSON: the historical view's $10 and $1 on BTC.
CREATE TABLE IF NOT EXISTS liq_hist_fine (
  coin TEXT NOT NULL, t INTEGER NOT NULL, data BLOB NOT NULL,
  PRIMARY KEY (coin, t)) WITHOUT ROWID;
-- Since 2026-11-01 evening, in its place: the fine layers over the snapshot's whole range (a tenth
-- of its step and the coin's tick), cut into price bands [lo, hi) (levels.ts fineBands), each a
-- deflated FineSnap: a window reads only the bands it overlaps. liq_hist_fine keeps the day before.
CREATE TABLE IF NOT EXISTS liq_hist_fine_band (
  coin TEXT NOT NULL, t INTEGER NOT NULL, lo REAL NOT NULL, hi REAL NOT NULL, data BLOB NOT NULL,
  PRIMARY KEY (coin, t, lo)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS liq_now (
  coin TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS board_meta (
  venue TEXT NOT NULL, win TEXT NOT NULL, side TEXT NOT NULL, filter TEXT NOT NULL,
  updated_at INTEGER NOT NULL, source_at INTEGER NOT NULL, complete INTEGER NOT NULL,
  pending INTEGER NOT NULL, scanned INTEGER NOT NULL, note TEXT,
  PRIMARY KEY (venue, win, side, filter)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS board_rank (
  venue TEXT NOT NULL, win TEXT NOT NULL, side TEXT NOT NULL, filter TEXT NOT NULL, t INTEGER NOT NULL,
  address TEXT NOT NULL, rank INTEGER NOT NULL,
  PRIMARY KEY (venue, win, side, filter, t, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS trader_stats (
  venue TEXT NOT NULL, win TEXT NOT NULL, address TEXT NOT NULL,
  trades INTEGER, trades_exact INTEGER NOT NULL, wins INTEGER NOT NULL, closes INTEGER NOT NULL,
  win_exact INTEGER NOT NULL, win_from INTEGER, at INTEGER NOT NULL,
  PRIMARY KEY (venue, win, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ext_index (
  venue TEXT NOT NULL, idx TEXT NOT NULL, address TEXT NOT NULL,
  PRIMARY KEY (venue, idx)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS ext_index_addr ON ext_index (venue, address);
CREATE TABLE IF NOT EXISTS unranked (
  venue TEXT NOT NULL, win TEXT NOT NULL, address TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (venue, win, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fill_prune (
  venue TEXT NOT NULL, address TEXT NOT NULL, lo INTEGER NOT NULL, hi INTEGER NOT NULL,
  PRIMARY KEY (venue, address)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS fill_dirty (
  venue TEXT NOT NULL, address TEXT NOT NULL, day INTEGER NOT NULL,
  PRIMARY KEY (venue, address, day)) WITHOUT ROWID;
`;

/** Columns added after a table first shipped: [table, column, type]. */
const ADDED_COLUMNS: ReadonlyArray<[string, string, string]> = [
  ['boards', 'win_exact', 'INTEGER'],
  ['boards', 'win_closes', 'INTEGER'],
  ['boards', 'win_from', 'INTEGER'],
  ['boards', 'rank_change', 'INTEGER'],
  ['board_meta', 'rank_since', 'INTEGER'],
  ['trader_win', 'win_exact', 'INTEGER'],
  ['cohort_member', 'pnl_1d', 'REAL'],
  ['cohort_member', 'pnl_7d', 'REAL'],
  ['cohort_member', 'pnl_30d', 'REAL'],
  // Hyperliquid perp equity of a unified / portfolio-margin account (its spot
  // stablecoins), and when a read last looked at the spot state (cohortSource.ts).
  ['cohort_book', 'collateral', 'REAL'],
  ['cohort_book', 'spot_at', 'INTEGER'],
  // The account's cross cash for its liquidation prices (valuedesk/liquidations/math.ts).
  ['cohort_book', 'cash', 'REAL'],
  // What a day row must carry once its raw rows are gone (retention): how many
  // fills it had, their realised PnL net of fees, the first one's time, the
  // newest position-open among its SoDEX closes - and whether it is final.
  ['fill_day', 'fills', 'INTEGER'],
  ['fill_day', 'net', 'REAL'],
  ['fill_day', 'first_t', 'INTEGER'],
  ['fill_day', 'open_max', 'INTEGER'],
  ['fill_day', 'frozen', 'INTEGER'],
  // 2 = every live day row of the trader carries `fills` and `net` (built by this code).
  ['fill_agg', 'def', 'INTEGER'],
  // 1 = rebuilt from the venues' funding history for hours the index did not record (cohortRebuild.ts).
  ['cohort_series', 'src', 'INTEGER NOT NULL DEFAULT 0'],
  ['cohort_mix', 'src', 'INTEGER NOT NULL DEFAULT 0'],
];

/** Every table the schema creates (what a reader checks for: schemaReady). */
const SCHEMA_TABLES: readonly string[] = [...SCHEMA.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]!);

/**
 * THE COHORT TABLES' WRITE SEQUENCE (2026-10-31). Every row put into cohort_member or cohort_book
 * carries `rev`, one number counted up over both tables (meta COHORT_REV_META), and every member
 * removed leaves a tombstone with the next number (cohort_tomb). So the API reads only what changed
 * since its last load (indexer/read.ts) instead of paging all ~1M rows out every minute: that load was
 * 56% of the API's thread on 2026-10-31 and held it at 96-133% of a core.
 *
 * Kept apart from SCHEMA / ADDED_COLUMNS on purpose: those gate schemaReady, and an API started
 * before the indexer has migrated would read "no index" until it had. A reader finds the sequence
 * by its epoch in meta instead (cohortRevState) and loads in full until it is there.
 *
 * ALTER TABLE ... ADD COLUMN with a constant default rewrites nothing (SQLite keeps the default in
 * the schema); the two indexes are one pass over each table at the first start.
 */
/** The version of one venue's trader_win rows for a window (writeTraderWin moves it; traderWinVersion reads it). */
const TRADER_WIN_META = (venue: Venue, window: BoardWindow): string => `tw|${venue}|${window}`;
/** A new number whenever the sequence starts over (a fresh file, a restored one): a reader then loads in full. */
const COHORT_REV_EPOCH_META = 'cohort_rev_epoch';
/** The newest tombstone pruned: a reader whose last load is older has missed removals and loads in full. */
const COHORT_TOMB_FLOOR_META = 'cohort_tomb_floor';
/** Tombstones are kept this long: the API loads every minute, so an hour is sixty loads of margin. */
export const COHORT_TOMB_KEEP_MS = 60 * 60_000;
const COHORT_REV_SCHEMA = `
CREATE TABLE IF NOT EXISTS cohort_tomb (
  venue TEXT NOT NULL, kind TEXT NOT NULL, address TEXT NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (venue, kind, address)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS cohort_tomb_rev ON cohort_tomb (venue, rev);
CREATE INDEX IF NOT EXISTS cohort_member_rev ON cohort_member (venue, rev);
CREATE INDEX IF NOT EXISTS cohort_book_rev ON cohort_book (venue, rev);
`;

/** Where the cohort tables' write sequence stands (cohortRevState). */
export interface CohortRevState {
  /** The last number handed out: every row and tombstone up to it is committed. */
  rev: number;
  /** Tombstones up to this number are pruned. */
  floor: number;
  epoch: string;
}

/** A tombstone: `kind` 'm' a member row removed, 'b' a book row (none are removed yet). */
export interface CohortTomb {
  kind: 'm' | 'b';
  address: string;
  rev: number;
}

/**
 * The close definition the day aggregates were built with (valuedesk/winRate.ts).
 *   1 (none recorded)  one close per order id
 *   2                  runs of reducing fills
 *   3                  as 2, and a REST fill with no realised PnL (Lighter sends
 *                      null, not 0, on an opening fill) ends a run
 *   4                  the same closes. Every trader is re-summed once, because the
 *                      stored day rows had drifted from their fills: a day's "sum me
 *                      again" mark lived in memory and died with every restart, and a
 *                      SoDEX build started at the first fill, not the first close.
 *                      Measured 2026-10-02: the rows held 1% (Arcus, Lighter) to 5%
 *                      (Hyperliquid) fewer trades than the fills, 10% fewer
 *                      Hyperliquid closes and 13% fewer SoDEX closes. Every row now
 *                      also carries `fills` / `net` (retention)
 */
export const CLOSES_DEF = '4';

const DAY = 86_400_000;
/** While a trader's aggregates build, trade counts stop here (the boards only test for > 1). */
const PARTIAL_CAP = 1_000;

/** The SQL twin of windows.ts `tradeKey`. */
const ORDER_KEY = `t || '|' || symbol || '|' || side`;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A wallet's book as the cohort tables hold it. */
export interface CohortBookRow {
  /** The read's perps account value (on Hyperliquid / trade.xyz: that dex's own margin book). */
  equity: number | null;
  positions: Array<BookPosition>;
  at: number;
  /** Hyperliquid: a unified / portfolio-margin account's stablecoin collateral (model.ts perpEquity); null = standard, or not looked at. */
  collateral: number | null;
  /** Hyperliquid: when the read looked at the spot state (null = it did not). */
  spotAt: number | null;
  /** The account's cross cash for its liquidation prices (liquidations/math.ts); null = not known. */
  cash: number | null;
}

/** A book's position; `iso` / `lev` / `fix` as liquidations/math.ts LiqPos (absent on a cross position). */
export interface BookPosition {
  symbol: string;
  szi: number;
  entry: number | null;
  iso?: number | null;
  lev?: number | null;
  fix?: number | null;
}

/** [symbol, szi, entry] and, when the position has any, {i, l, f} (iso, lev, fix; `i` present = isolated). */
function bookEntry(p: BookPosition): unknown[] {
  const e: unknown[] = [p.symbol, p.szi, p.entry];
  if (p.iso !== undefined || p.fix != null) {
    const x: Record<string, number | null> = {};
    if (p.iso !== undefined) { x.i = p.iso; x.l = p.lev ?? null; }
    if (p.fix != null) x.f = p.fix;
    e.push(x);
  }
  return e;
}

const memberRow = (r: Record<string, unknown>): CohortMemberRow => ({
  address: r.address as string,
  pnl: num(r.pnl), equity: num(r.equity), label: typeof r.label === 'string' ? r.label : null,
  pnl1d: num(r.pnl_1d), pnl7d: num(r.pnl_7d), pnl30d: num(r.pnl_30d),
});

function bookRow(r: Record<string, unknown>): CohortBookRow {
  let positions: CohortBookRow['positions'] = [];
  try {
    const x = JSON.parse(String(r.positions ?? '[]'));
    if (Array.isArray(x)) {
      positions = x.flatMap((e): BookPosition[] => {
        if (!(Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number')) return [];
        const p: BookPosition = { symbol: e[0], szi: e[1], entry: typeof e[2] === 'number' ? e[2] : null };
        const x = e[3] as { i?: number | null; l?: number | null; f?: number | null } | undefined;
        if (x && typeof x === 'object') {
          if ('i' in x) { p.iso = typeof x.i === 'number' ? x.i : null; p.lev = typeof x.l === 'number' ? x.l : null; }
          if (typeof x.f === 'number') p.fix = x.f;
        }
        return [p];
      });
    }
  } catch { /* none */ }
  return { equity: num(r.equity), positions, at: Number(r.at) || 0, collateral: num(r.collateral), spotAt: num(r.spot_at), cash: num(r.cash) };
}

/**
 * One trader's UTC day. `fills` / `net` (realised PnL minus fees) / `firstT`
 * stand in for the raw rows once those are pruned; `openMax` is the newest
 * position-open among the day's SoDEX closes (closeEvidence).
 */
type DayAgg = {
  trades: number; volume: number; closes: number; wins: number; syms: Map<string, number>;
  fills: number; net: number; firstT: number | null; openMax: number | null;
};
/** A day being summed: distinct trades so far (plus the ones at `lastT`), volume, markets, REST fills for closes. */
type DayAcc = {
  trades: number; lastT: number; atT: Set<string>; volume: number; syms: Map<string, number>; rest: CloseFill[];
  fills: number; pnl: number; fee: number; firstT: number;
  /** The day's closes, once the scan has passed it (`rest` is emptied then). */
  runs?: { closes: number; wins: number };
};
type ScanRow = { t: number; symbol: string; side: number; v: number; closed_pnl: number | null; fee: number | null; src: number };
/**
 * A resumable scan of one trader's fills over [from, to), `cursor` = where it
 * goes on, `day` = the day it is in. `touched` = days that got rows while a
 * build was in flight: summed again once it has landed.
 */
type ScanJob = { venue: Venue; address: string; from: number; to: number; cursor: number; day: number; days: Map<number, DayAcc>; touched: Set<number>; seen: number; noKeep?: boolean; keep?: ScanRow[] };
/**
 * A finished day's fills from some time on, as the scan ate them (partialDayAsync): a later start
 * in that day is summed from these, not read again. `sym` indexes `syms`; null PnL and fee are NaN.
 */
type HeldRows = { ver: number; from: number; n: number; t: Float64Array; v: Float64Array; pnl: Float64Array; fee: Float64Array; side: Int8Array; src: Int8Array; sym: Uint16Array; syms: string[]; pre?: number };
/**
 * Rows held for partial days, in all and per day (~45 bytes a row, off the JS heap but for the names).
 *
 * The total must exceed what one board pass reads. A pass reads its candidates in the same order every
 * time and the oldest go first, so just below that size nearly nothing is found when it is wanted and
 * every read goes back to the fills: 6,000,000 stood full on 2026-11-05, 45% of the thread was these
 * scans, and builds went from 1-3 min to 96 min. Whether it holds: heldPartials in the status (evicted).
 */
const HELD_ROWS_MAX = 30_000_000;
const HELD_DAY_MAX = 5_000_000;
/**
 * Rows read ahead for the day after 00:00 UTC (prereadDays), held ON TOP of HELD_ROWS_MAX until a build first uses them
 * (`pre` = when read): counted in the cap, they would push out the first days today's builds still read, and at the
 * cap's edge that thrashes (above). Not used within PRE_KEEP_MS: they count like any other held day again.
 */
const PREREAD_ROWS_MAX = 20_000_000;
const PRE_KEEP_MS = 4 * 3_600_000;

/** Rows as the held cache keeps them, or null when the arrays could not give one back as it was read. */
function packHeld(ver: number, from: number, rows: ScanRow[]): HeldRows | null {
  const n = rows.length;
  const h: HeldRows = {
    ver, from, n, t: new Float64Array(n), v: new Float64Array(n), pnl: new Float64Array(n), fee: new Float64Array(n),
    side: new Int8Array(n), src: new Int8Array(n), sym: new Uint16Array(n), syms: [],
  };
  const ix = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const r = rows[i]!;
    if (!Number.isInteger(r.side) || r.side < -128 || r.side > 127 || (r.src !== 0 && r.src !== 1)) return null;
    let k = ix.get(r.symbol);
    if (k === undefined) {
      if (h.syms.length >= 65_535) return null;
      ix.set(r.symbol, (k = h.syms.length));
      h.syms.push(r.symbol);
    }
    h.t[i] = r.t; h.v[i] = r.v; h.pnl[i] = r.closed_pnl ?? Number.NaN; h.fee[i] = r.fee ?? Number.NaN;
    h.side[i] = r.side; h.src[i] = r.src; h.sym[i] = k;
  }
  return h;
}
/**
 * The held rows written beside the index when the writer stops and read back when the next one
 * starts. Tied to the scan's own SQL: a release that reads the fills differently starts cold.
 */
const HELD_FILE = 'held-partial-days.bin';
/** Arrays per writev call (IOV_MAX on Linux is 1,024). */
const HELD_IOV = 1_024;
const HELD_FORMAT = 'held-1|SELECT t, symbol, side, px * sz AS v, closed_pnl, fee, src FROM fills ORDER BY t';
/** Rows per scan step: a few ms of work. */
const SCAN_CHUNK = 1_000;
/** A dirty day larger than this is summed in the background instead of at once. */
const SYNC_DAY_ROWS = 3_000;
/** Kept day sums to go on from (liveDays): a trader-day each, today's and yesterday's. */
const LIVE_DAYS_MAX = 20_000;

/** Hyperliquid's HIP-3 dex "xyz": its fills and held ranges are mirrored under `tradexyz`. */
const XYZ = 'xyz:';

// --- retention ---------------------------------------------------------------------------------

/**
 * The earliest time a fill or close may carry: before any venue here existed.
 * 0, seconds read as milliseconds and the like fall below it (Arcus answered
 * `createdAt: 0` for 13 fills, 2026-10-02: they sat on 1 January 1970 and made
 * a trader's history span 20,728 days).
 */
export const MIN_ROW_T = Date.UTC(2020, 0, 1);
/** A row may be this far ahead of this machine's clock (microseconds read as milliseconds are millennia ahead). */
const MAX_AHEAD_MS = DAY;
/** `t` exclusive upper bound meaning "no upper bound". */
const END = Number.MAX_SAFE_INTEGER;

export const RETAIN_DAYS_DEFAULT = 100;
/** Below this the 7d window would lose raw rows of its first day. */
export const RETAIN_DAYS_MIN = 8;

/**
 * Whole UTC days of raw fills and closes kept (`VALUESCAN_INDEX_RETAIN_DAYS`).
 * 100 keeps every rolling window (the longest is 90d) exact to the
 * millisecond; `ytd` and `all` are exact at any value. Below 91 the 90d
 * window - below 31 the 30d one too - starts at 00:00 UTC of its first day.
 */
export function retainDays(): number {
  const n = Math.floor(Number(process.env.VALUESCAN_INDEX_RETAIN_DAYS));
  return Number.isFinite(n) && n > 0 ? Math.min(36_500, Math.max(RETAIN_DAYS_MIN, n)) : RETAIN_DAYS_DEFAULT;
}

/**
 * The days of a trader its held range says are complete, among those before
 * `keepDay`: [lo, hi), or null. A day is complete when the range starts at or
 * before its first millisecond (or nothing older exists: `exhausted`) and
 * ends after its last. `minT` = the trader's oldest raw row.
 */
export function settledDays(cov: { fromT: number; toT: number; exhausted: boolean }, minT: number, keepDay: number): { lo: number; hi: number } | null {
  const minDay = Math.floor(minT / DAY);
  const lo = cov.exhausted ? minDay : Math.max(minDay, Math.ceil(cov.fromT / DAY));
  const hi = Math.min(keepDay, Math.floor(cov.toT / DAY));
  return lo < hi ? { lo, hi } : null;
}

/** `fill_agg.def`: the trader's live day rows carry `fills` and `net`. */
const AGG_COLS = 2;
/** Days frozen per job: bounds what one job keeps in memory and writes in one transaction. */
const JOB_DAYS = 31;
/** Raw rows of a forgotten trader deleted at once; the rest go in slices (pruneStep). */
const FORGET_INLINE_ROWS = 2_000;
/** Stream rows of a wallet that was never indexed are dropped once its newest is this old. */
const UNINDEXED_KEEP_MS = 14 * DAY;
/** The whole table is looked through for old rows this often (and at every UTC day change). */
const SWEEP_EVERY_MS = 6 * 60 * 60_000;
/** Free pages kept for the next inserts before any are handed back to the OS (64 MB at 4 KiB). */
const FREE_RESERVE_PAGES = 16_384;
/** Pages handed back per reclaim step (1 MB). */
const RECLAIM_PAGES = 256;
/**
 * The WAL file is cut back to this when it starts over (it had grown to 359 MB and stayed there). Above what one round
 * of the checkpoint thread leaves in it (checkpointer.ts RESTART_FRAMES): frames then overwrite the file in place, at 6 us
 * a write on production's disk against 250 us for one that extends the file. With 128 MB here and the WAL at 1.6 GB, the
 * writer's thread was up to 44% in the kernel (2026-11-06).
 */
const WAL_LIMIT_BYTES = 1024 * 1024 * 1024;
/**
 * How long the writer waits for the write lock. Until now no one else ever held it; the checkpoint thread now does, briefly,
 * for a full checkpoint. Past Checkpointer's HUNG_MS, so a hung thread is ended first: an error here would lose a write.
 */
const WRITER_BUSY_MS = 200_000;
/** A write transaction part (lock wait, body, commit) longer than this is logged (tx). */
const SLOW_TX_MS = 5_000;
const WAL_CHECKPOINT_PAGES = 16_000;
/** Rows per transaction when a history page is written a slice at a time: 2,000 rows were seconds of the thread. */
const FILL_SLICE = 50;
/**
 * Wallets whose "day rows exist" and "frozen up to" answers are kept (aggReady, frozenTo). At 50,000 a flush naming more
 * wallets than that emptied them over and over, and every row asked SQLite again: in writeBench.ts (200,000 wallets) those
 * two lookups were 2.7 s of the 3.2 s this thread spent on a 200,000-row write. A key and a number each: tens of MB.
 */
const WALLET_MEMO_MAX = 500_000;

/** A settled stretch of one trader's old days: summed, frozen, then deleted. */
interface FreezeJob {
  venue: Venue; address: string;
  /** Days [lo, hi). */
  lo: number; hi: number;
  keepDay: number;
  scan: ScanJob;
  phase: 'scan' | 'delete';
  /** A row landed in [lo, hi) while it was being summed: the sum is void. */
  stale: boolean;
  tries: number;
  /** The trader holds settled days past `hi` (a job takes JOB_DAYS at most). */
  more: boolean;
}
/** Raw rows of a trader going without a day row kept: everything (`all`) or the days before `keepDay` (`old`). */
interface DropJob { venue: Venue; address: string; before: number; days: 'all' | 'old'; keepDay: number }
/** The walk over every wallet with raw rows. `again` = look at `address` once more, from `floorDay` on. */
interface Sweep { keepDay: number; vi: number; address: string; again: boolean; floorDay: number; wallets: number; startedAt: number }

/** What the retention has done (totals since the file was created) and where it stands. */
export interface RetentionStatus {
  retainDays: number;
  /** Raw rows of days before this UTC day are pruned once settled. */
  keepFromDay: number;
  /** Freed pages go back to the OS (a file created with auto_vacuum = INCREMENTAL); else they are only reused. */
  autoVacuum: boolean;
  sweeping: boolean;
  lastSweepAt: number;
  lastSweepMs: number;
  /** Work in flight: the stretch being frozen, wallets being dropped. */
  pending: { freezing: string | null; dropping: number };
  totals: {
    /** Days frozen, and the raw rows deleted behind them. */
    days: number; fills: number; closes: number;
    /** Rows dropped with no day row kept (never-indexed wallets, forgotten traders). */
    dropped: number;
    /** Rows refused on insert: a time before 2020 or more than a day ahead / a day already frozen. */
    badTime: number; late: number;
    /** Stored rows with a broken time: given their neighbour's, or deleted. */
    repaired: number; unrepairable: number;
    /** Pages handed back to the OS. */
    reclaimedPages: number;
  };
  lastBad: string | null;
}

/** Rows of the liquidation change log in one transaction at most (putLiqLogSliced). */
export const LIQ_LOG_SLICE = 500;
/**
 * How long one transaction of a change log step may hold the thread, the step `elapsedMs` old. Rows, not time, set the slice
 * until 2026-11-06, and a row is no fixed cost: profiled on production that day, 2.6 ms a row and up to 6 s for one slice, nearly
 * all of it SQLite walking pages of its cache; the same write on a laptop's file takes 0.02 ms. The step gets more as it ages:
 * at a flat 100 ms it could outlast its 15 minutes on a thread this busy, and a step that overruns loses the next.
 */
export const liqTurnMs = (elapsedMs: number): number => Math.min(600, 100 + (500 * Math.max(0, elapsedMs)) / 300_000);

/**
 * In key order (aid, coin, venue): each insert lands next to the last in the log's and the state's
 * b-trees instead of on a page of its own (dev, 30k rows: 2.1 s -> 0.66 s, with the cache 0.36 s).
 * (LIQ_LOG_INSERT itself lives in writerThread.ts, which runs the same statement.)
 */
/** Statements that write: counted while they run (IndexStore.writing). */
const WRITE_SQL = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;
/** What the store keeps about an op it gave the writer thread. */
interface WriterExtra {
  /** drop: how many of its rows went. */
  dropped?: { n: number };
  /** Fills: for each row, the row it was copied from (-1: none; takeFills). */
  derived?: number[];
  /** Days of the op's rows (inflightDays), released when it settles. */
  days?: string[];
  /** A liq step as asked, for writing it here if the thread is gone. */
  liq?: { t: number; newAddrs: readonly string[]; changed: ReadonlyArray<{ aid: number | string; coin: string; venue: number; side: number; liq: number; usd: number } & LiqLogExtra>; closed: ReadonlyArray<{ aid: number; coin: string; venue: number; mark?: number | null }> };
  /** Never spilled again (a part replayed from the spill: still there until its transaction). */
  replay?: boolean;
}
const finiteOrNull = (v: number | null | undefined): number | null => (v === undefined || v === null || !Number.isFinite(v) ? null : v);

function liqLogOrder<T extends { aid: number | string; coin: string; venue: number }>(rows: readonly T[]): T[] {
  const aidOf = (x: T): number => (typeof x.aid === 'number' ? x.aid : Number.MAX_SAFE_INTEGER);
  return [...rows].sort((a, b) => aidOf(a) - aidOf(b) || (a.coin < b.coin ? -1 : a.coin > b.coin ? 1 : 0) || a.venue - b.venue);
}

export class IndexStore {
  readonly db: DatabaseSync;
  /**
   * The level change log's connection (LIQ_SCHEMA): `db` itself while the index file still holds liq_log, else one to
   * its own file (liqDbPath). Null: a reader before that file exists (the log reads as empty).
   */
  private lqDb: DatabaseSync | null = null;
  private lqStmts = new Map<string, StatementSync>();
  private lqDepth = 0;
  private stmts = new Map<string, StatementSync>();
  /** Bumped on every write that can change an address's stats or coverage (in-process cache key). */
  private versions = new Map<string, number>();
  /** `venue|address` -> its day aggregates exist (fill_agg). */
  private aggReady = new Map<string, boolean>();
  /** `venue|address|day` whose aggregate is behind its fills. */
  private dirtyDays = new Set<string>();
  /** `venue|address|day` -> ops with rows of that day sent to the writer thread and not settled (writerThread.ts). */
  private inflightDays = new Map<string, number>();
  private writer: WriterThread<WriterExtra> | null = null;
  private liqWriter: WriterThread<WriterExtra> | null = null;
  private warmer: WarmPool | null = null;
  private hadWriter = false;
  /** The writer thread's control array, while one runs: this thread's writes are counted in it (writing()). */
  private ctl: Int32Array | null = null;
  /** How long a stop waits for the writer thread to park before it ends it (writerThread.ts stopSync). */
  private writerStopWaitMs = 15_000;
  /**
   * Traders whose aggregates are being built, a slice of days at a time
   * (buildAggregates): `next` is the start of the next slice, `end` where the
   * build stops (fills after it are marked dirty as they arrive).
   */
  private building = new Map<string, ScanJob>();
  /** Re-sums under a newer close definition: behind first builds, old rows serve meanwhile. */
  private rebuilding = new Map<string, ScanJob>();
  /** `venue|address|day`: dirty days too large to sum at once, going on in the background. */
  private dayJobs = new Map<string, ScanJob>();
  /**
   * `venue|address|day` -> the finished sum of today (or yesterday) as it was written, kept to go on
   * from (refreshKey): the next sum reads only the rows after the last one it ate (`seen`). Until
   * 2026-10-31 every refresh summed the whole day again: a market maker's day read in full every
   * few minutes, more of it as the day went on - 29% of the indexer's thread (profiled), its board
   * builds 8-27 min. A row at or before `seen` (markDay) drops it: that day is summed whole again.
   */
  private liveDays = new Map<string, ScanJob>();
  private readonly readOnly: boolean;
  /**
   * A dirty day is summed again at most this often. A market maker's "today"
   * gets fills every second and is tens of thousands of rows: summing it on
   * every read was most of the worker's time (profiled 2026-09-29).
   */
  private readonly aggRefreshMs: number;
  private refreshedAt = new Map<string, number>();

  // --- retention state (the writer's) ---
  /** Whole UTC days of raw rows kept. */
  readonly retainDays: number;
  /** `venue|address` -> the day after its newest frozen day (0 = none frozen): rows from there on need no lookup. */
  private frozenTo = new Map<string, number>();
  /** `venue|address` -> its live day rows carry `fills` / `net`. */
  private netReady = new Map<string, boolean>();
  /**
   * `venue|address` -> days [lo, hi) frozen whose raw rows are still being
   * deleted (also in `fill_prune`, so a restart finishes them). Readers of raw
   * rows leave those days out: their day rows already count them.
   */
  private pruning = new Map<string, { venue: Venue; address: string; lo: number; hi: number }>();
  private dropping = new Map<string, DropJob>();
  private job: FreezeJob | null = null;
  private sweep: Sweep | null = null;
  private sweepAt = 0;
  private sweepMs = 0;
  private sweepDay = -1;
  /** Rows per delete slice, tuned to a few ms (it starts small: the first pages are cold). */
  private slice = 100;
  /** Rows per background scan step, tuned likewise (step). Starts small: the first pages may be cold. */
  private chunk = 125;
  /**
   * How long one background scan step may read. 30 ms starved the build on rows off the disk: about 1M rows an hour against
   * about 10M before it, and a first build not done after 8.8 h (2026-11-06). The chunk still bounds a step on rows in memory.
   */
  private scanBudgetMs = 200;
  private autoVacuum = 0;
  private totals: RetentionStatus['totals'] = { days: 0, fills: 0, closes: 0, dropped: 0, badTime: 0, late: 0, repaired: 0, unrepairable: 0, reclaimedPages: 0 };
  private totalsSaved = '';
  private lastBad: string | null = null;

  version(venue: Venue, address: string): number {
    return this.versions.get(`${venue}|${address}`) ?? 0;
  }

  private bump(venue: Venue, address: string): void {
    const k = `${venue}|${address}`;
    this.versions.set(k, (this.versions.get(k) ?? 0) + 1);
  }

  /**
   * `readOnly`: a reader beside the writer - the API thread in dev, the API
   * process in production (indexer/reader.ts). It TOUCHES NOTHING: the file is
   * opened with SQLite's read-only flag, and nothing below creates a directory,
   * sets a journal mode, applies the schema, adds a column or migrates. Only the
   * writer does those. `busy_timeout` is a setting of this connection, not of
   * the file. A file the writer has not brought to this code's schema yet is
   * for the caller to refuse (schemaReady).
   */
  constructor(readonly path: string = defaultDbPath(), opts: { readOnly?: boolean; aggRefreshMs?: number; retainDays?: number; deferHeld?: boolean } = {}) {
    if (path !== ':memory:' && !opts.readOnly) mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path, opts.readOnly ? { readOnly: true } : {});
    this.readOnly = !!opts.readOnly;
    this.aggRefreshMs = opts.aggRefreshMs ?? 10 * 60_000;
    this.retainDays = opts.retainDays ?? retainDays();
    this.db.exec('PRAGMA busy_timeout = 5000');
    // Sorts and DISTINCT / GROUP BY b-trees in memory, not in temp files on the disk the index already keeps busy
    // (pnlRanked's ORDER BY over up to ~100k rows, hasTrades' DISTINCT; 2026-11-08).
    this.db.exec('PRAGMA temp_store = MEMORY');
    if (!opts.readOnly) {
      this.db.exec(`PRAGMA busy_timeout = ${WRITER_BUSY_MS}`);
      // Only takes effect on a file with no table yet: pages freed later can then be
      // handed back in slices (reclaimStep). An older file keeps reusing them instead.
      this.db.exec('PRAGMA auto_vacuum = INCREMENTAL');
      this.db.exec('PRAGMA journal_mode = WAL');
      this.db.exec('PRAGMA synchronous = NORMAL');
      this.db.exec(`PRAGMA journal_size_limit = ${WAL_LIMIT_BYTES}`);
      // The writer's page cache (SQLite's default is 2 MB): the change log's quarter-hourly write of
      // 25-40k rows into a 13M-row table held the indexer's thread 30 s on production (2026-11-01
      // 23:15, CPU profile), each row walking pages read back through the OS. 256 MB at most, taken
      // as used; measured on dev's file the same night: 30k rows 2.1 s -> 0.45 s.
      this.db.exec(`PRAGMA cache_size = -${WRITER_CACHE_KB}`);
      // Measured 2026-11-05 at the live file's cache-to-file ratio: 1 GB against 256 MB and a checkpoint
      // every 64 MB against SQLite's 4 MB halved the time per write (p50 478 ms -> 198 ms a batch; 2,000 rows).
      // Fills came in at 267 a second, each near 1.9 ms, and that was 55% of the thread.
      this.db.exec(`PRAGMA wal_autocheckpoint = ${WAL_CHECKPOINT_PAGES}`);
      this.db.exec(SCHEMA);
      this.addColumns();
      this.addCohortRevs();
      this.setMeta('schema', String(SCHEMA_VERSION));
      // 2026-09-28: Arcus fills were stored with the fee inside closedPnl. Re-read them.
      if (this.getMeta('arcus_gross_pnl') !== '1') {
        this.db.exec("DELETE FROM fills WHERE venue = 'arcus'; DELETE FROM coverage WHERE venue = 'arcus';");
        this.setMeta('arcus_gross_pnl', '1');
      }
    }
    try {
      this.autoVacuum = Number((this.db.prepare('PRAGMA auto_vacuum').get() as { auto_vacuum?: number } | undefined)?.auto_vacuum) || 0;
      // Deletions a stop interrupted: their days are frozen, the rest of their raw rows still has to go.
      for (const r of this.db.prepare('SELECT venue, address, lo, hi FROM fill_prune').all() as Array<{ venue: Venue; address: string; lo: number; hi: number }>) {
        this.pruning.set(`${r.venue}|${r.address}`, { venue: r.venue, address: r.address, lo: r.lo, hi: r.hi });
      }
      // Days whose row was behind its fills when the last process stopped.
      if (!this.readOnly) {
        for (const r of this.db.prepare('SELECT venue, address, day FROM fill_dirty').all() as Array<{ venue: string; address: string; day: number }>) {
          this.dirtyDays.add(`${r.venue}|${r.address}|${r.day}`);
        }
      }
      const saved = this.getMeta('retention_totals');
      if (saved) {
        this.totals = { ...this.totals, ...(JSON.parse(saved) as Partial<RetentionStatus['totals']>) };
        this.totalsSaved = JSON.stringify(this.totals);
      }
    } catch { /* a file from before the retention: nothing in flight */ }
    // A reader whose file cannot be read reads the log as empty (as the rest: "not indexed yet"); the writer must have it.
    if (this.readOnly) {
      try { this.openLiq(); } catch { this.lqDb = null; }
    } else this.openLiq();
    // A handover (handover.ts): the outgoing process writes its held rows after it let go of the lock; loadHeldLate reads them.
    if (!this.readOnly && path !== ':memory:' && !opts.deferHeld) this.loadHeld();
  }

  /** Every SoDEX wallet with what the index recorded of it: the wallet backfill's order. */
  backfillAccounts(): Array<{ address: string; trades: number; lastDay: number | null }> {
    const held = new Map<string, { t: number; d: number }>();
    for (const r of this.db.prepare("SELECT acct, SUM(trades) AS t, MAX(day) AS d FROM activity_day WHERE venue = 'sodex' GROUP BY acct").all() as Array<{ acct: string; t: number; d: number }>) held.set(String(r.acct), { t: Number(r.t), d: Number(r.d) });
    return (this.db.prepare("SELECT address, account_id FROM accounts WHERE venue = 'sodex' AND account_id IS NOT NULL").all() as Array<{ address: string; account_id: number }>).map((a) => {
      const h = held.get(String(a.account_id));
      return { address: a.address, trades: h?.t ?? 0, lastDay: h?.d ?? null };
    });
  }

  /**
   * `lap`: called after each step with its name (the stop's timing line, worker.ts).
   *
   * `exiting`: the process ends right after (worker.ts), so the connection is left open instead of closed. The stop of
   * 2026-11-08 22:46 took 351 s, 228 s of it in `database close`: the connection that closes last runs a checkpoint of the
   * whole WAL into the 50 GB file and deletes the WAL (measured here: a 50 MB WAL 149 ms, the same close with a second
   * connection open 1 ms). Every committed transaction is in the WAL already, so leaving it is safe: the next start goes on
   * from it and the checkpoint thread copies it then. A connection left open at a process exit is not closed (no
   * checkpoint, tested), and the writer thread's, closed as its thread ends, is not the last while this one is open.
   */
  close(lap: (step: string) => void = () => {}, o: { exiting?: boolean } = {}): void {
    this.dayScans?.stop();
    this.dayScans = null;
    // Rows the writer thread holds still: written here (the indexer's stop has spilled them already: engine.stop).
    this.stopWriter();
    lap('writer thread');
    this.checkpointer?.stop();
    this.checkpointer = null;
    lap('checkpoint thread');
    if (!this.readOnly && this.path !== ':memory:') this.saveHeld();
    lap('held rows');
    if (o.exiting && !this.readOnly && this.path !== ':memory:') {
      lap('database left open for the exit');
      return;
    }
    this.db.close();
    if (this.lqDb && this.lqDb !== this.db) this.lqDb.close();
    this.lqDb = null;
    lap('database close');
  }

  /**
   * A handover's outgoing side (handover.ts), before it lets go of the writer lock: the writer thread (its rows spilled
   * by engine.stop already) and the checkpoint thread stopped, the connection left open for the exit. The held rows
   * are a file, not the index: writeHeld writes them after the lock is gone, while the incoming process already writes.
   */
  releaseForHandover(lap: (step: string) => void = () => {}): void {
    this.dayScans?.stop();
    this.dayScans = null;
    this.stopWriter();
    lap('writer thread');
    this.checkpointer?.stop();
    this.checkpointer = null;
    lap('checkpoint thread');
  }

  /** The held rows to their file now (close() does it on a classic stop). Rows held: how many were written. */
  writeHeld(): number {
    if (this.readOnly || this.path === ':memory:') return 0;
    this.saveHeld();
    return this.heldRows;
  }

  /**
   * A handover's incoming side: the outgoing process's held rows, once it has written them. A day this process wrote to
   * meanwhile is left out (its version moved on: the rows held would be stale), the rest is used as after a classic start.
   */
  loadHeldLate(): void {
    if (this.readOnly || this.path === ':memory:') return;
    this.loadHeld();
  }

  /**
   * loadHeldLate a slice at a time, the thread handed back every HELD_SLICE_MS: read in one go, 29M rows held the
   * indexer's thread 293 s (2026-11-09 17:24, the gate rolled the release back). The streams run meanwhile: a day one
   * writes to before its rows are in is left out as in the one-go read, and one written to after is not used (partialDay
   * checks a held day's version), so a reader never sees stale rows.
   */
  async loadHeldLateAsync(): Promise<void> {
    if (this.readOnly || this.path === ':memory:') return;
    const file = this.heldPath();
    if (!existsSync(file)) return;
    let rows = 0;
    let stale = 0;
    let days = 0;
    try {
      const buf = readFileSync(file);
      const hl = buf.readUInt32LE(0);
      const head = JSON.parse(buf.subarray(4, 4 + hl).toString('utf8')) as { format: string; days: Array<{ dk: string; from: number; n: number; syms: string[] }> };
      if (head.format !== HELD_FORMAT) return;
      let off = 4 + hl;
      const take = <T extends Float64Array | Int8Array | Uint16Array>(make: (n: number) => T, n: number): T => {
        const a = make(n);
        const bytes = a.byteLength;
        if (off + bytes > buf.length) throw new Error('short file');
        new Uint8Array(a.buffer).set(buf.subarray(off, off + bytes));
        off += bytes;
        return a;
      };
      let turn = Date.now();
      for (const d of head.days) {
        const f64 = (n: number) => new Float64Array(n);
        const i8 = (n: number) => new Int8Array(n);
        const h: HeldRows = {
          ver: 0, from: d.from, n: d.n, syms: d.syms,
          t: take(f64, d.n), v: take(f64, d.n), pnl: take(f64, d.n), fee: take(f64, d.n),
          side: take(i8, d.n), src: take(i8, d.n), sym: take((n) => new Uint16Array(n), d.n),
        };
        days++;
        if ((this.dayVersion.get(d.dk) ?? 0) !== 0 || this.held.has(d.dk)) stale += h.n;
        else { this.held.set(d.dk, h); this.heldRows += h.n; rows += h.n; }
        if (Date.now() - turn >= HELD_SLICE_MS) {
          await new Promise<void>((r) => setImmediate(r));
          turn = Date.now();
        }
      }
      if (off !== buf.length) throw new Error('long file');
      console.log(`[index] held rows read: ${days} days, ${rows} rows${stale ? ` (${stale} more left out: written to since)` : ''}`);
    } catch (e) {
      this.dropHeld();
      console.warn(`[index] held rows not read: ${String(e)}`);
    } finally {
      try { rmSync(file, { force: true }); } catch { /* gone */ }
    }
  }

  private checkpointer: Checkpointer | null = null;

  /** The WAL's checkpoints go to a thread of their own (checkpointer.ts). The production writer only. */
  startCheckpointer(o: { everyMs?: number; restartFrames?: number; restartGapMs?: number; restartMaxBehind?: number; restartMaxPassiveMs?: number } = {}): void {
    if (this.readOnly || this.path === ':memory:' || this.checkpointer) return;
    this.checkpointer = new Checkpointer(this.path, (on) => {
      this.selfCheckpoint = on;
      this.applyAutoCheckpoint();
    }, o);
  }

  /** False while the checkpoint thread does the WAL's checkpoints; true without one (none started, or it is gone). */
  private selfCheckpoint = true;

  /**
   * Who checkpoints when the checkpoint thread does not: the writer thread while it is up, this connection only without it.
   * A COMMIT that crosses wal_autocheckpoint copies the WAL into the file in the committing thread's time. On this
   * connection that is the indexer's thread: on 2026-11-23 00:34 the checkpoint thread was ended after a 195 s run
   * (checkpoint.maxMs), and the next two commits here took 32.4 s and 23.1 s - one 57 s stall (putPnlFlows,
   * putCohortMembers). The writer thread commits all the time anyway (the stream rows), so it keeps the WAL bounded.
   */
  private applyAutoCheckpoint(): void {
    if (this.readOnly) return;
    const writerUp = this.writer?.state.running === true;
    try {
      this.db.exec(`PRAGMA wal_autocheckpoint = ${this.selfCheckpoint && !writerUp ? WAL_CHECKPOINT_PAGES : 0}`);
    } catch { /* closed: nothing left to checkpoint here */ }
    this.writer?.setAutoCheckpoint(this.selfCheckpoint ? WAL_CHECKPOINT_PAGES : 0);
  }

  // --- the writer thread (writerThread.ts) ------------------------------------------------------

  /**
   * The bulk writes (fills, activity, the liquidation change log) go to a thread of their own from here on. The running
   * indexer only (worker.ts); off with VALUESCAN_WRITER_THREAD=0 and in the tests unless `force`.
   */
  startWriter(o: { force?: boolean; targetMs?: number; maxRows?: number; hungMs?: number; restartAfterMs?: number; cacheKb?: number; liqCacheKb?: number; stopWaitMs?: number } = {}): boolean {
    this.writerStopWaitMs = o.stopWaitMs ?? 15_000;
    if (this.readOnly || this.path === ':memory:' || this.writer) return false;
    if (!o.force && !writerThreadOn()) return false;
    // Made here, before the thread can be asked to replay a part of it.
    this.spillTable();
    this.writer = new WriterThread<WriterExtra>(this.path, {
      rows: (p, from, to, changed) => this.writerRows(p, from, to, changed),
      inline: (p, from) => this.writerInline(p, from),
      settled: (p) => this.writerSettled(p),
      committed: () => this.getMeta(WRITER_DONE_META),
      locked: (fn) => this.tx(fn),
      log: (line) => console.warn(line),
      up: () => this.applyAutoCheckpoint(),
    }, {
      cacheKb: o.cacheKb ?? WRITER_CACHE_KB, busyMs: WRITER_BUSY_MS, walLimit: WAL_LIMIT_BYTES,
      autoCkpt: this.selfCheckpoint ? WAL_CHECKPOINT_PAGES : 0, noLiq: this.liqFile !== null,
      targetMs: o.targetMs, maxRows: o.maxRows, hungMs: o.hungMs, restartAfterMs: o.restartAfterMs,
    });
    this.ctl = this.writer.ctl;
    this.hadWriter = true;
    const warm = warmThreads();
    if (warm > 0 && !this.warmer) this.warmer = new WarmPool(this.path, this.liqFile, warm);
    // The level change log's file has a thread of its own (2026-11-23): one thread wrote both files and took the log's steps
    // first, and they were 59% of its time that day (66 steps, 35,216 s) - the stream rows waited behind them, 14.5M deep.
    if (this.liqFile) {
      this.liqWriter = new WriterThread<WriterExtra>(this.path, {
        rows: () => {},
        inline: (p, from) => this.writerInline(p, from),
        settled: () => {},
        committed: () => null,
        locked: (fn) => fn(),
        log: (line) => console.warn(line.replace('writer thread', 'liquidation writer thread')),
      }, {
        liqOnly: true, liqPath: this.liqFile, liqCacheKb: o.liqCacheKb ?? liqCacheKb(), liqAutoCkpt: WAL_CHECKPOINT_PAGES,
        cacheKb: 2_000, busyMs: WRITER_BUSY_MS, walLimit: WAL_LIMIT_BYTES, autoCkpt: 0,
        targetMs: o.targetMs, maxRows: o.maxRows, hungMs: o.hungMs, restartAfterMs: o.restartAfterMs,
      });
    }
    return true;
  }

  /** True while ops go to the writer thread (false: no thread, or it is down and every write is inline). */
  get writerOn(): boolean {
    return !!this.writer?.on;
  }

  /** A writer thread was started and not stopped (it may be down for a minute after a death). */
  get hasWriter(): boolean {
    return this.writer !== null;
  }

  get writerStatus(): WriterStatus | null {
    const s = this.writer?.state;
    if (!s) return null;
    const l = this.liqWriter?.state;
    if (!l) return s;
    return {
      ...s, liqFile: true, liqRows: l.liqRows, liqTxs: l.liqTxs, liqLastTxMs: l.liqLastTxMs, liqMaxTxMs: l.liqMaxTxMs, liqMaxLockMs: l.liqMaxLockMs,
      liqPendingRows: l.pendingRows, liqRestarts: l.restarts, liqLastError: l.lastError,
    };
  }

  /** The pages these rows will be written to, read side by side first (warmPool.ts); never throws. */
  async warmFills(rows: readonly FillRow[]): Promise<void> {
    const p = this.warmer;
    if (!p?.on || rows.length < 8) return;
    const keys: WarmFill[] = [];
    const wallets = new Map<string, [string, string]>();
    const add = (venue: string, f: FillRow): void => {
      keys.push([venue, f.address, f.id, f.t]);
      wallets.set(`${venue}|${f.address}`, [venue, f.address]);
    };
    for (const f of rows) {
      add(f.venue, f);
      if (f.venue === 'hyperliquid' && f.symbol.startsWith(XYZ)) add('tradexyz', f);
    }
    await Promise.all([p.warm('wallets', [...wallets.values()]), p.warm('fills', keys)]);
  }

  async warmActivity(rows: ReadonlyArray<{ venue: Venue; acct: string; hour: number }>): Promise<void> {
    const p = this.warmer;
    if (!p?.on || rows.length < 8) return;
    await p.warm('activity', rows.map((r): WarmActivity => [r.venue, r.acct, r.hour]));
  }

  /** The pages of these cohort rows, read by the warm-up threads first (the write itself then waits for no disk). */
  async warmCohort(kind: 'members' | 'books', keys: ReadonlyArray<WarmBook>): Promise<void> {
    if (!this.warmer?.on || keys.length < 8) return;
    await this.warmer.warm(kind, keys);
  }

  get warmStatus(): WarmPool['state'] | null {
    return this.warmer?.state ?? null;
  }

  /** Rows sent to the writer thread and not in the file yet. */
  get writerPendingRows(): number {
    return this.writer?.state.pendingRows ?? 0;
  }

  /** For a test: the writer thread dies. */
  killWriter(): Promise<number> {
    return this.writer ? this.writer.kill() : Promise.resolve(0);
  }

  private sendFills(rows: FillRow[], derived: number[], spillId?: number, prio = false): Promise<WriterAnswer> {
    const w = this.writer!;
    const due = new Uint8Array(rows.length);
    const days = new Set<string>();
    // Asked once a wallet: aggIsReady's memo holds 50,000 wallets, and a flush of a busy hour names more.
    const ready = new Map<string, boolean>();
    for (let i = 0; i < rows.length; i++) {
      const f = rows[i]!;
      const wk = `${f.venue}|${f.address}`;
      days.add(`${wk}|${Math.floor(f.t / DAY)}`);
      // What markDay would decide for a changed row: the thread writes the mark with the fill (frozen days were refused).
      let r = ready.get(wk);
      if (r === undefined) ready.set(wk, (r = !this.readOnly && this.aggIsReady(f.venue, f.address)));
      if (r) due[i] = 1;
    }
    const list = this.holdDays(days);
    return w.send({ kind: 'fills', rows, due, spillId, ...(prio && spillId === undefined ? { prio: true } : {}) }, rows.length, { derived, days: list, replay: spillId !== undefined });
  }

  private holdDays(days: Set<string>): string[] {
    for (const d of days) this.inflightDays.set(d, (this.inflightDays.get(d) ?? 0) + 1);
    return [...days];
  }

  /** Rows [from, to) of an op are in the file: what putFills did in its transaction for the ones that changed, done now. */
  private writerRows(p: WriterPending<WriterExtra>, from: number, to: number, changed: readonly number[] | null): void {
    if (p.op.kind === 'drop' && p.extra.dropped) p.extra.dropped.n += changed ? changed.length : to - from;
    if (p.op.kind !== 'fills') return;
    const rows = p.op.rows as FillRow[];
    const due = p.op.due;
    const idx: number[] = changed ? [...changed] : Array.from({ length: to - from }, (_, k) => from + k);
    if (!idx.length) return;
    for (const a of new Set(idx.map((i) => `${rows[i]!.venue}|${rows[i]!.address}`))) {
      const [venue, address] = a.split('|') as [Venue, string];
      this.bump(venue, address);
    }
    // A drop of the wallet's old rows begun since the rows were sent: they are wanted after all (keepWallet, as at insert).
    if (this.dropping.size) for (const i of idx) this.keepWallet(rows[i]!.venue, rows[i]!.address, rows[i]!.t);
    // `changed` null (the thread died before its answer): every row is taken as changed; the marks on disk are those of
    // the rows that did, so the others are written here.
    // Once a day, with its earliest changed row: everything markDay decides from a row's time is "some row at or before",
    // and a day's version is a cache key. Per row it was most of this thread's share of a write (writeBench.ts).
    const first = new Map<string, number>();
    for (const i of idx) {
      const f = rows[i]!;
      const dk = `${f.venue}|${f.address}|${Math.floor(f.t / DAY)}`;
      const at = first.get(dk);
      if (at === undefined || f.t < rows[at]!.t) first.set(dk, i);
    }
    for (const i of first.values()) this.markDay(rows[i]!.venue, rows[i]!.address, rows[i]!.t, changed !== null && due[i] === 1);
  }

  /** What is left of an op written on this thread (the writer thread is gone). */
  private writerInline(p: WriterPending<WriterExtra>, from: number): WriterAnswer {
    const op = p.op;
    if (op.kind === 'liqLog') {
      const l = p.extra.liq!;
      return { ids: [...this.putLiqLog(l.t, l.newAddrs, l.changed, l.closed)] };
    }
    if (op.kind === 'drop') {
      let n = 0;
      this.tx(() => { for (const id of op.rows.slice(from)) n += Number(this.q(STREAM_DROP).run(op.venue, op.address, id).changes); });
      if (p.extra.dropped) p.extra.dropped.n += n;
      return {};
    }
    if (op.kind === 'members') {
      this.putCohortMembers(op.venue as Venue, op.rows.slice(from).map(([address, pnl, equity, label, pnl1d, pnl7d, pnl30d]): CohortMemberRow => ({ address, pnl, equity, label, pnl1d, pnl7d, pnl30d })), op.at);
      return {};
    }
    const spillId = op.spillId;
    this.tx(() => {
      if (spillId !== undefined && Number(this.q('DELETE FROM write_spill WHERE id = ?').run(spillId).changes) === 0) return;
      if (op.kind === 'fills') this.writeFillRows((op.rows as FillRow[]).slice(from));
      else this.addActivity((op.rows as Array<ActivityWire & { venue: Venue }>).slice(from));
    });
    return {};
  }

  private writerSettled(p: WriterPending<WriterExtra>): void {
    for (const d of p.extra.days ?? []) {
      const n = (this.inflightDays.get(d) ?? 1) - 1;
      if (n <= 0) this.inflightDays.delete(d);
      else this.inflightDays.set(d, n);
    }
  }

  /**
   * Stop the writer thread now (writerThread.ts stopSync). `spill`: gets the rows it did not write - fills (copies whose
   * original was not written either left out: the replay copies them again) and activity - and runs holding the write lock,
   * so they go to the spill in the transaction that settles what the thread wrote. Without `spill` they are written here.
   * Replayed parts stay in the spill; a liq step not written is refused (the tracker writes it again from the same state).
   */
  stopWriter(spill?: (rows: { fills: FillRow[]; activity: Array<{ venue: Venue; acct: string; hour: number; trades: number; volume: number }> }) => void): void {
    const w = this.writer;
    if (!w) return;
    this.writer = null;
    const lw = this.liqWriter;
    this.liqWriter = null;
    this.warmer?.stop();
    this.warmer = null;
    // A step not written is refused (the tracker writes it again from the same state).
    lw?.stopSync(() => {}, this.writerStopWaitMs);
    try {
      w.stopSync(!spill ? null : (left) => {
        const fills: FillRow[] = [];
        const activity: Array<{ venue: Venue; acct: string; hour: number; trades: number; volume: number }> = [];
        for (const p of left) {
          if (p.extra.replay) continue;
          if (p.op.kind === 'fills') {
            const rows = p.op.rows as FillRow[];
            const derived = p.extra.derived ?? [];
            for (let i = p.done; i < p.n; i++) if (!((derived[i] ?? -1) >= p.done)) fills.push(rows[i]!);
          } else if (p.op.kind === 'activity') {
            activity.push(...(p.op.rows as Array<ActivityWire & { venue: Venue }>).slice(p.done));
          }
        }
        spill({ fills, activity });
      }, this.writerStopWaitMs);
    } finally {
      this.ctl = null;
    }
  }

  get checkpointStatus(): CheckpointStatus | null {
    return this.checkpointer?.state ?? null;
  }

  // --- held rows across a restart ------------------------------------------------------
  //
  // A first board build after a start summed every candidate's first day from the fills:
  // 46-63 min at midday on 2026-11-02 against 5.5 min just before midnight, so every
  // indexer release was an hour of stale boards. The writer is the only one that writes
  // the fills, and it hands what it held to the next one: written as it closes, read and
  // removed as the next starts. Any writer that opens the file in between takes the file
  // (and a stop that never reaches close() writes none), so what is read is what was held.

  private heldPath(): string {
    return join(dirname(this.path), HELD_FILE);
  }

  /** Bytes of one held day's arrays, in the order they are written. */
  private static heldArrays(h: HeldRows): Uint8Array[] {
    return [h.t, h.v, h.pnl, h.fee, h.side, h.src, h.sym].map((a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  }

  private saveHeld(): void {
    const file = this.heldPath();
    const tmp = `${file}.tmp`;
    try {
      // Only days still as they were read: the stop's last flush may have written to one since.
      const keep = [...this.held].filter(([dk, h]) => h.ver === (this.dayVersion.get(dk) ?? 0));
      if (keep.length === 0) return;
      const days = keep.map(([dk, h]) => ({ dk, from: h.from, n: h.n, syms: h.syms }));
      const head = Buffer.from(JSON.stringify({ format: HELD_FORMAT, days }), 'utf8');
      const len = Buffer.alloc(4);
      len.writeUInt32LE(head.length);
      const fd = openSync(tmp, 'w');
      try {
        // Many arrays to a call (writev), not one write each: seven per held day, up to hundreds of thousands of calls.
        let batch: Uint8Array[] = [len, head];
        const flush = () => {
          for (let i = 0; i < batch.length; i += HELD_IOV) {
            const part = batch.slice(i, i + HELD_IOV);
            let want = 0;
            for (const b of part) want += b.byteLength;
            const n = writevSync(fd, part);
            // A short write (rare, a full disk): the rest one at a time, which writeSync carries on to the end.
            if (n < want) writeSync(fd, Buffer.concat(part).subarray(n));
          }
          batch = [];
        };
        for (const [, h] of keep) {
          for (const a of IndexStore.heldArrays(h)) if (a.byteLength) batch.push(a);
          if (batch.length >= HELD_IOV * 64) flush();
        }
        flush();
      } finally {
        closeSync(fd);
      }
      renameSync(tmp, file);
    } catch (e) {
      console.warn(`[index] held rows not written: ${String(e)}`);
      try { rmSync(tmp, { force: true }); } catch { /* none */ }
    }
  }

  private loadHeld(): void {
    const file = this.heldPath();
    if (!existsSync(file)) return;
    try {
      const buf = readFileSync(file);
      const hl = buf.readUInt32LE(0);
      const head = JSON.parse(buf.subarray(4, 4 + hl).toString('utf8')) as { format: string; days: Array<{ dk: string; from: number; n: number; syms: string[] }> };
      if (head.format !== HELD_FORMAT) return;
      let off = 4 + hl;
      const take = <T extends Float64Array | Int8Array | Uint16Array>(make: (n: number) => T, n: number): T => {
        const a = make(n);
        const bytes = a.byteLength;
        if (off + bytes > buf.length) throw new Error('short file');
        new Uint8Array(a.buffer).set(buf.subarray(off, off + bytes));
        off += bytes;
        return a;
      };
      const held: Array<[string, HeldRows]> = [];
      let rows = 0;
      for (const d of head.days) {
        const f64 = (n: number) => new Float64Array(n);
        const i8 = (n: number) => new Int8Array(n);
        const h: HeldRows = {
          ver: 0, from: d.from, n: d.n, syms: d.syms,
          t: take(f64, d.n), v: take(f64, d.n), pnl: take(f64, d.n), fee: take(f64, d.n),
          side: take(i8, d.n), src: take(i8, d.n), sym: take((n) => new Uint16Array(n), d.n),
        };
        held.push([d.dk, h]);
        rows += d.n;
      }
      if (off !== buf.length) throw new Error('long file');
      // Day versions start at 0 in this process; the first row written for a day moves it on. Read late (a handover), a
      // day already written to here is left out: its rows held are older than what the fills say now.
      let stale = 0;
      for (const [dk, h] of held) {
        if ((this.dayVersion.get(dk) ?? 0) !== 0 || this.held.has(dk)) { stale += h.n; continue; }
        this.held.set(dk, h);
      }
      rows -= stale;
      this.heldRows += rows;
      console.log(`[index] held rows read: ${held.length} days, ${rows} rows${stale ? ` (${stale} more left out: written to since)` : ''}`);
    } catch (e) {
      this.dropHeld();
      console.warn(`[index] held rows not read: ${String(e)}`);
    } finally {
      try { rmSync(file, { force: true }); } catch { /* gone */ }
    }
  }

  /** The partial days held in memory (partialDayAsync), for the status. */
  get heldPartials(): { days: number; rows: number; hits: number; scans: number; evicted: number; preRows: number; preReads: number; preUsed: number } {
    return {
      days: this.held.size, rows: this.heldRows, hits: this.heldHits, scans: this.heldScans, evicted: this.heldEvicted,
      preRows: this.preRows, preReads: this.preReads, preUsed: this.preUsed,
    };
  }

  /**
   * Whether the file holds every table and column this code reads. A reader
   * never adds them - the writer does, when it starts - so until then a reader
   * treats the file as "no index yet" instead of failing on a missing column
   * (or, as it once did, migrating the file itself).
   */
  schemaReady(): boolean {
    try {
      const have = new Set((this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name));
      for (const table of SCHEMA_TABLES) if (!have.has(table)) return false;
      const cols = new Map<string, Set<string>>();
      for (const [table, column] of ADDED_COLUMNS) {
        let names = cols.get(table);
        if (!names) {
          names = new Set((this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name));
          cols.set(table, names);
        }
        if (!names.has(column)) return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  /** Add the columns newer code reads (the writer only: see the constructor). */
  private addColumns(): void {
    for (const [table, column, type] of ADDED_COLUMNS) {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (cols.some((c) => c.name === column)) continue;
      try {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      } catch (e) {
        if (!/duplicate column/i.test(String(e))) throw e;
      }
    }
  }

  /** The cohort tables' write sequence (COHORT_REV_SCHEMA; the writer only). */
  private addCohortRevs(): void {
    for (const table of ['cohort_member', 'cohort_book']) {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
      if (cols.some((c) => c.name === 'rev')) continue;
      try {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN rev INTEGER NOT NULL DEFAULT 0`);
      } catch (e) {
        if (!/duplicate column/i.test(String(e))) throw e;
      }
    }
    this.db.exec(COHORT_REV_SCHEMA);
    this.tx(() => {
      if (this.getMeta(COHORT_REV_EPOCH_META) && this.getMeta(COHORT_REV_META) !== null) return;
      // Starting over: from above anything a row already carries (a file restored with its revs).
      const top = this.db.prepare(`SELECT MAX(m) AS m FROM (SELECT MAX(rev) AS m FROM cohort_member UNION ALL SELECT MAX(rev) FROM cohort_book
        UNION ALL SELECT MAX(rev) FROM cohort_tomb)`).get() as { m?: number | null } | undefined;
      this.setMeta(COHORT_REV_META, String(Number(top?.m) || 0));
      this.setMeta(COHORT_REV_EPOCH_META, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
    });
  }

  /**
   * `n` numbers of the write sequence, the first returned; inside the caller's transaction. Read from
   * meta and written back each time rather than held in memory: a second writer on the file (a test's,
   * compact.ts) or a restored file would otherwise hand out numbers a reader has already passed. One
   * point read and one write per batch of rows.
   */
  private takeRevs(n: number): number {
    const last = Number(this.getMeta(COHORT_REV_META)) || 0;
    this.setMeta(COHORT_REV_META, String(last + n));
    return last + 1;
  }

  /**
   * Where the write sequence stands, for a reader keeping a load current (indexer/read.ts); null on a
   * file the writer has not given one yet (load in full). Rows and tombstones up to `rev` are committed.
   */
  cohortRevState(): CohortRevState | null {
    try {
      const epoch = this.getMeta(COHORT_REV_EPOCH_META);
      const rev = this.getMeta(COHORT_REV_META);
      if (!epoch || rev === null) return null;
      return { rev: Number(rev) || 0, floor: Number(this.getMeta(COHORT_TOMB_FLOOR_META)) || 0, epoch };
    } catch {
      return null;
    }
  }

  /** A venue's member rows written after `after` up to `upTo`, in write order, `limit` at a time. */
  cohortMembersSince(venue: Venue, after: number, upTo: number, limit: number): Array<{ row: CohortMemberRow; rev: number }> {
    return (this.q('SELECT address, pnl, equity, label, pnl_1d, pnl_7d, pnl_30d, rev FROM cohort_member WHERE venue = ? AND rev > ? AND rev <= ? ORDER BY rev LIMIT ?')
      .all(venue, after, upTo, limit) as Array<Record<string, unknown>>).map((r) => ({ row: memberRow(r), rev: r.rev as number }));
  }

  /** A venue's book rows written after `after` up to `upTo`, in write order, `limit` at a time. */
  cohortBooksSince(venue: Venue, after: number, upTo: number, limit: number): Array<{ address: string; row: CohortBookRow; rev: number }> {
    return (this.q('SELECT address, equity, positions, at, collateral, spot_at, cash, rev FROM cohort_book WHERE venue = ? AND rev > ? AND rev <= ? ORDER BY rev LIMIT ?')
      .all(venue, after, upTo, limit) as Array<Record<string, unknown>>).map((r) => ({ address: r.address as string, row: bookRow(r), rev: r.rev as number }));
  }

  /** A venue's tombstones after `after` up to `upTo`, in write order. */
  cohortTombsSince(venue: Venue, after: number, upTo: number): CohortTomb[] {
    return (this.q('SELECT kind, address, rev FROM cohort_tomb WHERE venue = ? AND rev > ? AND rev <= ? ORDER BY rev').all(venue, after, upTo) as Array<Record<string, unknown>>)
      .map((r) => ({ kind: r.kind === 'b' ? 'b' : 'm', address: r.address as string, rev: r.rev as number }));
  }

  /**
   * Tombstones older than COHORT_TOMB_KEEP_MS go (inside the caller's transaction). They are the
   * sequence's bookkeeping, not data: the member itself is kept in cohort_member_gone (retention.ts).
   */
  private pruneTombs(now: number): void {
    const r = this.q('SELECT MAX(rev) AS m FROM cohort_tomb WHERE at < ?').get(now - COHORT_TOMB_KEEP_MS) as { m?: number | null } | undefined;
    if (r?.m == null) return;
    this.q('DELETE FROM cohort_tomb WHERE rev <= ?').run(r.m);
    this.setMeta(COHORT_TOMB_FLOOR_META, String(Math.max(r.m, Number(this.getMeta(COHORT_TOMB_FLOOR_META)) || 0)));
  }

  /**
   * Re-sum the day aggregates built under an older close definition, trader
   * by trader in the background (buildAggregates). The old rows keep serving
   * until each trader's rebuild replaces them, so nothing goes blank. The
   * writer calls this once at start. Returns how many were queued.
   */
  migrateCloses(): number {
    const was = this.getMeta('closes_def');
    if (this.readOnly || was === CLOSES_DEF) return 0;
    // Traders built before the migration began; a restart part-way resumes with the rest.
    const sinceKey = `closes_def_since:${CLOSES_DEF}`;
    const since = Number(this.getMeta(sinceKey)) || Date.now();
    this.setMeta(sinceKey, String(since));
    // Every trader (definition 4). Queued a few at a time (feedMigration): each job costs
    // an index seek or two to set up, and there are tens of thousands of traders.
    const rows = this.q('SELECT venue, address FROM fill_agg WHERE built_at < ?').all(since) as Array<{ venue: Venue; address: string }>;
    // Taken from the end: SoDEX, Lighter and Arcus first (their trade ids run in time order, so a
    // trader's fills are read page after page: minutes for all of them), Hyperliquid and its xyz
    // mirror last (random ids: every fill is a seek while the file is not in memory - hours).
    const order: Record<string, number> = { hyperliquid: 0, tradexyz: 1, arcus: 2, lighter: 3, sodex: 4 };
    rows.sort((a, b) => (order[a.venue] ?? 2) - (order[b.venue] ?? 2));
    this.migrateList = rows;
    this.migrateWait = new Set(rows.map((r) => `${r.venue}|${r.address}`));
    this.migrating = true;
    if (!rows.length) this.finishMigration();
    return rows.length;
  }

  private migrating = false;
  /** Traders the migration has still to queue, and those it queued whose re-sum has not landed. */
  private migrateList: Array<{ venue: Venue; address: string }> = [];
  private migrateWait = new Set<string>();
  private migrateFlying = new Set<string>();

  private finishMigration(): void {
    this.migrating = false;
    this.setMeta('closes_def', CLOSES_DEF);
  }

  /** Keep a few of the migration's re-sums queued. */
  private feedMigration(): void {
    while (this.migrateList.length && this.rebuilding.size < 20) {
      const r = this.migrateList.pop()!;
      this.migrateOne(r.venue, r.address);
    }
  }

  /** Queue one trader's migration re-sum now, if it is still waiting for it. */
  private migrateOne(venue: Venue, address: string): void {
    const k = `${venue}|${address}`;
    if (!this.migrateWait.delete(k)) return;
    this.migrateFlying.add(k);
    this.queueAgg(venue, address, true);
  }

  /** Traders whose aggregates are building (first builds, and re-sums under a new definition). */
  get aggBacklog(): { first: number; rebuild: number; days: number } {
    return { first: this.building.size, rebuild: this.rebuilding.size + this.migrateWait.size, days: this.dayJobs.size };
  }

  private q(sql: string): StatementSync {
    let s = this.stmts.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      if (!this.readOnly && WRITE_SQL.test(sql)) this.counted(s);
      this.stmts.set(sql, s);
    }
    return s;
  }

  /** A writing statement's runs counted in `ctl[WANT]` (writing()): the writer thread lets them in first. */
  private counted(s: StatementSync): void {
    const run = s.run.bind(s);
    const get = s.get.bind(s);
    const all = s.all.bind(s);
    type Any = (...a: never[]) => unknown;
    const wrap = <F extends Any>(f: F): F => ((...a: Parameters<F>) => this.writing(() => f(...a))) as F;
    s.run = wrap(run);
    s.get = wrap(get);
    s.all = wrap(all);
  }

  /**
   * A write of this thread, counted while it waits for the lock and runs, so the writer thread commits at once and starts
   * nothing new meanwhile (writerThread.ts). Free with no thread; inside a transaction the transaction counts.
   *
   * Counted: every statement q() prepares that starts INSERT / UPDATE / DELETE / REPLACE (checked 2026-11-09: every q()
   * statement of the store starts with SELECT, PRAGMA freelist_count or one of those four), every tx(), spillTable() and
   * reclaimStep()'s incremental_vacuum. Not counted, and why that is fine:
   *   - the constructor's schema, columns and migrations: they run before startWriter, with no thread to wait for;
   *   - PRAGMA wal_autocheckpoint / cache_size switches: settings of the connection, no lock;
   *   - the checkpoint thread's FULL checkpoint (checkpointer.ts): it holds the lock 250 ms at most, against either writer;
   *   - compact.ts: offline, the indexer stopped; flow/ledgerWorker.ts opens the index read-only;
   *   - tests that write through `store.db` directly.
   * A write added through `this.db.prepare` or `this.db.exec` instead of q() / tx() would wait for the thread uncounted
   * (a transaction of the thread, TARGET_MS, in place of a row and a commit): use q() or tx(), or wrap it in writing().
   */
  private writing<T>(fn: () => T): T {
    const c = this.ctl;
    if (!c || this.depth > 0) return fn();
    Atomics.add(c, CTL_WANT, 1);
    try {
      return fn();
    } finally {
      if (Atomics.sub(c, CTL_WANT, 1) === 1) Atomics.notify(c, CTL_WANT);
    }
  }

  private depth = 0;

  /** Run `fn` in one transaction (all or nothing, one fsync). Nested calls join the outer one. */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) {
      this.depth++;
      try {
        return fn();
      } finally {
        this.depth--;
      }
    }
    return this.writing(() => {
      // Timed (2026-11-08): single small writes held the indexer's thread 93 s and 161 s, the whole budget of a turn being
      // 2 s - a lock, the disk or the work? Any part over SLOW_TX_MS is logged with its split.
      const t0 = performance.now();
      this.db.exec('BEGIN IMMEDIATE');
      const t1 = performance.now();
      this.noteLockWait(t1 - t0);
      this.depth = 1;
      try {
        const out = fn();
        const t2 = performance.now();
        this.db.exec('COMMIT');
        const t3 = performance.now();
        if (t1 - t0 > SLOW_TX_MS || t2 - t1 > SLOW_TX_MS || t3 - t2 > SLOW_TX_MS) {
          console.log(`[indexer] slow write: lock wait ${Math.round(t1 - t0)} ms, body ${Math.round(t2 - t1)} ms, commit ${Math.round(t3 - t2)} ms, checkpoint ${this.checkpointer?.state.running ? 'thread' : 'writer'}`);
        }
        return out;
      } catch (e) {
        this.db.exec('ROLLBACK');
        throw e;
      } finally {
        this.depth = 0;
      }
    });
  }

  /** This thread's waits for the write lock (BEGIN IMMEDIATE), for the status and writeBench.ts. */
  readonly lockWaits = { n: 0, maxMs: 0, over100: 0, samples: null as number[] | null };
  private noteLockWait(ms: number): void {
    const w = this.lockWaits;
    w.n++;
    if (ms > w.maxMs) w.maxMs = ms;
    if (ms > 100) w.over100++;
    w.samples?.push(ms);
  }

  // --- meta ------------------------------------------------------------------

  getMeta(key: string): string | null {
    const r = this.q('SELECT value FROM meta WHERE key = ?').get(key) as { value?: string } | undefined;
    return typeof r?.value === 'string' ? r.value : null;
  }

  setMeta(key: string, value: string): void {
    this.q('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  // --- accounts --------------------------------------------------------------

  upsertAccount(venue: Venue, address: string, a: { accountId?: number | null; label?: string | null }): void {
    this.q(
      `INSERT INTO accounts (venue, address, account_id, label) VALUES (?, ?, ?, ?)
       ON CONFLICT (venue, address) DO UPDATE SET
         account_id = COALESCE(excluded.account_id, accounts.account_id),
         label = COALESCE(excluded.label, accounts.label)`,
    ).run(venue, address, a.accountId ?? null, a.label ?? null);
  }

  setAccountValue(venue: Venue, address: string, value: number | null, at: number): void {
    this.q(
      `INSERT INTO accounts (venue, address, account_value, av_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (venue, address) DO UPDATE SET account_value = excluded.account_value, av_at = excluded.av_at`,
    ).run(venue, address, value, at);
  }

  account(venue: Venue, address: string): { accountId: number | null; label: string | null; accountValue: number | null; avAt: number | null } | null {
    const r = this.q('SELECT account_id, label, account_value, av_at FROM accounts WHERE venue = ? AND address = ?').get(venue, address) as
      | Record<string, unknown>
      | undefined;
    if (!r) return null;
    return {
      accountId: num(r.account_id),
      label: typeof r.label === 'string' ? r.label : null,
      accountValue: num(r.account_value),
      avAt: num(r.av_at),
    };
  }

  /** Every known SoDEX account id to address. */
  accountIds(venue: Venue): Map<number, string> {
    const rows = this.q('SELECT account_id, address FROM accounts WHERE venue = ? AND account_id IS NOT NULL').all(venue) as Array<{
      account_id: number;
      address: string;
    }>;
    return new Map(rows.map((r) => [r.account_id, r.address]));
  }

  /** The wallet behind a venue's numeric account id, when the index has seen the pair (one index seek). */
  accountAddress(venue: Venue, accountId: number): string | null {
    const r = this.q('SELECT address FROM accounts INDEXED BY accounts_id WHERE venue = ? AND account_id = ? LIMIT 1').get(venue, accountId) as { address?: string } | undefined;
    return typeof r?.address === 'string' ? r.address : null;
  }

  // --- fills / closes / coverage ---------------------------------------------

  /**
   * Insert fills. A REST row replaces a stream row with the same id; a stream
   * row never downgrades a REST row. Hyperliquid fills on the HIP-3 dex "xyz"
   * (`xyz:*`) are also filed under `tradexyz`, which is ranked on its own.
   */
  putFills(input: readonly FillRow[]): void {
    const rows = this.takeFills(input);
    if (rows.length) this.writeFillRows(rows);
  }

  /**
   * The rows of `input` the index takes, as putFills always chose them (and the xyz copies it files under trade.xyz).
   * `derived`: for each row taken, the index of the row it was copied from (-1: none), so a stop spills a copy only when
   * its original was written already.
   */
  private takeFills(input: readonly FillRow[], derived?: number[]): FillRow[] {
    const rows: FillRow[] = [];
    if (!input.length) return rows;
    const maxT = Date.now() + MAX_AHEAD_MS;
    const take = (f: FillRow, from: number): boolean => {
      // A time no venue can have produced (0, seconds, microseconds): never stored.
      if (!(f.t >= MIN_ROW_T && f.t <= maxT)) {
        this.noteBad(f.venue, f.address, f.id, f.t);
        return false;
      }
      if (f.src === 0 && this.restAnswered(f.venue, f.address, f.t)) {
        this.streamUnderRest++;
        return false;
      }
      // The day is frozen: its rows were complete when they were summed, so this is a re-read of one of them.
      if (this.frozenDay(f.venue, f.address, Math.floor(f.t / DAY))) {
        this.totals.late++;
        return false;
      }
      rows.push(f);
      derived?.push(from);
      return true;
    };
    for (const f of input) {
      const took = take(f, -1);
      if (f.venue === 'hyperliquid' && f.symbol.startsWith(XYZ)) take({ ...f, venue: 'tradexyz' }, took ? rows.length - 1 : -1);
    }
    if (this.dropping.size) for (const f of rows) this.keepWallet(f.venue, f.address, f.t);
    return rows;
  }

  /** Rows putFills took, written on this thread in one transaction with what changed rows mark. */
  private writeFillRows(rows: readonly FillRow[]): void {
    if (!rows.length) return;
    const ins = this.q(FILL_UPSERT);
    // Only a row that is new or differs marks its day (and its trader's version): a re-read of rows
    // already held changed nothing, yet marked every day it touched dirty - and dropped the day sums
    // kept to go on from (liveDays), so a market maker's day was summed whole again on every read.
    const changed: FillRow[] = [];
    this.tx(() => {
      for (const f of rows) {
        if (Number(ins.run(f.venue, f.address, f.id, f.t, f.symbol, f.side, f.px, f.sz, f.fee, f.closedPnl, f.oid, f.src).changes) > 0) changed.push(f);
      }
      for (const a of new Set(changed.map((f) => `${f.venue}|${f.address}`))) {
        const [venue, address] = a.split('|') as [Venue, string];
        this.bump(venue, address);
      }
      // In the same transaction: a day that is now behind its fills is written down with them.
      for (const f of changed) this.markDay(f.venue, f.address, f.t);
    });
  }

  /**
   * putFills through the writer thread (writerThread.ts): the rows are chosen here and now, written there, and what the
   * changed ones mark is done here when the answer comes. Resolves once every row is in the file. With the thread off,
   * putFills itself, within the call.
   */
  async putFillsAsync(input: readonly FillRow[], o: { stream?: boolean } = {}): Promise<void> {
    // A wallet read's pages are warmed here; the streams' flush did it before it took its rows (engine.ts handOver).
    if (!o.stream && this.writer?.on && this.warmer?.on) await this.warmFills(input);
    if (!this.writer?.on) return this.putFills(input);
    const derived: number[] = [];
    const rows = this.takeFills(input, derived);
    // A wallet read (not the streams' flush): ahead of the stream backlog, so its lane is not held behind it.
    if (rows.length) await this.sendFills(rows, derived, undefined, !o.stream);
  }

  /** putFills a slice at a time, `pause()` between: one page of a busy trader's history is 2,000 rows, written from the caller's turn. */
  async putFillsSliced(input: readonly FillRow[], pause: () => Promise<void>): Promise<void> {
    // The writer thread takes the page whole: its transactions are cut by time there, and this thread is not held.
    if (this.writer?.on) return this.putFillsAsync(input);
    for (let i = 0; i < input.length; i += FILL_SLICE) {
      if (i) await pause();
      this.putFills(input.slice(i, i + FILL_SLICE));
    }
  }

  putCloses(input: readonly CloseRow[]): void {
    if (!input.length) return;
    const maxT = Date.now() + MAX_AHEAD_MS;
    const rows = input.filter((c) => {
      if (!(c.t >= MIN_ROW_T && c.t <= maxT)) {
        this.noteBad(c.venue, c.address, c.id, c.t);
        return false;
      }
      if (this.frozenDay(c.venue, c.address, Math.floor(c.t / DAY))) {
        this.totals.late++;
        return false;
      }
      return true;
    });
    if (!rows.length) return;
    if (this.dropping.size) for (const c of rows) this.keepWallet(c.venue, c.address, c.t);
    const ins = this.q(
      `INSERT INTO closes (venue, address, id, t, opened_t, symbol, pnl) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (venue, address, id) DO UPDATE SET t = excluded.t, opened_t = excluded.opened_t,
         symbol = excluded.symbol, pnl = excluded.pnl`,
    );
    this.tx(() => {
      for (const c of rows) ins.run(c.venue, c.address, c.id, c.t, c.openedT, c.symbol, c.pnl);
      for (const c of rows) this.bump(c.venue, c.address);
      for (const c of rows) this.markDay(c.venue, c.address, c.t);
    });
  }

  coverage(venue: Venue, address: string, kind: HistoryKind): Coverage | null {
    const r = this.q('SELECT from_t, to_t, exhausted, capped, rest_at FROM coverage WHERE venue = ? AND address = ? AND kind = ?').get(
      venue,
      address,
      kind,
    ) as Record<string, number> | undefined;
    if (!r) return null;
    return { fromT: r.from_t!, toT: r.to_t!, exhausted: r.exhausted === 1, capped: r.capped === 1, restAt: r.rest_at! };
  }

  /**
   * One wallet's raw fills with fromT <= t <= toT, newest first (time, then id), at most `limit`:
   * a backwards walk of fills_t, no sort and no scan. `beforeId` continues a walk that stopped at
   * (toT, beforeId): only rows older than that one. Read-only; the copy page's charts
   * (indexer/walletFills.ts).
   */
  walletFillRows(venue: Venue, address: string, fromT: number, toT: number, limit: number, beforeId?: string): WalletFillRow[] {
    const cols = 'SELECT id, t, symbol, side, px, sz, fee, closed_pnl, oid, src FROM fills INDEXED BY fills_t WHERE venue = ? AND address = ? AND t >= ? AND t <= ?';
    const rows = beforeId === undefined
      ? this.q(`${cols} ORDER BY t DESC, id DESC LIMIT ?`).all(venue, address, fromT, toT, limit)
      : this.q(`${cols} AND (t < ? OR id < ?) ORDER BY t DESC, id DESC LIMIT ?`).all(venue, address, fromT, toT, toT, beforeId, limit);
    return rows as unknown as WalletFillRow[];
  }

  /** The signed size each symbol's fills in (fromT, toT] add up to - a walk of fills_t over that span. Read-only (indexer/walletFills.ts positionsAt). */
  fillsNetBySymbol(venue: Venue, address: string, fromT: number, toT: number): Array<{ symbol: string; net: number }> {
    if (!(toT > fromT)) return [];
    return this.q('SELECT symbol, SUM(CASE WHEN side > 0 THEN sz ELSE -sz END) AS net FROM fills INDEXED BY fills_t WHERE venue = ? AND address = ? AND t > ? AND t <= ? GROUP BY symbol')
      .all(venue, address, fromT, toT) as Array<{ symbol: string; net: number }>;
  }

  /** The time of the wallet's newest fills row of any source (null: none) - one step down fills_t. Read-only (indexer/walletFills.ts lastTrades). */
  newestRowT(venue: Venue, address: string): number | null {
    const r = this.q('SELECT MAX(t) AS t FROM fills INDEXED BY fills_t WHERE venue = ? AND address = ?').get(venue, address) as { t?: number | null } | undefined;
    return r?.t ?? null;
  }

  /** The day after the wallet's newest frozen day (0: none) - read from the file, not the writer's cache: raw rows exist from there on. */
  rawFromDay(venue: Venue, address: string): number {
    const r = this.q('SELECT MAX(day) AS d FROM fill_day WHERE venue = ? AND address = ? AND frozen = 1').get(venue, address) as { d: number | null } | undefined;
    return r?.d == null ? 0 : r.d + 1;
  }

  /**
   * Record that [fromT, toT] is now held completely. Merged with what was held
   * if the two touch or overlap; otherwise the newer range wins (the gap is
   * refilled by the next backfill).
   */
  /**
   * The held range's last REST check moved to `now` without a read: the stream covers it to now (hlSyncFills). The range
   * and the wallet's version stay (nothing new was stored, so no board figure needs summing again).
   */
  touchRest(venue: Venue, address: string, kind: HistoryKind, now: number): void {
    if (this.readOnly) return;
    if (venue === 'hyperliquid' && kind === 'fills') this.touchRest('tradexyz', address, kind, now);
    this.q('UPDATE coverage SET rest_at = ? WHERE venue = ? AND address = ? AND kind = ? AND rest_at < ?').run(now, venue, address, kind, now);
  }

  addCoverage(venue: Venue, address: string, kind: HistoryKind, span: { fromT: number; toT: number; exhausted?: boolean; capped?: boolean }, now: number): Coverage {
    // A Hyperliquid fill history is also the xyz dex's history over the same span.
    if (venue === 'hyperliquid' && kind === 'fills') this.addCoverage('tradexyz', address, kind, span, now);
    // A read landed for a wallet whose leftovers were being dropped: what is left stays.
    if (this.dropping.size) this.keepWallet(venue, address, 0);
    const prev = this.coverage(venue, address, kind);
    let next: Coverage;
    if (prev && span.fromT <= prev.toT && span.toT >= prev.fromT) {
      const older = span.fromT <= prev.fromT;
      next = {
        fromT: Math.min(prev.fromT, span.fromT),
        toT: Math.max(prev.toT, span.toT),
        exhausted: older ? !!span.exhausted : prev.exhausted,
        capped: older ? !!span.capped : prev.capped,
        restAt: now,
      };
    } else if (prev && span.toT < prev.fromT) {
      // An older piece that does not reach the held range: keep the held range.
      return prev;
    } else {
      next = { fromT: span.fromT, toT: span.toT, exhausted: !!span.exhausted, capped: !!span.capped, restAt: now };
    }
    this.q(
      `INSERT INTO coverage (venue, address, kind, from_t, to_t, exhausted, capped, rest_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (venue, address, kind) DO UPDATE SET from_t = excluded.from_t, to_t = excluded.to_t,
         exhausted = excluded.exhausted, capped = excluded.capped, rest_at = excluded.rest_at`,
    ).run(venue, address, kind, next.fromT, next.toT, next.exhausted ? 1 : 0, next.capped ? 1 : 0, next.restAt);
    this.bump(venue, address);
    return next;
  }

  /** Distinct orders since `fromT` (and optionally before `toT`). */
  orderCount(venue: Venue, address: string, fromT: number, toT = Number.MAX_SAFE_INTEGER): number {
    if (toT === Number.MAX_SAFE_INTEGER) {
      if (this.withAgg(venue, address)) {
        const { d0, whole } = this.firstDay(venue, address, fromT);
        const part = whole ? 0 : this.dayRows(venue, address, fromT, (d0 + 1) * DAY).get(d0)?.trades ?? 0;
        return part + this.tradesAfter(venue, address, whole ? d0 - 1 : d0);
      }
      if (!this.readOnly) return this.cappedTrades(venue, address, fromT, PARTIAL_CAP);
    }
    // The raw rows in range, plus the frozen days that lie wholly inside it.
    let n = 0;
    const count = this.q(`SELECT COUNT(DISTINCT ${ORDER_KEY}) AS n FROM fills WHERE venue = ? AND address = ? AND t >= ? AND t < ?`);
    for (const [a, b] of this.rawSpans(venue, address, fromT, toT === END ? END : toT + 1)) {
      n += (count.get(venue, address, a, b) as { n: number }).n;
    }
    const lastDay = toT === END ? END : Math.floor((toT + 1) / DAY) - 1;
    const frz = this.q('SELECT COALESCE(SUM(trades), 0) AS n FROM fill_day WHERE venue = ? AND address = ? AND day >= ? AND day <= ? AND frozen = 1')
      .get(venue, address, Math.floor(fromT / DAY), lastDay) as { n: number };
    return n + frz.n;
  }

  /**
   * What closed positions prove about trades since `fromT`: each close is a
   * trade, and a position opened AND closed in the window is at least two.
   * Closes of frozen days count from their day rows (`roundTrips` then counts
   * days with one, which is all the caller asks: more than none).
   */
  closeEvidence(venue: Venue, address: string, fromT: number): { closes: number; roundTrips: number } {
    let closes = 0;
    let roundTrips = 0;
    const raw = this.q(
      `SELECT COUNT(*) AS n, SUM(CASE WHEN opened_t >= ? THEN 1 ELSE 0 END) AS rt FROM closes WHERE venue = ? AND address = ? AND t >= ? AND t < ?`,
    );
    for (const [a, b] of this.rawSpans(venue, address, fromT, END)) {
      const r = raw.get(fromT, venue, address, a, b) as { n: number; rt: number | null };
      closes += r.n;
      roundTrips += r.rt ?? 0;
    }
    // Only SoDEX keeps closed positions; elsewhere a day row's `closes` are runs of fills.
    if (venue === 'sodex' && this.frozenUpTo(venue, address) > Math.floor(fromT / DAY)) {
      const f = this.q(
        `SELECT COALESCE(SUM(closes), 0) AS n, COALESCE(SUM(CASE WHEN open_max >= ? THEN 1 ELSE 0 END), 0) AS rt
         FROM fill_day WHERE venue = ? AND address = ? AND day >= ? AND frozen = 1`,
      ).get(fromT, venue, address, Math.floor(fromT / DAY)) as { n: number; rt: number };
      closes += f.n;
      roundTrips += f.rt;
    }
    return { closes, roundTrips };
  }

  // --- retention: what readers need to know -----------------------------------------------------

  /** The day after the trader's newest frozen day (0 = none): a row or a window start from there on is never in a frozen day. */
  private frozenUpTo(venue: Venue, address: string): number {
    const k = `${venue}|${address}`;
    let d = this.frozenTo.get(k);
    if (d === undefined) {
      const r = this.q('SELECT MAX(day) AS d FROM fill_day WHERE venue = ? AND address = ? AND frozen = 1').get(venue, address) as { d: number | null } | undefined;
      d = r?.d == null ? 0 : r.d + 1;
      if (this.frozenTo.size > WALLET_MEMO_MAX) this.frozenTo.clear();
      this.frozenTo.set(k, d);
    }
    return d;
  }

  /** The day's raw rows are pruned: its day row is final. */
  private frozenDay(venue: Venue, address: string, day: number): boolean {
    if (day >= this.frozenUpTo(venue, address)) return false;
    const r = this.q('SELECT frozen FROM fill_day WHERE venue = ? AND address = ? AND day = ?').get(venue, address, day) as { frozen: number | null } | undefined;
    return r?.frozen === 1;
  }

  /** Whether a day's raw rows have been pruned (its figures come from its day row). */
  dayFrozen(venue: Venue, address: string, day: number): boolean {
    return this.frozenDay(venue, address, day);
  }

  /**
   * A window's first day and how it is read: its raw rows from `fromT` on, or -
   * once they are pruned - its whole day row (the window then starts at that
   * day's 00:00 UTC; exact for `ytd` and `all`, which start there anyway).
   */
  private firstDay(venue: Venue, address: string, fromT: number): { d0: number; whole: boolean } {
    const d0 = Math.floor(fromT / DAY);
    return { d0, whole: this.frozenDay(venue, address, d0) };
  }

  private tradesAfter(venue: Venue, address: string, day: number): number {
    return (this.q('SELECT COALESCE(SUM(trades), 0) AS n FROM fill_day WHERE venue = ? AND address = ? AND day > ?').get(venue, address, day) as { n: number }).n;
  }

  /**
   * The stretches of [fromT, toT) whose raw rows count on their own: all of
   * it, minus days that are frozen while their raw rows are still being
   * deleted (those rows are already in their day rows).
   */
  private rawSpans(venue: Venue, address: string, fromT: number, toT: number): Array<[number, number]> {
    const p = this.pruning.size ? this.pruning.get(`${venue}|${address}`) : undefined;
    if (!p) return fromT < toT ? [[fromT, toT]] : [];
    const a = p.lo * DAY;
    const b = p.hi * DAY;
    const out: Array<[number, number]> = [];
    if (fromT < a) out.push([fromT, Math.min(a, toT)]);
    if (toT > b) out.push([Math.max(fromT, b), toT]);
    return out.filter(([x, y]) => x < y);
  }

  private noteBad(venue: Venue, address: string, id: string, t: number): void {
    this.totals.badTime++;
    this.lastBad = `${venue} ${address} ${id} t=${t}`;
  }

  /** Trades, volume, most-traded symbols and closes in [fromT, now]. */
  // --- day aggregates ------------------------------------------------------------
  //
  // A market maker's fills run to millions of rows, and a board rebuild used to
  // scan them per trader and window (seconds each, every pass). Per trader and
  // UTC day the index keeps what the boards read - distinct trades, volume,
  // closes and wins, volume per market - built once from the fills, then only
  // the days that get new fills are summed again (flushAggregates). A window is
  // its whole days from these rows plus one scan of the partial first day.

  private aggIsReady(venue: Venue, address: string): boolean {
    const k = `${venue}|${address}`;
    const hit = this.aggReady.get(k);
    if (hit !== undefined) return hit;
    const ready = !!this.q('SELECT 1 AS x FROM fill_agg WHERE venue = ? AND address = ?').get(venue, address);
    this.aggReady.set(k, ready);
    if (this.aggReady.size > WALLET_MEMO_MAX) this.aggReady.clear();
    return ready;
  }

  /** `onDisk`: the writer thread wrote the day's `fill_dirty` row with the fill (writerThread.ts); only the memory is behind. */
  private markDay(venue: Venue, address: string, t: number, onDisk = false): void {
    if (this.readOnly) return;
    const d = Math.floor(t / DAY);
    const dk = `${venue}|${address}|${d}`;
    this.dayVersion.set(dk, (this.dayVersion.get(dk) ?? 0) + 1);
    if (this.dayVersion.size > 500_000) { this.dayVersion.clear(); this.partialMemo.clear(); this.dropHeld(); }
    // A row at or before the last one a kept sum ate: going on from there would miss it.
    const live = this.liveDays.get(`${venue}|${address}|${d}`);
    if (live && t <= live.seen) this.liveDays.delete(`${venue}|${address}|${d}`);
    // Likewise a background sum of that day that has already passed it: written, but not kept.
    const bg = this.dayJobs.get(`${venue}|${address}|${d}`);
    if (bg && t <= bg.seen) bg.noKeep = true;
    // A row changed in a stretch being summed for freezing: that sum is void.
    const j = this.job;
    if (j && j.phase === 'scan' && d >= j.lo && d < j.hi && j.venue === venue && j.address === address) j.stale = true;
    // A frozen day is final: never summed again.
    if (this.frozenDay(venue, address, d)) return;
    // A build in flight sums this day from what it reads; whatever it had read by now, the
    // day is summed again once the build has landed (buildAggregates).
    const b = this.building.get(`${venue}|${address}`) ?? this.rebuilding.get(`${venue}|${address}`);
    if (b) b.touched.add(d);
    // Day rows exist: this one is behind its fills from now on.
    if (this.aggIsReady(venue, address)) {
      if (onDisk) this.dirtyDays.add(`${venue}|${address}|${d}`);
      else this.dirty(venue, address, d);
    }
  }

  /**
   * The day's row is behind its fills. Kept on disk too (`fill_dirty`), so a
   * restart does not forget it: the mark used to live in memory only, and
   * every restart left the rows of the last minutes' days short for good.
   */
  private dirty(venue: Venue, address: string, day: number): void {
    const k = `${venue}|${address}|${day}`;
    if (this.dirtyDays.has(k)) return;
    this.dirtyDays.add(k);
    this.q('INSERT OR IGNORE INTO fill_dirty (venue, address, day) VALUES (?, ?, ?)').run(venue, address, day);
  }

  /** The day's row is level with its fills again (unless a row arrived since it was summed). */
  private clean(venue: Venue, address: string, day: number): void {
    const k = `${venue}|${address}|${day}`;
    if (this.dirtyDays.has(k)) return;
    // Rows of the day are with the writer thread: its mark may be in the file already and the answer not here yet. Gone
    // now, the day's row would be short for good should the process die before the answer.
    if (this.inflightDays.has(k)) return;
    this.q('DELETE FROM fill_dirty WHERE venue = ? AND address = ? AND day = ?').run(venue, address, day);
  }

  // --- the resumable day scan --------------------------------------------------------
  //
  // One pass over a trader's fills in time order, SCAN_CHUNK rows at a time,
  // summing per UTC day: distinct trades (block time, market, side), volume,
  // volume per market, and the REST fills the close definition needs. A job
  // can stop after any chunk and go on later, so a market maker's millions
  // of stream rows never hold the event loop: the old per-slice SQL
  // aggregates held it 2.6-7.4 s at a time (profiled 2026-09-29).

  private newJob(venue: Venue, address: string, from: number, to: number): ScanJob {
    return { venue, address, from, to, cursor: from, day: Number.NaN, days: new Map(), touched: new Set(), seen: Number.NEGATIVE_INFINITY };
  }

  private accOf(job: ScanJob, d: number): DayAcc {
    let a = job.days.get(d);
    if (!a) {
      job.days.set(d, (a = { trades: 0, lastT: Number.NaN, atT: new Set(), volume: 0, syms: new Map(), rest: [], fills: 0, pnl: 0, fee: 0, firstT: Number.NaN }));
    }
    return a;
  }

  /**
   * The scan has passed a day: its closes are counted and its fills let go.
   * (Held to the end of the job, a market maker's quarter of REST fills was
   * hundreds of MB.)
   */
  private seal(job: ScanJob): void {
    const a = job.days.get(job.day);
    if (!a || a.runs || job.venue === 'sodex') return;
    const c = closeRuns(a.rest);
    a.runs = { closes: c.closes, wins: c.wins };
    a.rest = [];
  }

  private eat(job: ScanJob, rows: ReadonlyArray<ScanRow>): void {
    const keep = job.keep;
    for (const r of rows) {
      keep?.push(r);
      if (r.t > job.seen) job.seen = r.t;
      const day = Math.floor(r.t / DAY);
      // Rows come in time order: a new day means the one before is complete.
      if (day !== job.day) {
        this.seal(job);
        job.day = day;
      }
      const a = this.accOf(job, day);
      if (r.t !== a.lastT) {
        a.trades += a.atT.size;
        a.atT.clear();
        a.lastT = r.t;
      }
      a.atT.add(`${r.symbol}|${r.side}`);
      a.volume += r.v;
      a.syms.set(r.symbol, (a.syms.get(r.symbol) ?? 0) + r.v);
      // What stands in for the raw rows once they are pruned (realized, fillExtent).
      a.fills++;
      if (r.closed_pnl !== null) a.pnl += r.closed_pnl;
      if (r.fee !== null) a.fee += r.fee;
      if (!(a.firstT <= r.t)) a.firstT = r.t;
      // A REST fill with no realised PnL is an opening fill (0); a stream print's is unknown (skipped).
      if (r.closed_pnl !== null || r.src === 1) a.rest.push({ symbol: r.symbol, t: r.t, side: r.side, closedPnl: r.closed_pnl ?? 0 });
    }
  }

  /**
   * Scan up to `maxRows` more rows of a job. Returns true when the job has
   * reached its end. Rows of one timestamp are never split across chunks.
   */
  private scanStep(job: ScanJob, maxRows: number, budgetMs = Number.POSITIVE_INFINITY): boolean {
    if (job.cursor >= job.to) return true;
    // Row by row, not `all`: rows off the page cache cost a disk read each (~11 ms here), and a chunk of 1,000 of
    // them held the thread 11.7 s in one call (profile 2026-11-05 18:58). Past the budget it stops as a full chunk
    // does: what it read up to its last timestamp counts, and the next step starts at that timestamp.
    const t0 = Date.now();
    const rows: ScanRow[] = [];
    let cutShort = false;
    for (const r of this.q(
      `SELECT t, symbol, side, px * sz AS v, closed_pnl, fee, src FROM fills
       WHERE venue = ? AND address = ? AND t >= ? AND t < ? ORDER BY t LIMIT ?`,
    ).iterate(job.venue, job.address, job.cursor, job.to, maxRows + 1)) {
      rows.push(r as unknown as ScanRow);
      // Not inside one timestamp: stopping there would send it to the query for all of a timestamp below, for nothing.
      if (rows.length >= 2 && rows[0]!.t !== rows[rows.length - 1]!.t && Date.now() - t0 >= budgetMs) {
        cutShort = rows.length <= maxRows;
        break;
      }
    }
    if (rows.length <= maxRows && !cutShort) {
      this.eat(job, rows);
      job.cursor = job.to;
      return true;
    }
    const cut = rows[rows.length - 1]!.t;
    if (rows[0]!.t === cut) {
      // One timestamp with more rows than a chunk: take all of it at once.
      this.eat(job, this.q(
        // By the time index, by name: left to itself (no sqlite_stat1) SQLite reads this through the primary key,
        // every fill the trader ever had. That was the indexer's longest stalls, 57 s for one call (2026-11-05).
        'SELECT t, symbol, side, px * sz AS v, closed_pnl, fee, src FROM fills INDEXED BY fills_t WHERE venue = ? AND address = ? AND t = ?',
      ).all(job.venue, job.address, cut) as ScanRow[]);
      job.cursor = cut + 1;
    } else {
      this.eat(job, rows.filter((r) => r.t < cut));
      job.cursor = cut;
    }
    return job.cursor >= job.to;
  }

  /**
   * One scan step of background work (builds, re-sums, the retention), sized
   * to stay at a few ms whatever the disk does: a fill is found through the
   * time index and then fetched by its key, so on pages that are not in
   * memory every row is a seek: 1,000 Hyperliquid fills took 130-390 ms on
   * the live file (its trade ids are random, so a trader's fills of one day
   * are spread over all of its pages), 12 ms for Lighter's, whose ids run in
   * time order (measured 2026-10-02). Rows of one timestamp are never split.
   */
  private step(job: ScanJob): boolean {
    const t0 = Date.now();
    const done = this.scanStep(job, this.chunk, this.scanBudgetMs);
    const ms = Date.now() - t0;
    if (ms > 20) this.chunk = Math.max(25, this.chunk >> 1);
    else if (ms < 5) this.chunk = Math.min(SCAN_CHUNK, this.chunk << 1);
    return done;
  }

  /** A finished job's day rows (SoDEX closes from the closes table, everyone else's by the close definition). */
  private finish(job: ScanJob): Map<number, DayAgg> {
    const out = new Map<number, DayAgg>();
    for (const [d, a] of job.days) {
      const c = job.venue === 'sodex' ? { closes: 0, wins: 0 } : a.runs ?? closeRuns(a.rest);
      out.set(d, {
        trades: a.trades + a.atT.size, volume: a.volume, closes: c.closes, wins: c.wins, syms: a.syms,
        fills: a.fills, net: a.pnl - a.fee, firstT: Number.isFinite(a.firstT) ? a.firstT : null, openMax: null,
      });
    }
    if (job.venue === 'sodex') {
      for (const r of this.q(
        `SELECT t / ${DAY} AS d, COUNT(*) AS n, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS w, MAX(opened_t) AS om FROM closes
         WHERE venue = ? AND address = ? AND t >= ? AND t < ? GROUP BY d`,
      ).all(job.venue, job.address, job.from, job.to) as Array<{ d: number; n: number; w: number | null; om: number | null }>) {
        const x = out.get(r.d) ?? { trades: 0, volume: 0, closes: 0, wins: 0, syms: new Map<string, number>(), fills: 0, net: 0, firstT: null, openMax: null };
        x.closes = r.n;
        x.wins = r.w ?? 0;
        x.openMax = r.om;
        out.set(r.d, x);
      }
    }
    return out;
  }

  /** Per-day rows computed from the fills (and SoDEX closes) in [fromT, toT), in one go. */
  private dayRows(venue: Venue, address: string, fromT: number, toT: number): Map<number, DayAgg> {
    const job = this.newJob(venue, address, fromT, toT);
    while (!this.scanStep(job, SCAN_CHUNK)) { /* to the end */ }
    return this.finish(job);
  }

  /**
   * Closes and wins per UTC day in [fromT, toT), by the shared definition
   * (valuedesk/winRate.ts closeRuns): runs of reducing fills per market,
   * split at day boundaries so a day's figure never depends on another day.
   * Only fills with a known realised PnL (REST rows) take part.
   */
  private closesByDay(venue: Venue, address: string, fromT: number, toT: number): Array<{ d: number; n: number; w: number }> {
    const rows = this.q(
      `SELECT symbol, t, side, COALESCE(closed_pnl, 0) AS closed_pnl FROM fills
       WHERE venue = ? AND address = ? AND t >= ? AND t < ? AND (closed_pnl IS NOT NULL OR src = 1)`,
    ).all(venue, address, fromT, toT) as Array<{ symbol: string; t: number; side: number; closed_pnl: number }>;
    const byDay = new Map<number, Array<{ symbol: string; t: number; side: number; closedPnl: number }>>();
    for (const r of rows) {
      const d = Math.floor(r.t / DAY);
      const l = byDay.get(d);
      const f = { symbol: r.symbol, t: r.t, side: r.side, closedPnl: r.closed_pnl };
      if (l) l.push(f);
      else byDay.set(d, [f]);
    }
    const out: Array<{ d: number; n: number; w: number }> = [];
    for (const [d, list] of byDay) {
      const c = closeRuns(list);
      out.push({ d, n: c.closes, w: c.wins });
    }
    return out;
  }

  /** Write day rows. A frozen row is never replaced; `frozen` writes the rows as final. */
  private writeDays(venue: Venue, address: string, days: Map<number, DayAgg>, frozen = false): void {
    const ins = this.q(
      `INSERT INTO fill_day (venue, address, day, trades, volume, closes, wins, syms, fills, net, first_t, open_max, frozen)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (venue, address, day) DO UPDATE SET trades = excluded.trades, volume = excluded.volume,
         closes = excluded.closes, wins = excluded.wins, syms = excluded.syms, fills = excluded.fills, net = excluded.net,
         first_t = excluded.first_t, open_max = excluded.open_max, frozen = excluded.frozen
       WHERE COALESCE(fill_day.frozen, 0) = 0`,
    );
    for (const [d, x] of days) {
      const top = [...x.syms].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([s, v]) => [s, Math.round(v)]);
      ins.run(venue, address, d, x.trades, x.volume, x.closes, x.wins, JSON.stringify(top), x.fills, x.net, x.firstT, x.openMax, frozen ? 1 : 0);
    }
  }

  /** Queue a trader's day aggregates to be built from its fills (buildAggregates). */
  private queueAgg(venue: Venue, address: string, rebuild = false): void {
    const k = `${venue}|${address}`;
    if (this.building.has(k) || (rebuild && this.rebuilding.has(k))) return;
    // A first build supersedes a queued re-sum.
    if (!rebuild) this.rebuilding.delete(k);
    let first = this.oldestRaw(venue, address);
    if (venue === 'sodex') {
      // SoDEX closes reach back before the first stream fill: the day rows start with the first of either.
      // (Starting at the first fill, a re-sum dropped every close before it.)
      const c = num((this.q('SELECT MIN(t) AS t FROM closes WHERE venue = ? AND address = ?').get(venue, address) as { t: number | null } | undefined)?.t);
      if (c !== null && (first === null || c < first)) first = c;
    }
    const now = Date.now();
    const start = first === null ? now : Math.floor(first / DAY) * DAY;
    (rebuild ? this.rebuilding : this.building).set(k, this.newJob(venue, address, start, (Math.floor(now / DAY) + 1) * DAY));
  }

  /**
   * Run queued aggregate work for up to `budgetMs`, a chunk of rows at a time:
   * first builds (a board is waiting), then dirty days too large to sum at
   * once, then re-sums under a newer close definition. Returns how many
   * traders are still building.
   *
   * `resumMs`: the share of that time re-sums may take. They are housekeeping
   * and read every fill a trader has - on pages that are not in memory, one
   * seek per row - so the caller keeps it small while its loop is behind.
   */
  buildAggregates(budgetMs = 40, resumMs = budgetMs): number {
    if (this.readOnly) return 0;
    const t0 = Date.now();
    const left = () => this.building.size + this.rebuilding.size + this.migrateWait.size;
    const over = () => Date.now() - t0 >= budgetMs;
    this.feedMigration();
    for (const map of [this.building, this.dayJobs, this.rebuilding]) {
      const until = map === this.rebuilding ? Math.min(t0 + budgetMs, Date.now() + resumMs) : t0 + budgetMs;
      const spent = (): boolean => Date.now() >= until;
      for (const [k, job] of map) {
        let done = false;
        while (!spent() && !(done = this.step(job))) { /* next chunk */ }
        if (!done) return left();
        const days = this.finish(job);
        if (map === this.dayJobs) {
          // One day of a heavy trader, summed in the background.
          this.tx(() => {
            this.q('DELETE FROM fill_day WHERE venue = ? AND address = ? AND day = ? AND COALESCE(frozen, 0) = 0').run(job.venue, job.address, Math.floor(job.from / DAY));
            this.writeDays(job.venue, job.address, days);
            this.clean(job.venue, job.address, Math.floor(job.from / DAY));
          });
          map.delete(k);
          this.keepLive(k, job);
          this.bump(job.venue, job.address);
          continue;
        }
        this.tx(() => {
          // Frozen days stay: their raw rows are gone, so they cannot be summed again.
          this.q('DELETE FROM fill_day WHERE venue = ? AND address = ? AND COALESCE(frozen, 0) = 0').run(job.venue, job.address);
          this.writeDays(job.venue, job.address, days);
          this.q('INSERT OR REPLACE INTO fill_agg (venue, address, built_at, def) VALUES (?, ?, ?, ?)').run(job.venue, job.address, Date.now(), AGG_COLS);
        });
        map.delete(k);
        this.aggReady.set(k, true);
        this.netReady.set(k, true);
        this.migrateFlying.delete(k);
        // Days that got rows while the build ran: what it wrote for them may predate those rows.
        for (const d of job.touched) this.dirty(job.venue, job.address, d);
        this.bump(job.venue, job.address);
        this.feedMigration();
        if (spent()) break;
      }
      if (over()) break;
    }
    if (this.migrating && !this.migrateList.length && !this.migrateWait.size && !this.migrateFlying.size) this.finishMigration();
    return left();
  }

  /** A dirty day may be summed again now (not within aggRefreshMs of its last sum). */
  private due(k: string, now: number): boolean {
    return now - (this.refreshedAt.get(k) ?? 0) >= this.aggRefreshMs;
  }

  /**
   * Sum one dirty day again. A small day is summed at once; a day with more
   * than SYNC_DAY_ROWS rows (a market maker's today) moves on in the
   * background (buildAggregates), keeping its last sum meanwhile.
   */
  private refreshKey(k: string, now: number): void {
    this.dirtyDays.delete(k);
    this.refreshedAt.set(k, now);
    if (this.refreshedAt.size > 100_000) this.refreshedAt.clear();
    if (this.dayJobs.has(k)) return;
    const [venue, address, day] = k.split('|') as [Venue, string, string];
    const d = Number(day);
    if (this.frozenDay(venue, address, d)) { this.liveDays.delete(k); return this.clean(venue, address, d); }
    const job = this.resumeLive(k) ?? this.newJob(venue, address, d * DAY, (d + 1) * DAY);
    const t0 = Date.now();
    while (!this.step(job)) {
      // Too many rows - or too slow a disk - to sum at once: it goes on in the background.
      // Its mark stays on disk until that sum has landed.
      if ((job.days.get(d)?.fills ?? 0) >= SYNC_DAY_ROWS || Date.now() - t0 > 30) {
        this.dayJobs.set(k, job);
        return;
      }
    }
    this.tx(() => {
      this.q('DELETE FROM fill_day WHERE venue = ? AND address = ? AND day = ? AND COALESCE(frozen, 0) = 0').run(venue, address, d);
      this.writeDays(venue, address, this.finish(job));
      this.clean(venue, address, d);
    });
    this.keepLive(k, job);
  }

  /** A kept sum of the day, set to go on after its last row (null: none - sum the day whole). */
  private resumeLive(k: string): ScanJob | null {
    const job = this.liveDays.get(k);
    if (!job || !Number.isFinite(job.seen)) return null;
    this.liveDays.delete(k);
    job.cursor = job.seen + 1;
    return job;
  }

  /** Keep a day's finished sum to go on from: today's and yesterday's only, LIVE_DAYS_MAX at most (the oldest go). */
  private keepLive(k: string, job: ScanJob): void {
    const d = Math.floor(job.from / DAY);
    if (job.noKeep || job.to - job.from !== DAY || d < Math.floor(Date.now() / DAY) - 1) return;
    this.liveDays.delete(k);
    this.liveDays.set(k, job);
    if (this.liveDays.size > LIVE_DAYS_MAX) this.liveDays.delete(this.liveDays.keys().next().value!);
  }

  /** Bring due dirty days up to date, for up to `budgetMs`. Returns how many stay dirty. */
  flushAggregates(budgetMs = 40): number {
    if (this.readOnly) return 0;
    const t0 = Date.now();
    for (const k of [...this.dirtyDays]) {
      if (Date.now() - t0 > budgetMs) break;
      if (this.due(k, t0)) this.refreshKey(k, t0);
    }
    return this.dirtyDays.size;
  }

  private refreshDirtyOf(venue: Venue, address: string): void {
    const prefix = `${venue}|${address}|`;
    const now = Date.now();
    for (const k of [...this.dirtyDays]) if (k.startsWith(prefix) && this.due(k, now)) this.refreshKey(k, now);
  }

  /** The aggregates are usable for this trader; if not, the writer queues their build. */
  private withAgg(venue: Venue, address: string, refresh = true): boolean {
    if (!this.aggIsReady(venue, address)) {
      if (!this.readOnly) this.queueAgg(venue, address);
      return false;
    }
    // Someone reads this trader now (a board, the stats sweep): its re-sum goes first.
    // Not the one-time re-sum of every trader, though: a board pass reads thousands of them,
    // and with all of those in the first-builds queue nothing else was summed (2026-10-02).
    // That one goes venue by venue in its own time (migrateCloses).
    const k = `${venue}|${address}`;
    const job = this.migrateFlying.has(k) ? undefined : this.rebuilding.get(k);
    if (job) {
      this.rebuilding.delete(k);
      this.building.set(k, job);
    }
    if (!this.readOnly && refresh) this.refreshDirtyOf(venue, address);
    return true;
  }

  /**
   * The partial first day of a window ([fromT, next UTC midnight)), scanned a
   * chunk at a time with `pause()` between chunks. A market maker's day is
   * 100k+ fills: scanned in one go it held the loop up to 3 s per call
   * (profiled 2026-09-30).
   */
  private async partialDayAsync(venue: Venue, address: string, fromT: number, pause: () => Promise<void>): Promise<DayAgg | undefined> {
    // Kept while THAT day's rows stand (dayVersion), not the trader's: an active trader's version moves
    // with every fill of today, and the old day was read again for every board candidate on every build -
    // 20% of the indexer's thread after the day sums were fixed (profiled 2026-10-31). The boards ask from
    // a start that holds for a quarter of an hour (engine.ts statsFrom), so this is read once per quarter.
    const d0 = Math.floor(fromT / DAY);
    const dk = `${venue}|${address}|${d0}`;
    const ver = this.dayVersion.get(dk) ?? 0;
    const wk = `${venue}|${address}`;
    const gone = this.rowsGone.get(wk) ?? 0;
    const key = `${wk}|${fromT}|${ver}|${gone}`;
    if (this.partialMemo.has(key)) return this.partialMemo.get(key);
    // One read per key at a time: the boards ask for a pick's first day ahead of time (prefetchPartials) and again
    // when they sum it, and two windows can share a start.
    const flying = this.partialFlying.get(key);
    if (flying) return flying;
    const p = this.partialDayRead(venue, address, fromT, pause, { d0, dk, ver, wk, gone, key });
    this.partialFlying.set(key, p);
    try {
      return await p;
    } finally {
      this.partialFlying.delete(key);
    }
  }
  private partialFlying = new Map<string, Promise<DayAgg | undefined>>();

  private async partialDayRead(
    venue: Venue, address: string, fromT: number, pause: () => Promise<void>,
    k: { d0: number; dk: string; ver: number; wk: string; gone: number; key: string },
  ): Promise<DayAgg | undefined> {
    const { d0, dk, ver, wk, gone, key } = k;
    const end = (d0 + 1) * DAY;
    const job = this.newJob(venue, address, fromT, end);
    // The start moves on every quarter (and the 1d window's first day is yesterday's last
    // hours, 13 h of fills at noon): every quarter summed every candidate's first day again
    // from SQLite, 15% of the indexer's thread at 11:10 UTC on 2026-11-02 and why a build
    // took 46 min at midday against 5.5 min just before midnight. A finished day's rows,
    // once read, serve every later start in it while that day stands (same rows, same order).
    const held = this.held.get(dk);
    if (held && held.ver === ver && held.from <= fromT) {
      this.held.delete(dk);
      this.held.set(dk, held);
      this.heldHits++;
      if (held.pre !== undefined) {
        held.pre = undefined;
        this.preRows -= held.n;
        this.preUsed++;
      }
      await this.eatHeld(job, held, pause);
    } else {
      this.heldScans++;
      if (held) this.letGo(dk);
      const gen = this.heldGen;
      // On a reader thread when there are some (dayScanPool.ts): the same loop over the same SQL, off this thread.
      let pooled: DayScanResult | null = null;
      if (this.dayScans?.on) pooled = await this.dayScans.scan({ venue, address, fromT, end, keep: end <= Date.now() }).catch(() => null);
      if (pooled) {
        if (pooled.held && (this.dayVersion.get(dk) ?? 0) === ver && this.heldGen === gen && (this.rowsGone.get(wk) ?? 0) === gone) {
          pooled.held.ver = ver;
          this.putHeld(dk, pooled.held);
        }
        if (this.partialMemo.size >= 50_000) this.partialMemo.clear();
        this.partialMemo.set(key, pooled.agg);
        return pooled.agg;
      }
      if (end <= Date.now()) job.keep = [];
      while (!this.step(job)) {
        if (job.keep && job.keep.length > HELD_DAY_MAX) job.keep = undefined;
        await pause();
      }
      // A row of the day written while it was read: what was read is not that day any more.
      // So is one with rows taken away meanwhile (dropHeld, or this wallet's rows: dropHeldOf).
      if (job.keep && job.keep.length <= HELD_DAY_MAX && (this.dayVersion.get(dk) ?? 0) === ver && this.heldGen === gen && (this.rowsGone.get(wk) ?? 0) === gone) this.hold(dk, ver, fromT, job.keep);
      job.keep = undefined;
    }
    const out = this.finish(job).get(d0);
    if (this.partialMemo.size >= 50_000) this.partialMemo.clear();
    this.partialMemo.set(key, out);
    return out;
  }

  /**
   * What partialDayAsync's own loop gives for [fromT, end), in one go: a reader thread's read (dayScanPool.ts). `keep`:
   * the rows packed for the held cache too, when there are not over HELD_DAY_MAX of them.
   */
  scanDayForThread(venue: Venue, address: string, fromT: number, end: number, keep: boolean): { agg: DayAgg | undefined; held: HeldRows | null } {
    const job = this.newJob(venue, address, fromT, end);
    if (keep) job.keep = [];
    while (!this.scanStep(job, SCAN_CHUNK)) {
      if (job.keep && job.keep.length > HELD_DAY_MAX) job.keep = undefined;
    }
    const held = job.keep && job.keep.length <= HELD_DAY_MAX ? packHeld(0, fromT, job.keep) : null;
    job.keep = undefined;
    return { agg: this.finish(job).get(Math.floor(fromT / DAY)), held };
  }

  /**
   * The first days of these wallets' windows from `fromT`, read side by side on the reader threads ahead of the board's
   * sums (engine.ts buildBoard), which then find them done. Nothing without reader threads: the sums read inline then.
   */
  async prefetchPartials(venue: Venue, addresses: Iterable<string>, fromT: number, pause: () => Promise<void>): Promise<void> {
    if (!this.dayScans?.on) return;
    const reads: Array<Promise<unknown>> = [];
    for (const address of addresses) {
      if (!this.withAgg(venue, address, false)) continue;
      if (this.firstDay(venue, address, fromT).whole) continue;
      reads.push(this.partialDayAsync(venue, address, fromT, pause).catch(() => undefined));
    }
    await Promise.all(reads);
  }

  /** Reader threads for the first days (dayScanPool.ts); the writer's process only, never a reader or a test's memory file. */
  startDayScans(threads = dayScanThreads()): boolean {
    if (this.readOnly || this.path === ':memory:' || this.dayScans || threads <= 0) return false;
    this.dayScans = new DayScanPool(this.path, threads);
    return true;
  }
  private dayScans: DayScanPool | null = null;
  get dayScanStatus(): { threads: number; on: boolean; flying: number; done: number; failed: number; spentMs: number } | null {
    const p = this.dayScans;
    return p ? { threads: p.threads, on: p.on, flying: p.flying, done: p.done, failed: p.failed, spentMs: p.spentMs } : null;
  }

  private held = new Map<string, HeldRows>();
  private heldRows = 0;
  private heldGen = 0;
  /** Since this start: first days found held, read from the fills, and pushed out for room. */
  private heldHits = 0;
  private heldScans = 0;
  private heldEvicted = 0;

  private hold(dk: string, ver: number, from: number, rows: ScanRow[]): void {
    const h = packHeld(ver, from, rows);
    if (h) this.putHeld(dk, h);
  }

  private putHeld(dk: string, h: HeldRows): void {
    const n = h.n;
    this.letGo(dk);
    this.held.set(dk, h);
    this.heldRows += n;
    if (h.pre !== undefined) this.preRows += n;
    if (this.heldRows - this.preRows <= HELD_ROWS_MAX) return;
    const now = Date.now();
    for (const [old, x] of this.held) {
      if (this.heldRows - this.preRows <= HELD_ROWS_MAX) break;
      if (x.pre !== undefined) {
        // Read ahead and not used yet: kept, until PRE_KEEP_MS says nobody will.
        if (now - x.pre < PRE_KEEP_MS) continue;
        x.pre = undefined;
        this.preRows -= x.n;
      }
      this.letGo(old);
      this.heldEvicted++;
    }
  }

  private letGo(dk: string): void {
    const h = this.held.get(dk);
    if (!h) return;
    this.held.delete(dk);
    this.heldRows -= h.n;
    if (h.pre !== undefined) this.preRows -= h.n;
  }

  private dropHeld(): void {
    this.held.clear();
    this.heldRows = 0;
    this.preRows = 0;
    this.heldGen++;
  }
  /** Held rows read ahead and not used yet (`pre`), and since this start: read-ahead reads, and days a build found so. */
  private preRows = 0;
  private preReads = 0;
  private preUsed = 0;

  /**
   * Read ahead (2026-11-29): the whole UTC day starting `dayStart` for these wallets, on the reader threads as a low read
   * (dayScanPool.ts), held as partialDayRead would hold it, so a later start inside that day is summed from memory.
   *
   * Why: at 00:00 UTC the 7d / 30d / 90d windows' first days move to a day nobody has read from a start inside it, and
   * those days are cold on disk. The first build after midnight read them for every pick (3 reader threads in disk wait,
   * ~250 reads/s each) and took 40 min on 2026-11-28, 55 min on 11-27, 45+ on 11-29: the boards stood that long,
   * against an hour to "degraded". engine.ts prereadTomorrow asks for them in the hours before; the figures are those
   * the same read gives at 00:00 (same rows, same loop), and a day written to meanwhile (dayVersion) is not kept.
   * Only a finished day, only on reader threads (never on the indexer's thread), `inFlight` reads at a time, at most
   * PREREAD_ROWS_MAX rows waiting. Returns the reads made.
   */
  async prereadDays(venue: Venue, addresses: Iterable<string>, dayStart: number, inFlight = 1): Promise<number> {
    const pool = this.dayScans;
    const end = dayStart + DAY;
    if (!pool?.on || dayStart % DAY !== 0 || end > Date.now()) return 0;
    const d0 = dayStart / DAY;
    const heldFor = (dk: string): boolean => {
      const h = this.held.get(dk);
      return !!h && h.ver === (this.dayVersion.get(dk) ?? 0) && h.from <= dayStart;
    };
    const todo: string[] = [];
    for (const address of new Set(addresses)) {
      if (!this.withAgg(venue, address, false) || this.frozenDay(venue, address, d0)) continue;
      if (!heldFor(`${venue}|${address}|${d0}`)) todo.push(address);
    }
    let made = 0;
    let i = 0;
    const lane = async (): Promise<void> => {
      while (i < todo.length && pool.on && this.preRows < PREREAD_ROWS_MAX) {
        const address = todo[i++]!;
        const wk = `${venue}|${address}`;
        const dk = `${wk}|${d0}`;
        if (heldFor(dk)) continue;
        const ver = this.dayVersion.get(dk) ?? 0;
        const gen = this.heldGen;
        const gone = this.rowsGone.get(wk) ?? 0;
        const r = await pool.scan({ venue, address, fromT: dayStart, end, keep: true }, true).catch(() => null);
        made++;
        this.preReads++;
        if (!r?.held || this.preRows + r.held.n > PREREAD_ROWS_MAX) continue;
        if ((this.dayVersion.get(dk) ?? 0) !== ver || this.heldGen !== gen || (this.rowsGone.get(wk) ?? 0) !== gone || heldFor(dk)) continue;
        this.putHeld(dk, { ...r.held, ver, from: dayStart, pre: Date.now() });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, inFlight) }, lane));
    return made;
  }

  /**
   * One wallet's raw rows are being deleted (a forgotten wallet, a frozen stretch): its held days and
   * partial sums are void, nobody else's. Until 2026-11-07 every delete slice dropped ALL held rows
   * (dropHeld): the once-a-day forget at the first build after 00:00 UTC queued ~426k rows of
   * forgotten wallets, deleted a slice a second for over an hour, and each slice threw away the
   * 18M held rows of everyone else - the first build after midnight read every first day from the
   * fills again, again and again (105 min against 2-3). `rowsGone` keys the wallet's partial sums
   * (partialMemo) and stops a read in flight from being held.
   */
  private dropHeldOf(venue: Venue, address: string): void {
    const k = `${venue}|${address}`;
    this.rowsGone.set(k, (this.rowsGone.get(k) ?? 0) + 1);
    if (this.rowsGone.size > 100_000) {
      // Bounded like dayVersion: a forgotten key would read 0 again, so everything goes once.
      this.rowsGone.clear();
      this.partialMemo.clear();
      this.dropHeld();
      return;
    }
    const prefix = `${k}|`;
    for (const dk of [...this.held.keys()]) if (dk.startsWith(prefix)) this.letGo(dk);
  }
  /** `venue|address` -> bumped whenever raw rows of that wallet are deleted (dropHeldOf). */
  private rowsGone = new Map<string, number>();

  /** A job fed from held rows from its start on, SCAN_CHUNK at a time, as scanStep would feed it. */
  private async eatHeld(job: ScanJob, h: HeldRows, pause: () => Promise<void>): Promise<void> {
    let lo = 0;
    let hi = h.n;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (h.t[m]! < job.from) lo = m + 1;
      else hi = m;
    }
    for (let i = lo; i < h.n; ) {
      const rows: ScanRow[] = [];
      for (const stop = Math.min(h.n, i + SCAN_CHUNK); i < stop; i++) {
        const pnl = h.pnl[i]!;
        const fee = h.fee[i]!;
        rows.push({ t: h.t[i]!, symbol: h.syms[h.sym[i]!]!, side: h.side[i]!, v: h.v[i]!, closed_pnl: Number.isNaN(pnl) ? null : pnl, fee: Number.isNaN(fee) ? null : fee, src: h.src[i]! });
      }
      this.eat(job, rows);
      if (i < h.n) await pause();
    }
    job.cursor = job.to;
  }
  private partialMemo = new Map<string, DayAgg | undefined>();
  /** `venue|address|day` -> bumped whenever a row of that day changes (markDay): the partial sums' key. */
  private dayVersion = new Map<string, number>();

  /** windowStats without long stalls (the writer's board builds). Same figures. */
  async windowStatsAsync(venue: Venue, address: string, fromT: number, pause: () => Promise<void>): Promise<WindowStats> {
    // Dirty days are left to flushAggregates (a few minutes behind at most); summing them here stalled the build.
    if (!this.withAgg(venue, address, false)) return this.windowStats(venue, address, fromT);
    const { d0, whole } = this.firstDay(venue, address, fromT);
    if (whole) return this.sumWindow(venue, address, d0 - 1, undefined);
    const part = await this.partialDayAsync(venue, address, fromT, pause);
    return this.sumWindow(venue, address, d0, part);
  }

  /** orderCount since `fromT` without long stalls. Same figure. */
  async orderCountAsync(venue: Venue, address: string, fromT: number, pause: () => Promise<void>): Promise<number> {
    if (!this.withAgg(venue, address, false)) return this.orderCount(venue, address, fromT);
    const { d0, whole } = this.firstDay(venue, address, fromT);
    if (whole) return this.tradesAfter(venue, address, d0 - 1);
    const part = (await this.partialDayAsync(venue, address, fromT, pause))?.trades ?? 0;
    return part + this.tradesAfter(venue, address, d0);
  }

  /** At least `n` distinct trades since `fromT`? Stops reading at `n` (the boards' trade test). */
  hasTrades(venue: Venue, address: string, fromT: number, n: number): number {
    return this.cappedTrades(venue, address, fromT, n);
  }

  /**
   * Distinct trades since `fromT`, counted to at most `cap`: cheap on any
   * history (it stops reading at the cap), and enough for "more than one trade".
   * Pruned days count from their day rows.
   */
  private cappedTrades(venue: Venue, address: string, fromT: number, cap: number): number {
    let n = 0;
    const count = this.q(
      `SELECT COUNT(*) AS n FROM (SELECT DISTINCT t, symbol, side FROM fills WHERE venue = ? AND address = ? AND t >= ? AND t < ? LIMIT ?)`,
    );
    for (const [a, b] of this.rawSpans(venue, address, fromT, END)) {
      n += (count.get(venue, address, a, b, cap - n) as { n: number }).n;
      if (n >= cap) return cap;
    }
    const d0 = Math.floor(fromT / DAY);
    if (this.frozenUpTo(venue, address) > d0) {
      n += (this.q('SELECT COALESCE(SUM(trades), 0) AS n FROM fill_day WHERE venue = ? AND address = ? AND day >= ? AND frozen = 1')
        .get(venue, address, d0) as { n: number }).n;
    }
    return Math.min(n, cap);
  }

  windowStats(venue: Venue, address: string, fromT: number): WindowStats {
    if (this.withAgg(venue, address)) {
      const { d0, whole } = this.firstDay(venue, address, fromT);
      if (whole) return this.sumWindow(venue, address, d0 - 1, undefined);
      return this.sumWindow(venue, address, d0, this.dayRows(venue, address, fromT, (d0 + 1) * DAY).get(d0));
    }
    // The writer is building this trader's aggregates in the background: a capped
    // count now (the boards' trade test), the full figures once they are built.
    if (!this.readOnly) return { trades: this.cappedTrades(venue, address, fromT, PARTIAL_CAP), volume: 0, assets: [], wins: 0, closes: 0 };
    return this.windowStatsScan(venue, address, fromT);
  }

  /** A window's figures: its partial first day plus the whole days after it. */
  private sumWindow(venue: Venue, address: string, d0: number, part: DayAgg | undefined): WindowStats {
    {
      let trades = part?.trades ?? 0;
      let volume = part?.volume ?? 0;
      let closes = part?.closes ?? 0;
      let wins = part?.wins ?? 0;
      const syms = new Map(part?.syms ?? []);
      for (const r of this.q('SELECT trades, volume, closes, wins, syms FROM fill_day WHERE venue = ? AND address = ? AND day > ?')
        .all(venue, address, d0) as Array<{ trades: number; volume: number; closes: number; wins: number; syms: string }>) {
        trades += r.trades;
        volume += r.volume;
        closes += r.closes;
        wins += r.wins;
        try {
          for (const [s, v] of JSON.parse(r.syms) as Array<[string, number]>) syms.set(s, (syms.get(s) ?? 0) + v);
        } catch { /* skip */ }
      }
      const assets = [...syms].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => s);
      return { trades, volume, assets, wins, closes };
    }
  }

  /** The aggregates are ready for this trader (tests and callers that must know). */
  aggregatesReady(venue: Venue, address: string): boolean {
    return this.aggIsReady(venue, address);
  }

  /**
   * The same figures from the fills themselves (a reader with no aggregates
   * yet). Days whose raw rows are pruned come from their day rows.
   */
  private windowStatsScan(venue: Venue, address: string, fromT: number): WindowStats {
    if (this.frozenUpTo(venue, address) > Math.floor(fromT / DAY)) return this.windowStatsMixed(venue, address, fromT);
    const base = this.q(
      `SELECT COUNT(DISTINCT ${ORDER_KEY}) AS n, COALESCE(SUM(px * sz), 0) AS vol FROM fills WHERE venue = ? AND address = ? AND t >= ?`,
    ).get(venue, address, fromT) as { n: number; vol: number };
    const assets = (this.q(
      `SELECT symbol, SUM(px * sz) AS v FROM fills WHERE venue = ? AND address = ? AND t >= ?
       GROUP BY symbol ORDER BY v DESC LIMIT 3`,
    ).all(venue, address, fromT) as Array<{ symbol: string }>).map((r) => r.symbol);
    const closes =
      venue !== 'sodex'
        ? // Runs of reducing fills (valuedesk/winRate.ts), per UTC day like the aggregates.
          this.closesByDay(venue, address, fromT, Number.MAX_SAFE_INTEGER).reduce((a, r) => ({ n: a.n + r.n, w: (a.w ?? 0) + r.w }), { n: 0, w: 0 as number | null })
        : (this.q(
            `SELECT COUNT(*) AS n, SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS w FROM closes WHERE venue = ? AND address = ? AND t >= ?`,
          ).get(venue, address, fromT) as { n: number; w: number | null });
    return { trades: base.n, volume: base.vol, assets, wins: closes.w ?? 0, closes: closes.n };
  }

  /** windowStatsScan for a trader with frozen days in the window: raw rows where they exist, day rows where they do not. */
  private windowStatsMixed(venue: Venue, address: string, fromT: number): WindowStats {
    let trades = 0;
    let volume = 0;
    let closes = 0;
    let wins = 0;
    const syms = new Map<string, number>();
    for (const r of this.q('SELECT trades, volume, closes, wins, syms FROM fill_day WHERE venue = ? AND address = ? AND day >= ? AND frozen = 1')
      .all(venue, address, Math.floor(fromT / DAY)) as Array<{ trades: number; volume: number; closes: number; wins: number; syms: string }>) {
      trades += r.trades;
      volume += r.volume;
      closes += r.closes;
      wins += r.wins;
      try {
        for (const [s, v] of JSON.parse(r.syms) as Array<[string, number]>) syms.set(s, (syms.get(s) ?? 0) + v);
      } catch { /* skip */ }
    }
    for (const [a, b] of this.rawSpans(venue, address, fromT, END)) {
      for (const [d, x] of this.dayRows(venue, address, a, b)) {
        // A frozen day's figures are its day row, whatever raw row is left of it.
        if (this.frozenDay(venue, address, d)) continue;
        trades += x.trades;
        volume += x.volume;
        closes += x.closes;
        wins += x.wins;
        for (const [s, v] of x.syms) syms.set(s, (syms.get(s) ?? 0) + v);
      }
    }
    const assets = [...syms].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([s]) => s);
    return { trades, volume, assets, wins, closes };
  }

  /** Replace a coverage row as given (used when a venue cap moves the start forward). */
  setCoverage(venue: Venue, address: string, kind: HistoryKind, c: Coverage): void {
    if (venue === 'hyperliquid' && kind === 'fills') this.setCoverage('tradexyz', address, kind, c);
    if (this.dropping.size) this.keepWallet(venue, address, 0);
    this.q(
      `INSERT INTO coverage (venue, address, kind, from_t, to_t, exhausted, capped, rest_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (venue, address, kind) DO UPDATE SET from_t = excluded.from_t, to_t = excluded.to_t,
         exhausted = excluded.exhausted, capped = excluded.capped, rest_at = excluded.rest_at`,
    ).run(venue, address, kind, c.fromT, c.toT, c.exhausted ? 1 : 0, c.capped ? 1 : 0, c.restAt);
    this.bump(venue, address);
  }

  private oldestRaw(venue: Venue, address: string): number | null {
    return num((this.q('SELECT MIN(t) AS t FROM fills WHERE venue = ? AND address = ?').get(venue, address) as { t: number | null } | undefined)?.t);
  }

  /**
   * Fill rows held for an address - its raw rows plus those pruned behind
   * frozen days - and the oldest one's time. Raw rows are counted up to `cap`
   * (the callers compare with 9,900 and 40,000; counting every row of a
   * market maker took seconds).
   */
  fillExtent(venue: Venue, address: string, cap = 50_000): { count: number; minT: number | null } {
    let count = 0;
    const some = this.q('SELECT COUNT(*) AS n FROM (SELECT 1 FROM fills WHERE venue = ? AND address = ? AND t >= ? AND t < ? LIMIT ?)');
    for (const [a, b] of this.rawSpans(venue, address, 0, END)) {
      if (count >= cap) break;
      count += (some.get(venue, address, a, b, cap - count) as { n: number }).n;
    }
    const first = this.oldestRaw(venue, address);
    if (this.frozenUpTo(venue, address) === 0) return { count, minT: first };
    const f = this.q('SELECT COALESCE(SUM(fills), 0) AS n, MIN(first_t) AS m FROM fill_day WHERE venue = ? AND address = ? AND frozen = 1')
      .get(venue, address) as { n: number; m: number | null };
    const m = num(f.m);
    return { count: Math.min(cap, count + f.n), minT: first === null ? m : m === null ? first : Math.min(first, m) };
  }

  /** fillExtent's minT alone: the oldest held fill of the address (raw or behind a frozen day), without counting rows. */
  fillMinT(venue: Venue, address: string): number | null {
    const first = this.oldestRaw(venue, address);
    if (this.frozenUpTo(venue, address) === 0) return first;
    const m = num((this.q('SELECT MIN(first_t) AS m FROM fill_day WHERE venue = ? AND address = ? AND frozen = 1').get(venue, address) as { m: number | null }).m);
    return first === null ? m : m === null ? first : Math.min(first, m);
  }

  /**
   * fillExtent's count, read in pages of keys from fills_t with `pause()` between them: the rows held for the address, raw
   * plus those behind frozen days, counted up to `cap`. fillExtent counted up to 50,000 keys in one go at the end of every
   * Hyperliquid fill sync, out of the OS's cache 6.5-19 s of the indexer's thread (production stall profiles 2026-11-23
   * 01:00 and 01:11, hlSyncFills -> fillExtent).
   */
  async fillCountAsync(venue: Venue, address: string, cap: number, pause: () => Promise<void>): Promise<number> {
    let count = 0;
    const keys = this.q('SELECT t, id FROM fills INDEXED BY fills_t WHERE venue = ? AND address = ? AND (t, id) > (?, ?) AND t < ? ORDER BY t, id LIMIT ?');
    for (const [a, b] of this.rawSpans(venue, address, 0, END)) {
      let atT = a;
      let atId = '';
      while (count < cap) {
        const want = Math.min(FILL_COUNT_PAGE, cap - count);
        const rows = keys.all(venue, address, atT, atId, b, want) as Array<{ t: number; id: string }>;
        count += rows.length;
        if (rows.length < want) break;
        const last = rows[rows.length - 1]!;
        atT = last.t;
        atId = last.id;
        await pause();
      }
      if (count >= cap) return cap;
    }
    if (this.frozenUpTo(venue, address) === 0) return count;
    const f = this.q('SELECT COALESCE(SUM(fills), 0) AS n FROM fill_day WHERE venue = ? AND address = ? AND frozen = 1').get(venue, address) as { n: number };
    return Math.min(cap, count + f.n);
  }

  /** The days in [fromT, toT] that can hold rows (from the trader's oldest raw row on) are summed again. */
  private markRange(venue: Venue, address: string, fromT: number, toT: number, first: number | null): void {
    if (first === null) return;
    const hi = Math.floor(Math.min(toT, Date.now()) / DAY);
    for (let d = Math.floor(Math.max(fromT, first) / DAY); d <= hi; d++) this.markDay(venue, address, d * DAY);
  }

  /** venue|address -> the ranges a REST read has answered for and whose stream rows went (dropStreamRows), newest last. */
  private restSpans = new Map<string, Array<[number, number]>>();
  /** Stream rows refused since this start: they reached the writer after a read that already counted them. */
  streamUnderRest = 0;

  /**
   * A stream row still on its way to the file when REST answered for its time would land after the drop that was meant for it,
   * and count beside the REST row for good: the next read starts past it. So it goes as the drop would have taken it.
   */
  private restAnswered(venue: Venue, address: string, t: number): boolean {
    if (!this.restSpans.size) return false;
    const s = this.restSpans.get(`${venue}|${address}`);
    return !!s && s.some(([a, b]) => t >= a && t <= b);
  }

  private noteRestSpan(venue: Venue, address: string, fromT: number, toT: number): void {
    const k = `${venue}|${address}`;
    const s = this.restSpans.get(k) ?? [];
    const last = s[s.length - 1];
    if (last && fromT <= last[1] && toT >= last[0]) {
      last[0] = Math.min(last[0], fromT);
      last[1] = Math.max(last[1], toT);
    } else {
      s.push([fromT, toT]);
      if (s.length > 8) s.shift();
    }
    if (this.restSpans.size >= 50_000 && !this.restSpans.has(k)) this.restSpans.clear();
    this.restSpans.set(k, s);
  }

  /**
   * Remove public-stream rows in [fromT, toT] once REST fills cover that range.
   * Hyperliquid's REST fills are aggregated per order and time, so their ids
   * differ from the stream's per-print ids: both copies would count.
   */
  dropStreamRows(venue: Venue, address: string, fromT: number, toT: number): void {
    for (const v of venue === 'hyperliquid' ? [venue, 'tradexyz' as Venue] : [venue]) {
      this.noteRestSpan(v, address, fromT, toT);
      // Days before the trader's oldest row hold nothing to sum again (a range from 0 used to mark 20,000 of them).
      const first = this.oldestRaw(v, address);
      const n = Number(this.q('DELETE FROM fills WHERE venue = ? AND address = ? AND src = 0 AND t >= ? AND t <= ?').run(v, address, fromT, toT).changes);
      // Only days that lost rows are summed again (nearly always none: the REST read already replaced them).
      if (n > 0) this.markRange(v, address, fromT, toT, first);
    }
    this.bump(venue, address);
  }

  /**
   * dropStreamRows a slice at a time, `pause()` between slices. A market
   * maker's month of stream rows is 100k+ rows: one DELETE held the loop.
   */
  async dropStreamRowsAsync(venue: Venue, address: string, fromT: number, toT: number, pause: () => Promise<void>): Promise<void> {
    // One pass over the range by (t, id), DROP_SCAN rows a read, and a write only for a slice that holds stream rows.
    // It was a DELETE ... IN (the first 2,000 stream rows of the range) run again until fewer came back: each run walked the
    // range from its start through every REST row (src is not in fills_t), and each was a write transaction of its own -
    // 39 s of a 60 s production profile on the indexer's thread (2026-11-09), holding the lock the writer thread waited on.
    // Nearly always nothing is dropped (the REST read already replaced the copies): then nothing is written at all.
    // Slices sized by time (nextDropPage), not a fixed 2,000 rows: a read of rows out of the OS's cache is milliseconds a row.
    const scan = this.q('SELECT id, t, src FROM fills WHERE venue = ? AND address = ? AND (t, id) > (?, ?) AND t <= ? ORDER BY t, id LIMIT ?');
    const del = this.q('DELETE FROM fills WHERE venue = ? AND address = ? AND id = ? AND src = 0');
    let page = DROP_SCAN_FIRST;
    for (const v of venue === 'hyperliquid' ? [venue, 'tradexyz' as Venue] : [venue]) {
      this.noteRestSpan(v, address, fromT, toT);
      const first = this.oldestRaw(v, address);
      let gone = 0;
      if (this.warmer?.on && this.writer?.on) {
        gone = await this.dropStreamOffThread(v, address, fromT, toT, first);
        if (gone >= 0) continue;
        gone = 0; // not answered: read here, as without the threads
      }
      let atT = fromT;
      let atId = '';
      for (;;) {
        const t0 = performance.now();
        const rows = scan.all(v, address, atT, atId, toT, page) as Array<{ id: string; t: number; src: number }>;
        if (!rows.length) break;
        const ids = rows.filter((r) => r.src === 0).map((r) => r.id);
        if (ids.length) this.tx(() => { for (const id of ids) gone += Number(del.run(v, address, id).changes); });
        const last = rows[rows.length - 1]!;
        atT = last.t;
        atId = last.id;
        if (rows.length < page) break;
        page = nextDropPage(page, performance.now() - t0);
        await pause();
      }
      // The partial-day sums are keyed on their day's version, which markRange moves. Until
      // 2026-11-02 every drop - every Hyperliquid fill page synced - cleared all of them, rows gone
      // or not, and the boards summed every trader's first day again from the fills: partialDayAsync
      // was 44% of the indexer's thread in that night's production profile.
      if (gone > 0) {
        // Only this wallet's days in the range moved; every other memo entry still stands (2026-11-08: the clear of all
        // of them on each drop - most Hyperliquid pages of a tracked wallet - had every board candidate's first day
        // summed again from the fills).
        this.markRange(v, address, fromT, toT, first);
        // Held rows are not cleared: markRange has moved the version of every day that lost rows.
      }
    }
    this.bump(venue, address);
  }

  /**
   * A wallet's stream copies found by a read-ahead thread and deleted by the writer thread (2026-11-25: here they were 47% of
   * the indexer's thread, a small transaction a slice with the lock waited for each time, and one wallet's read took over
   * 15 min). Returns how many went; -1: the threads did not answer.
   */
  private async dropStreamOffThread(venue: Venue, address: string, fromT: number, toT: number, first: ReturnType<IndexStore['oldestRaw']>): Promise<number> {
    const dropped = { n: 0 };
    let at: [number, string] | null = [fromT, ''];
    try {
      while (at) {
        const a: ScanAnswer | null = (await this.warmer?.scan([venue, address, at[0], at[1], toT, DROP_IDS])) ?? null;
        // Not answered, also midway: read here, so no copy stays to count beside its REST row.
        if (!a || (a.ids.length && !this.writer?.on)) return -1;
        if (a.ids.length) await this.writer!.send({ kind: 'drop', venue, address, rows: a.ids, prio: true }, a.ids.length, { dropped });
        at = a.next;
      }
    } finally {
      // Also when a stop came in between: what was deleted has its days summed again.
      if (dropped.n) this.markRange(venue, address, fromT, toT, first);
    }
    return dropped.n;
  }

  /**
   * Realised PnL net of fees, traded volume and fill count since `fromT`: the
   * raw rows, plus the day rows of the days whose raw rows are pruned.
   */
  realized(venue: Venue, address: string, fromT: number): { pnl: number; volume: number; fills: number } {
    let pnl = 0;
    let volume = 0;
    let fills = 0;
    const raw = this.q(
      `SELECT COALESCE(SUM(closed_pnl), 0) - COALESCE(SUM(fee), 0) AS pnl, COALESCE(SUM(px * sz), 0) AS vol, COUNT(*) AS n
       FROM fills WHERE venue = ? AND address = ? AND t >= ? AND t < ?`,
    );
    for (const [a, b] of this.rawSpans(venue, address, fromT, END)) {
      const r = raw.get(venue, address, a, b) as { pnl: number; vol: number; n: number };
      pnl += r.pnl;
      volume += r.vol;
      fills += r.n;
    }
    const d0 = Math.floor(fromT / DAY);
    if (this.frozenUpTo(venue, address) > d0) {
      const f = this.q(
        `SELECT COALESCE(SUM(net), 0) AS pnl, COALESCE(SUM(volume), 0) AS vol, COALESCE(SUM(fills), 0) AS n
         FROM fill_day WHERE venue = ? AND address = ? AND day >= ? AND frozen = 1`,
      ).get(venue, address, d0) as { pnl: number; vol: number; n: number };
      pnl += f.pnl;
      volume += f.vol;
      fills += f.n;
    }
    return { pnl, volume, fills };
  }

  /** The trader's live day rows carry `fills` and `net` (they were built by this code). */
  private hasNet(venue: Venue, address: string): boolean {
    const k = `${venue}|${address}`;
    let v = this.netReady.get(k);
    if (v === undefined) {
      const r = this.q('SELECT def FROM fill_agg WHERE venue = ? AND address = ?').get(venue, address) as { def: number | null } | undefined;
      v = (r?.def ?? 0) >= AGG_COLS;
      if (this.netReady.size > 50_000) this.netReady.clear();
      this.netReady.set(k, v);
    }
    return v;
  }

  /**
   * realized() without a long stall: whole days from the day rows and one
   * chunked scan of the window's first day. (The raw sum reads every fill
   * since `fromT`: seconds for a market maker's quarter, in one go.) Day rows
   * are a few minutes behind the newest fills, as for windowStatsAsync.
   */
  async realizedAsync(venue: Venue, address: string, fromT: number, pause: () => Promise<void>): Promise<{ pnl: number; volume: number; fills: number }> {
    if (!this.withAgg(venue, address, false)) return this.realized(venue, address, fromT);
    if (!this.hasNet(venue, address)) {
      // Day rows from before they carried `net`: summed again in the background (unless the
      // one-time re-sum will get to this trader anyway); the raw rows answer meanwhile.
      const k = `${venue}|${address}`;
      if (!this.readOnly && !this.migrateWait.has(k) && !this.migrateFlying.has(k)) this.queueAgg(venue, address, true);
      return this.realized(venue, address, fromT);
    }
    const { d0, whole } = this.firstDay(venue, address, fromT);
    const part = whole ? undefined : await this.partialDayAsync(venue, address, fromT, pause);
    const r = this.q(
      'SELECT COALESCE(SUM(net), 0) AS pnl, COALESCE(SUM(volume), 0) AS vol, COALESCE(SUM(fills), 0) AS n FROM fill_day WHERE venue = ? AND address = ? AND day > ?',
    ).get(venue, address, whole ? d0 - 1 : d0) as { pnl: number; vol: number; n: number };
    return { pnl: (part?.net ?? 0) + r.pnl, volume: (part?.volume ?? 0) + r.vol, fills: (part?.fills ?? 0) + r.n };
  }

  /** Newest REST fill time (the incremental cursor). */
  newestFill(venue: Venue, address: string): number | null {
    const r = this.q('SELECT MAX(t) AS t FROM fills WHERE venue = ? AND address = ?').get(venue, address) as { t?: number | null };
    return num(r?.t);
  }

  /**
   * Drop the fills, closes and coverage of a trader no longer tracked. What
   * marks it as indexed goes at once; its raw rows go a slice at a time
   * (pruneStep) - a market maker's are millions, and one DELETE held the loop
   * for as long as it took.
   */
  forget(venue: Venue, address: string): void {
    this.tx(() => {
      this.q('DELETE FROM coverage WHERE venue = ? AND address = ?').run(venue, address);
      this.q('DELETE FROM fill_day WHERE venue = ? AND address = ?').run(venue, address);
      this.q('DELETE FROM fill_agg WHERE venue = ? AND address = ?').run(venue, address);
      this.q('DELETE FROM fill_prune WHERE venue = ? AND address = ?').run(venue, address);
      this.q('DELETE FROM fill_dirty WHERE venue = ? AND address = ?').run(venue, address);
    });
    this.resetWallet(venue, address);
    const job: DropJob = { venue, address, before: END, days: 'all', keepDay: 0 };
    if (!this.dropSlice(job, FORGET_INLINE_ROWS)) this.dropping.set(`${venue}|${address}`, job);
    this.bump(venue, address);
  }

  /** Forget what is cached or queued for a trader (its day rows are gone). */
  private resetWallet(venue: Venue, address: string): void {
    const k = `${venue}|${address}`;
    this.aggReady.set(k, false);
    this.netReady.delete(k);
    this.frozenTo.delete(k);
    this.pruning.delete(k);
    this.building.delete(k);
    this.rebuilding.delete(k);
    this.migrateWait.delete(k);
    this.migrateFlying.delete(k);
    const prefix = `${k}|`;
    for (const d of this.dayJobs.keys()) if (d.startsWith(prefix)) this.dayJobs.delete(d);
    for (const d of this.liveDays.keys()) if (d.startsWith(prefix)) this.liveDays.delete(d);
    for (const d of this.dirtyDays) if (d.startsWith(prefix)) this.dirtyDays.delete(d);
    if (this.job && this.job.venue === venue && this.job.address === address) this.job = null;
  }

  // --- retention: pruning ---------------------------------------------------------------------------

  /**
   * Run retention work for up to `budgetMs`, then return: finish deletions a
   * stop interrupted, drop what forget() queued, go on with the stretch being
   * frozen, and - once per UTC day and every few hours - walk every wallet
   * that holds raw rows, looking for days older than the retention. `now`
   * decides what is old. Each unit is a few ms (a scan chunk, a delete
   * slice), so the caller's loop is never held. `maxUnits` stops after that
   * many units whatever the time (tests step through a prune with it).
   */
  pruneStep(budgetMs: number, now: number = Date.now(), maxUnits = Number.POSITIVE_INFINITY): RetentionStatus {
    if (this.readOnly) return this.retention(now);
    const t0 = Date.now();
    let units = 0;
    const over = (): boolean => Date.now() - t0 >= budgetMs || units >= maxUnits;
    while (!over()) {
      units++;
      // One delete slice a step, however much time is left: a deleted fill dirties a page of its
      // own (Hyperliquid's ids are random), and a burst of them is a burst of disk writes.
      // 1. Days already frozen whose raw rows are not all gone (a stop came in between).
      const left = this.leftover();
      if (left) {
        this.deleteFrozen(left);
        break;
      }
      // 2. Wallets being dropped.
      const drop = this.dropping.values().next().value;
      if (drop) {
        const s0 = Date.now();
        const done = this.dropSlice(drop, this.slice);
        this.tune(Date.now() - s0, !done);
        if (done) this.dropDone(drop);
        break;
      }
      // 3. The stretch being frozen.
      if (this.job) {
        const deleting = this.job.phase === 'delete';
        this.stepJob(this.job, over);
        if (deleting) break;
        continue;
      }
      // 4. The sweep.
      if (!this.sweep) {
        if (Math.floor(now / DAY) === this.sweepDay && now - this.sweepAt < SWEEP_EVERY_MS) break;
        // Raw fills older than the retention go only with the owner's word (retention.ts); a wallet
        // dropped on request (2.) and a stretch already being frozen (3.) still finish.
        if (!mayPrune('fills')) break;
        this.sweep = { keepDay: Math.floor(now / DAY) - this.retainDays, vi: 0, address: '', again: false, floorDay: 0, wallets: 0, startedAt: Date.now() };
      }
      if (!this.sweepNext(now)) {
        this.sweepMs = Date.now() - this.sweep.startedAt;
        this.sweep = null;
        this.sweepAt = now;
        this.sweepDay = Math.floor(now / DAY);
        this.saveTotals();
      }
    }
    if (!this.job && !this.dropping.size && !this.pruning.size && !over()) this.reclaimStep();
    return this.retention(now);
  }

  /**
   * A whole sweep at once, start to finish. BLOCKING: for tools and tests,
   * never for the running indexer (it calls pruneStep on a timer).
   */
  pruneNow(now: number = Date.now()): RetentionStatus {
    // From the first wallet, whatever a sweep in progress had reached.
    this.sweep = null;
    this.sweepDay = -1;
    do this.pruneStep(1_000, now);
    while (this.sweep || this.job || this.dropping.size || this.pruning.size);
    this.saveTotals();
    return this.retention(now);
  }

  /** Where the retention stands. */
  retention(now: number = Date.now()): RetentionStatus {
    const j = this.job;
    return {
      retainDays: this.retainDays,
      keepFromDay: Math.floor(now / DAY) - this.retainDays,
      autoVacuum: this.autoVacuum === 2,
      sweeping: this.sweep !== null,
      lastSweepAt: this.sweepAt,
      lastSweepMs: this.sweepMs,
      pending: { freezing: j ? `${j.venue} ${j.address} days ${j.lo}-${j.hi} ${j.phase}` : null, dropping: this.dropping.size },
      totals: { ...this.totals },
      lastBad: this.lastBad,
    };
  }

  private saveTotals(): void {
    const s = JSON.stringify(this.totals);
    if (s === this.totalsSaved) return;
    this.totalsSaved = s;
    this.setMeta('retention_totals', s);
  }

  /** Keep a delete slice at a few ms: halve it after a slow one, grow it back after a quick one. */
  private tune(ms: number, full: boolean): void {
    if (!full) return;
    if (ms > 24) this.slice = Math.max(100, Math.floor(this.slice / 2));
    else if (ms < 6) this.slice = Math.min(500, this.slice * 2);
  }

  /** A frozen stretch whose raw rows are still there and that no job is deleting. */
  private leftover(): { venue: Venue; address: string; lo: number; hi: number } | null {
    if (!this.pruning.size) return null;
    const j = this.job;
    for (const p of this.pruning.values()) {
      if (j && j.phase === 'delete' && j.venue === p.venue && j.address === p.address) continue;
      return p;
    }
    return null;
  }

  /**
   * Delete one slice of the raw rows behind the frozen days in [lo, hi). True
   * when none is left (the marker goes then). Only rows of days that ARE
   * frozen go: a row that arrived since for a day of the stretch that had
   * none stays, and the next sweep freezes its day like any other.
   */
  private deleteFrozen(p: { venue: Venue; address: string; lo: number; hi: number }): boolean {
    const a = p.lo * DAY;
    const b = p.hi * DAY;
    const limit = this.slice;
    const t0 = Date.now();
    const frozen = `EXISTS (SELECT 1 FROM fill_day d WHERE d.venue = r.venue AND d.address = r.address AND d.day = CAST(r.t / ${DAY} AS INTEGER) AND d.frozen = 1)`;
    const n = Number(this.q(
      `DELETE FROM fills WHERE (venue, address, id) IN (
         SELECT r.venue, r.address, r.id FROM fills r WHERE r.venue = ? AND r.address = ? AND r.t >= ? AND r.t < ? AND ${frozen} LIMIT ?)`,
    ).run(p.venue, p.address, a, b, limit).changes);
    this.totals.fills += n;
    let c = 0;
    if (n < limit) {
      c = Number(this.q(
        `DELETE FROM closes WHERE (venue, address, id) IN (
           SELECT r.venue, r.address, r.id FROM closes r WHERE r.venue = ? AND r.address = ? AND r.t >= ? AND r.t < ? AND ${frozen} LIMIT ?)`,
      ).run(p.venue, p.address, a, b, limit).changes);
      this.totals.closes += c;
    }
    // Raw rows went: no partial day of THIS wallet summed from them stands (partialDayAsync keys on row changes, not deletions).
    if (n + c > 0) this.dropHeldOf(p.venue, p.address);
    const more = n >= limit || c >= limit;
    this.tune(Date.now() - t0, more);
    if (more) return false;
    this.q('DELETE FROM fill_prune WHERE venue = ? AND address = ?').run(p.venue, p.address);
    this.pruning.delete(`${p.venue}|${p.address}`);
    this.bump(p.venue, p.address);
    return true;
  }

  /** Delete up to `limit` of a drop job's raw rows. True when none is left. */
  private dropSlice(j: DropJob, limit: number): boolean {
    const n = Number(this.q(
      `DELETE FROM fills WHERE (venue, address, id) IN (SELECT venue, address, id FROM fills WHERE venue = ? AND address = ? AND t < ? LIMIT ?)`,
    ).run(j.venue, j.address, j.before, limit).changes);
    this.totals.dropped += n;
    // Only this wallet's held days and partial sums go (dropHeldOf), not everyone's.
    if (n > 0) this.dropHeldOf(j.venue, j.address);
    if (n >= limit) return false;
    const c = Number(this.q(
      `DELETE FROM closes WHERE (venue, address, id) IN (SELECT venue, address, id FROM closes WHERE venue = ? AND address = ? AND t < ? LIMIT ?)`,
    ).run(j.venue, j.address, j.before, limit).changes);
    this.totals.dropped += c;
    if (c > 0) this.dropHeldOf(j.venue, j.address);
    return c < limit;
  }

  /** A drop job has no raw row left: the day rows of what it dropped go too. */
  private dropDone(j: DropJob): void {
    const k = `${j.venue}|${j.address}`;
    this.dropping.delete(k);
    if (j.days === 'all') {
      this.tx(() => {
        this.q('DELETE FROM fill_day WHERE venue = ? AND address = ?').run(j.venue, j.address);
        this.q('DELETE FROM fill_agg WHERE venue = ? AND address = ?').run(j.venue, j.address);
        this.q('DELETE FROM fill_dirty WHERE venue = ? AND address = ?').run(j.venue, j.address);
      });
      this.resetWallet(j.venue, j.address);
    } else {
      this.tx(() => {
        this.q('DELETE FROM fill_day WHERE venue = ? AND address = ? AND day < ? AND COALESCE(frozen, 0) = 0').run(j.venue, j.address, j.keepDay);
        this.q('DELETE FROM fill_dirty WHERE venue = ? AND address = ? AND day < ?').run(j.venue, j.address, j.keepDay);
      });
      // A build in flight summed those days from rows that are gone now: it starts again.
      for (const [map, rebuild] of [[this.building, false], [this.rebuilding, true]] as const) {
        if (!map.has(k)) continue;
        map.delete(k);
        this.queueAgg(j.venue, j.address, rebuild);
      }
      const prefix = `${k}|`;
      const old = (d: string): boolean => d.startsWith(prefix) && Number(d.slice(prefix.length)) < j.keepDay;
      for (const d of this.dayJobs.keys()) if (old(d)) this.dayJobs.delete(d);
      for (const d of this.liveDays.keys()) if (old(d)) this.liveDays.delete(d);
      for (const d of this.dirtyDays) if (old(d)) this.dirtyDays.delete(d);
    }
    this.bump(j.venue, j.address);
  }

  /**
   * New data for a wallet whose leftovers are being dropped (it is wanted
   * again): what is left stays. `t` = the time of the row that arrived (0 = a
   * held range was written).
   */
  private keepWallet(venue: Venue, address: string, t: number): void {
    const k = `${venue}|${address}`;
    const j = this.dropping.get(k);
    if (!j || t >= j.before) return;
    this.dropping.delete(k);
    // Old days that lost some of their rows are summed again from what is left.
    if (j.days === 'old' && this.aggIsReady(venue, address)) this.queueAgg(venue, address, true);
  }

  private stepJob(j: FreezeJob, over: () => boolean): void {
    if (j.phase === 'delete') {
      if (!this.deleteFrozen(j)) return;
      this.job = null;
      // The wallet holds more settled days than one job takes: the sweep looks at it again, past these.
      if (this.sweep && j.more) {
        this.sweep.again = true;
        this.sweep.floorDay = j.hi;
      }
      return;
    }
    let done = false;
    while (!(done = this.step(j.scan)) && !over()) { /* next chunk */ }
    if (!done) return;
    // Rows of the stretch still with the writer thread: frozen now, they would land behind the day rows, never counted.
    if (!j.stale && this.inflightDays.size) {
      for (let d = j.lo; d < j.hi && !j.stale; d++) if (this.inflightDays.has(`${j.venue}|${j.address}|${d}`)) j.stale = true;
    }
    if (j.stale) {
      // Rows changed under the sum (a read in progress): sum again, a few times at most, else the next sweep.
      if (++j.tries > 3) {
        this.job = null;
        return;
      }
      j.stale = false;
      j.scan = this.newJob(j.venue, j.address, j.lo * DAY, j.hi * DAY);
      return;
    }
    if (this.freeze(j)) j.phase = 'delete';
    else this.job = null;
  }

  /**
   * Write a summed stretch as final day rows and mark its raw rows for
   * deletion, in one transaction: from here on its days are read from their
   * day rows, whatever is left of the raw ones. False = the held range no
   * longer vouches for the stretch.
   */
  private freeze(j: FreezeJob): boolean {
    const cov = this.coverage(j.venue, j.address, j.venue === 'sodex' ? 'closes' : 'fills');
    const r = cov ? settledDays(cov, j.lo * DAY, j.keepDay) : null;
    if (!r || r.lo > j.lo || r.hi < j.hi) return false;
    const days = this.finish(j.scan);
    this.tx(() => {
      // Live day rows of the stretch are replaced by what its raw rows say now; a row frozen earlier stays.
      this.q('DELETE FROM fill_day WHERE venue = ? AND address = ? AND day >= ? AND day < ? AND COALESCE(frozen, 0) = 0').run(j.venue, j.address, j.lo, j.hi);
      this.writeDays(j.venue, j.address, days, true);
      this.q('INSERT OR REPLACE INTO fill_prune (venue, address, lo, hi) VALUES (?, ?, ?, ?)').run(j.venue, j.address, j.lo, j.hi);
      this.q('DELETE FROM fill_dirty WHERE venue = ? AND address = ? AND day >= ? AND day < ?').run(j.venue, j.address, j.lo, j.hi);
    });
    const k = `${j.venue}|${j.address}`;
    this.pruning.set(k, { venue: j.venue, address: j.address, lo: j.lo, hi: j.hi });
    this.frozenTo.delete(k);
    this.frozenTo.set(k, Math.max(this.frozenUpTo(j.venue, j.address), j.hi));
    const prefix = `${k}|`;
    for (let d = j.lo; d < j.hi; d++) {
      this.dirtyDays.delete(prefix + d);
      this.dayJobs.delete(prefix + d);
      this.liveDays.delete(prefix + d);
      this.refreshedAt.delete(prefix + d);
    }
    this.totals.days += days.size;
    this.bump(j.venue, j.address);
    return true;
  }

  /** Look at the sweep's next wallet. False when every venue is done. */
  private sweepNext(now: number): boolean {
    const s = this.sweep!;
    while (s.vi < VENUES.length) {
      const venue = VENUES[s.vi]!;
      if (!s.again) {
        const a = this.nextWallet(venue, s.address);
        if (a === null) {
          s.vi++;
          s.address = '';
          continue;
        }
        s.address = a;
        s.floorDay = 0;
        s.wallets++;
      }
      s.again = false;
      this.classify(venue, s.address, s.keepDay, now, s.floorDay);
      return true;
    }
    return false;
  }

  /** The next wallet after `after` that holds raw rows (fills, or SoDEX closes). Two index seeks. */
  private nextWallet(venue: Venue, after: string): string | null {
    const f = (this.q('SELECT address FROM fills WHERE venue = ? AND address > ? ORDER BY address LIMIT 1').get(venue, after) as { address: string } | undefined)?.address ?? null;
    const c = (this.q('SELECT address FROM closes WHERE venue = ? AND address > ? ORDER BY address LIMIT 1').get(venue, after) as { address: string } | undefined)?.address ?? null;
    return f === null ? c : c === null ? f : f < c ? f : c;
  }

  /**
   * One wallet's raw rows: fix broken times, then freeze the old days its
   * held range says are complete (a job), drop what nothing claims, or leave
   * it as it is.
   */
  private classify(venue: Venue, address: string, keepDay: number, now: number, floorDay = 0): void {
    const k = `${venue}|${address}`;
    if (this.dropping.has(k) || this.pruning.has(k)) return;
    const cut = keepDay * DAY;
    const one = (sql: string, ...p: Array<string | number>): number | null => num((this.q(sql).get(...p) as { t: number | null } | undefined)?.t);
    let minF = this.oldestRaw(venue, address);
    if (minF !== null && minF < MIN_ROW_T) {
      this.repairTimes(venue, address);
      minF = this.oldestRaw(venue, address);
    }
    const minC = one('SELECT MIN(t) AS t FROM closes WHERE venue = ? AND address = ?', venue, address);
    const minT = minF === null ? minC : minC === null ? minF : Math.min(minF, minC);
    if (minT === null) return;
    if (!this.q('SELECT 1 AS x FROM coverage WHERE venue = ? AND address = ? LIMIT 1').get(venue, address)) {
      // Never indexed: stream prints of a wallet no read landed for. Nothing vouches for
      // these rows, so none is frozen. All go once the wallet has been quiet for two weeks
      // (nothing tracks it any more), else the days older than the retention.
      const newest = Math.max(
        one('SELECT MAX(t) AS t FROM fills WHERE venue = ? AND address = ?', venue, address) ?? 0,
        one('SELECT MAX(t) AS t FROM closes WHERE venue = ? AND address = ?', venue, address) ?? 0,
      );
      if (newest < now - UNINDEXED_KEEP_MS) this.dropping.set(k, { venue, address, before: END, days: 'all', keepDay: 0 });
      else if (minT < cut) this.dropping.set(k, { venue, address, before: cut, days: 'old', keepDay });
      // No old raw row: no old day row either (a stop between the last slice and their removal leaves some).
      else this.q('DELETE FROM fill_day WHERE venue = ? AND address = ? AND day < ? AND COALESCE(frozen, 0) = 0').run(venue, address, keepDay);
      return;
    }
    if (minT >= cut) return;
    const cov = this.coverage(venue, address, venue === 'sodex' ? 'closes' : 'fills');
    const r = cov ? settledDays(cov, minT, keepDay) : null;
    if (!r) return;
    // The first raw row inside the settled stretch (days before it are frozen already, or empty).
    const from = Math.max(r.lo, floorDay) * DAY;
    const to = r.hi * DAY;
    if (from >= to) return;
    const f = one('SELECT MIN(t) AS t FROM fills WHERE venue = ? AND address = ? AND t >= ? AND t < ?', venue, address, from, to);
    const c = one('SELECT MIN(t) AS t FROM closes WHERE venue = ? AND address = ? AND t >= ? AND t < ?', venue, address, from, to);
    const first = f === null ? c : c === null ? f : Math.min(f, c);
    if (first === null) return;
    const lo = Math.floor(first / DAY);
    const hi = Math.min(r.hi, lo + JOB_DAYS);
    this.job = { venue, address, lo, hi, keepDay, scan: this.newJob(venue, address, lo * DAY, hi * DAY), phase: 'scan', stale: false, tries: 0, more: hi < r.hi };
  }

  /**
   * Stored fills with a time no venue can have produced (the insert guard
   * keeps new ones out). An Arcus fill takes the time of the nearest fill by
   * trade id in the same market: Arcus numbers trades in order, and answered
   * `createdAt: 0` for 13 fills of one burst whose neighbours are 265 ms
   * apart. Anything else cannot be placed and goes.
   */
  private repairTimes(venue: Venue, address: string): void {
    const bad = this.q('SELECT id, symbol FROM fills WHERE venue = ? AND address = ? AND t < ? LIMIT 2000').all(venue, address, MIN_ROW_T) as Array<{ id: string; symbol: string }>;
    if (!bad.length) return;
    const at = this.q('SELECT t, symbol FROM fills WHERE venue = ? AND address = ? AND id = ?');
    const moved: number[] = [];
    this.tx(() => {
      for (const b of bad) {
        let t: number | null = null;
        const n = Number(b.id);
        if (venue === 'arcus' && Number.isSafeInteger(n)) {
          for (let d = 1; d <= 100 && t === null; d++) {
            for (const id of [n - d, n + d]) {
              const r = at.get(venue, address, String(id)) as { t: number; symbol: string } | undefined;
              if (r && r.symbol === b.symbol && r.t >= MIN_ROW_T) {
                t = r.t;
                break;
              }
            }
          }
        }
        // A frozen day cannot take another row.
        if (t !== null && this.frozenDay(venue, address, Math.floor(t / DAY))) t = null;
        if (t === null) {
          this.q('DELETE FROM fills WHERE venue = ? AND address = ? AND id = ?').run(venue, address, b.id);
          this.totals.unrepairable++;
        } else {
          this.q('UPDATE fills SET t = ? WHERE venue = ? AND address = ? AND id = ?').run(t, venue, address, b.id);
          this.totals.repaired++;
          moved.push(t);
        }
      }
      // The day rows those times made (1 January 1970 and the like).
      this.q('DELETE FROM fill_day WHERE venue = ? AND address = ? AND day < ? AND COALESCE(frozen, 0) = 0').run(venue, address, Math.floor(MIN_ROW_T / DAY));
    });
    for (const t of moved) this.markDay(venue, address, t);
    this.bump(venue, address);
  }

  /**
   * Hand free pages back to the OS, 1 MB at a time, keeping a reserve for the
   * next inserts. Only a file created with auto_vacuum = INCREMENTAL can; any
   * other reuses its free pages and keeps its size (see compact.ts). Returns
   * the pages handed back.
   */
  reclaimStep(reservePages = FREE_RESERVE_PAGES, maxPages = RECLAIM_PAGES): number {
    if (this.readOnly || this.autoVacuum !== 2) return 0;
    const free = Number((this.q('PRAGMA freelist_count').get() as { freelist_count?: number } | undefined)?.freelist_count) || 0;
    const n = Math.min(maxPages, free - reservePages);
    if (n <= 0) return 0;
    this.writing(() => this.db.exec(`PRAGMA incremental_vacuum(${n})`));
    this.totals.reclaimedPages += n;
    return n;
  }

  /** Addresses that have any coverage row (i.e. were indexed at some point). */
  indexedAddresses(venue: Venue): string[] {
    return (this.q('SELECT DISTINCT address FROM coverage WHERE venue = ?').all(venue) as Array<{ address: string }>).map((r) => r.address);
  }

  // --- activity (public streams, every account) --------------------------------

  /**
   * Add stream activity. Each row is one account in one hour; the hour rows
   * serve windows up to 35 days, the day rollup the longer ones.
   */
  addActivity(rows: ReadonlyArray<{ venue: Venue; acct: string; hour: number; trades: number; volume: number }>): void {
    if (!rows.length) return;
    const hour = this.q(ACTIVITY_HOUR);
    const day = this.q(ACTIVITY_DAY);
    this.tx(() => {
      for (const r of rows) {
        hour.run(r.venue, r.acct, r.hour, r.trades, r.volume);
        day.run(r.venue, r.acct, Math.floor(r.hour / 24), r.trades, r.volume);
      }
    });
  }

  /** addActivity through the writer thread; resolves once every row is in the file. With the thread off, addActivity now. */
  async addActivityAsync(rows: ReadonlyArray<{ venue: Venue; acct: string; hour: number; trades: number; volume: number }>): Promise<void> {
    if (!rows.length) return;
    if (!this.writer?.on) return this.addActivity(rows);
    await this.writer.send({ kind: 'activity', rows: rows as ActivityWire[] }, rows.length, {});
  }

  /**
   * Stream trades of one account since `fromHour` (hour rows) or `fromDay` (day rows).
   *
   * Through the per-account index, by name. Left to itself SQLite reads the
   * primary key instead (venue, hour >= ?) and tests every row of EVERY
   * account in the window for the one asked about: 766k rows per call on
   * Hyperliquid, ~1 s each with the file out of memory against 3 ms this way
   * (measured 2026-10-02) - and a board walk asks for a candidate at a time,
   * without yielding. That was the multi-second stall in every Hyperliquid
   * board, and it grew with the table.
   */
  activityTrades(venue: Venue, acct: string, from: { hour: number } | { day: number }): number {
    const r = ('hour' in from
      ? this.q('SELECT COALESCE(SUM(trades), 0) AS n FROM activity_hour INDEXED BY activity_hour_acct WHERE venue = ? AND acct = ? AND hour >= ?').get(venue, acct, from.hour)
      : this.q('SELECT COALESCE(SUM(trades), 0) AS n FROM activity_day INDEXED BY activity_day_acct WHERE venue = ? AND acct = ? AND day >= ?').get(venue, acct, from.day)) as { n: number };
    return r.n;
  }

  /** The first day of a venue's activity (ms), or null: the head of the primary key. */
  firstActivity(venue: Venue): number | null {
    const r = this.q('SELECT MIN(day) AS d FROM activity_day WHERE venue = ?').get(venue) as { d: number | null };
    return r.d === null ? null : r.d * 86_400_000;
  }

  /** Accounts with at least `minTrades` stream trades since the start, most volume first. */
  /** Volume per UTC day of named accounts, from `fromDay` on (SoPoints difficulty: valuedesk/sodex/mmDaily.ts). */
  accountDays(venue: Venue, accts: readonly string[], fromDay: number): Array<{ acct: string; day: number; volume: number }> {
    if (!accts.length) return [];
    const marks = accts.map(() => '?').join(',');
    return (this.q(`SELECT acct, day, volume FROM activity_day WHERE venue = ? AND acct IN (${marks}) AND day >= ?`).all(venue, ...accts, fromDay) as Array<{ acct: string; day: number; volume: number }>)
      .map((r) => ({ acct: String(r.acct), day: Number(r.day), volume: Number(r.volume) }));
  }

  activeAccounts(
    venue: Venue,
    from: { hour: number } | { day: number },
    minTrades: number,
    limit: number,
  ): Array<{ acct: string; trades: number; volume: number }> {
    const sql = 'hour' in from
      ? `SELECT acct, SUM(trades) AS trades, SUM(volume) AS volume FROM activity_hour
         WHERE venue = ? AND hour >= ? GROUP BY acct HAVING SUM(trades) >= ? ORDER BY volume DESC LIMIT ?`
      : `SELECT acct, SUM(trades) AS trades, SUM(volume) AS volume FROM activity_day
         WHERE venue = ? AND day >= ? GROUP BY acct HAVING SUM(trades) >= ? ORDER BY volume DESC LIMIT ?`;
    const start = 'hour' in from ? from.hour : from.day;
    return (this.q(sql).all(venue, start, minTrades, limit) as Array<{ acct: string; trades: number; volume: number }>).map((r) => ({
      acct: String(r.acct),
      trades: Number(r.trades),
      volume: Number(r.volume),
    }));
  }

  /**
   * Drop at most `limit` rows of each kind (hour rows before `beforeHour`, day
   * rows and all-time snapshots before `beforeDay`). Returns how many went: the
   * caller repeats while it is not 0, a few ms at a time.
   */
  pruneActivityChunk(beforeHour: number, beforeDay: number, limit = 5_000, cum?: { beforeDay: number; yearStartDay: number }): number {
    if (this.readOnly) return 0;
    let n = 0;
    // Per venue: each table's key starts with it, so "older than" is a range of the key.
    // (Without it every call read the whole table to find nothing: seconds once they are large.)
    const hour = this.q('DELETE FROM activity_hour WHERE (venue, hour, acct) IN (SELECT venue, hour, acct FROM activity_hour WHERE venue = ? AND hour < ? LIMIT ?)');
    const day = this.q('DELETE FROM activity_day WHERE (venue, day, acct) IN (SELECT venue, day, acct FROM activity_day WHERE venue = ? AND day < ? LIMIT ?)');
    const snap = this.q('DELETE FROM cum_pnl_day WHERE (venue, day, address) IN (SELECT venue, day, address FROM cum_pnl_day WHERE venue = ? AND day > ? AND day < ? LIMIT ?)');
    for (const venue of VENUES) {
      n += Number(hour.run(venue, beforeHour, limit).changes);
      n += Number(day.run(venue, beforeDay, limit).changes);
      const before = cum?.beforeDay ?? beforeDay;
      // All-time snapshots are read at two points only: the 90d window's start, and the
      // newest one at or before 1 January (ytd). That one outlives the rest.
      const anchor = cum
        ? num((this.q('SELECT MAX(day) AS d FROM cum_pnl_day WHERE venue = ? AND day <= ?').get(venue, cum.yearStartDay) as { d: number | null } | undefined)?.d)
        : null;
      if (anchor === null || anchor >= before) n += Number(snap.run(venue, -1, before, limit).changes);
      else {
        n += Number(snap.run(venue, -1, anchor, limit).changes);
        n += Number(snap.run(venue, anchor, before, limit).changes);
      }
    }
    return n;
  }

  /** Drop hour rows before `beforeHour`, day rows and all-time snapshots before `beforeDay`. */
  pruneActivity(beforeHour: number, beforeDay: number): void {
    this.q('DELETE FROM activity_hour WHERE hour < ?').run(beforeHour);
    this.q('DELETE FROM activity_day WHERE day < ?').run(beforeDay);
    this.q('DELETE FROM cum_pnl_day WHERE day < ?').run(beforeDay);
  }

  // --- window PnL ---------------------------------------------------------------

  putPnl(venue: Venue, window: BoardWindow, rows: ReadonlyArray<{ address: string; pnl: number; volume: number | null }>, snapshot: number, now: number): void {
    if (!rows.length) return;
    const up = this.q(
      `INSERT INTO pnl_snap (venue, win, address, pnl, volume, snapshot, at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (venue, win, address) DO UPDATE SET pnl = excluded.pnl, volume = excluded.volume,
         snapshot = excluded.snapshot, at = excluded.at`,
    );
    this.tx(() => {
      for (const r of rows) up.run(venue, window, r.address, r.pnl, r.volume, snapshot, now);
    });
  }

  pnlOf(venue: Venue, window: BoardWindow, address: string): { pnl: number; volume: number | null; snapshot: number; at: number } | null {
    const r = this.q('SELECT pnl, volume, snapshot, at FROM pnl_snap WHERE venue = ? AND win = ? AND address = ?').get(venue, window, address) as
      | Record<string, number | null>
      | undefined;
    if (!r) return null;
    return { pnl: r.pnl as number, volume: num(r.volume), snapshot: r.snapshot as number, at: r.at as number };
  }

  /** Every account with a PnL for the window, sorted (asc for worst, desc for top). */
  pnlRanked(venue: Venue, window: BoardWindow, side: Side, minSnapshot: number, limit: number): Array<{ address: string; pnl: number; volume: number | null }> {
    const order = side === 'worst' ? 'ASC' : 'DESC';
    return this.q(
      `SELECT address, pnl, volume FROM pnl_snap WHERE venue = ? AND win = ? AND snapshot >= ? ORDER BY pnl ${order} LIMIT ?`,
    ).all(venue, window, minSnapshot, limit) as Array<{ address: string; pnl: number; volume: number | null }>;
  }

  putCumPnl(venue: Venue, day: number, rows: ReadonlyArray<{ address: string; pnl: number }>): void {
    if (!rows.length) return;
    const up = this.q(
      `INSERT INTO cum_pnl_day (venue, day, address, pnl) VALUES (?, ?, ?, ?)
       ON CONFLICT (venue, day, address) DO UPDATE SET pnl = excluded.pnl`,
    );
    this.tx(() => {
      for (const r of rows) up.run(venue, day, r.address, r.pnl);
    });
  }

  /** Earliest day with an all-time PnL snapshot. */
  cumPnlSince(venue: Venue): number | null {
    const r = this.q('SELECT MIN(day) AS d FROM cum_pnl_day WHERE venue = ?').get(venue) as { d?: number | null };
    return num(r?.d);
  }

  /** All-time PnL of every account on the latest snapshot day at or before `day`. */
  cumPnlAt(venue: Venue, day: number): Map<string, number> {
    const d = this.q('SELECT MAX(day) AS d FROM cum_pnl_day WHERE venue = ? AND day <= ?').get(venue, day) as { d?: number | null };
    if (d?.d == null) return new Map();
    const rows = this.q('SELECT address, pnl FROM cum_pnl_day WHERE venue = ? AND day = ?').all(venue, d.d) as Array<{ address: string; pnl: number }>;
    return new Map(rows.map((r) => [r.address, r.pnl]));
  }

  // --- netting ---------------------------------------------------------------------------

  /**
   * Replace one venue's rows for a window. In the same transaction its version (meta `tw|venue|window`, TRADER_WIN_META)
   * moves on: the API keeps the netted ranking it builds from these rows until one of their versions moves
   * (read.ts netPage), so a reader never answers from rows this replaced.
   */
  writeTraderWin(venue: Venue, window: BoardWindow, rows: readonly TraderWin[]): void {
    this.tx(() => {
      this.q('DELETE FROM trader_win WHERE venue = ? AND win = ?').run(venue, window);
      const ins = this.q(
        `INSERT INTO trader_win (venue, win, address, pool, pnl, volume, trades, exact, wins, closes, account_value, label, assets, win_exact)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const r of rows) {
        ins.run(
          venue, window, r.address, r.pool, r.pnl, r.volume, r.trades, r.exact ? 1 : 0, r.wins, r.closes,
          r.accountValue, r.label, JSON.stringify(r.assets.slice(0, 3)), r.winExact ? 1 : 0,
        );
      }
      // Never the same value twice, across restarts too: one more than the last, or the clock when that is later.
      const key = TRADER_WIN_META(venue, window);
      this.setMeta(key, String(Math.max((Number(this.getMeta(key)) || 0) + 1, Date.now())));
    });
  }

  /**
   * The version of these venues' trader_win rows for a window (and of the file's schema), as one text: it moves whenever
   * writeTraderWin replaces any of them. Null when one has none yet (a file an older writer filled): nothing is kept then.
   */
  traderWinVersion(venues: readonly Venue[], window: BoardWindow): string | null {
    if (!venues.length) return null;
    const keys = ['schema', ...venues.map((v) => TRADER_WIN_META(v, window))];
    const rows = this.q(`SELECT key, value FROM meta WHERE key IN (${keys.map(() => '?').join(', ')})`).all(...keys) as Array<{ key: string; value: string | null }>;
    const by = new Map(rows.map((r) => [r.key, r.value]));
    const out: string[] = [];
    for (const k of keys) {
      const v = by.get(k);
      if (typeof v !== 'string') return null;
      out.push(v);
    }
    return out.join('|');
  }

  /**
   * Every address in a selected venue's `side` pool, with its figures summed
   * over the selected venues (an address has one row per venue it trades on).
   * One statement per number of venues, compiled once (it was compiled on every leaderboard read).
   */
  netCandidates(venues: readonly Venue[], window: BoardWindow, side: Side): NetRow[] {
    if (!venues.length) return [];
    const inList = venues.map(() => '?').join(', ');
    const rows = this.q(
      `SELECT t.address, t.venue, t.pnl, t.volume, t.trades, t.exact, t.wins, t.closes, t.account_value, t.label, t.assets,
         t.win_exact, a.account_id
       FROM trader_win t
       LEFT JOIN accounts a ON a.venue = t.venue AND a.address = t.address
       WHERE t.win = ? AND t.venue IN (${inList}) AND t.address IN (
         SELECT address FROM trader_win WHERE win = ? AND venue IN (${inList}) AND pool = ?)`,
    ).all(window, ...venues, window, ...venues, side) as Array<Record<string, unknown>>;
    const by = new Map<string, NetRow>();
    const add = (a: number | null, b: unknown): number | null => (typeof b === 'number' ? (a ?? 0) + b : a);
    for (const r of rows) {
      const address = r.address as string;
      let assets: string[] = [];
      try {
        const x = JSON.parse(String(r.assets ?? '[]'));
        if (Array.isArray(x)) assets = x.filter((s): s is string => typeof s === 'string');
      } catch { /* none */ }
      const cur = by.get(address) ?? {
        address, venues: [], pnl: 0, volume: null, trades: null, exact: true, wins: null, closes: null, winExact: true,
        accountValue: null, label: null, assets: [],
      };
      cur.venues.push(r.venue as Venue);
      cur.pnl += r.pnl as number;
      cur.volume = add(cur.volume, r.volume);
      cur.trades = add(cur.trades, r.trades);
      cur.exact = cur.exact && r.exact === 1;
      cur.wins = add(cur.wins, r.wins);
      cur.closes = add(cur.closes, r.closes);
      // Exact only when every venue in the sum holds its whole window of closes.
      cur.winExact = cur.winExact && r.win_exact === 1 && typeof r.closes === 'number';
      cur.accountValue = add(cur.accountValue, r.account_value);
      cur.label = cur.label ?? (typeof r.label === 'string' ? r.label : null);
      cur.assets = [...new Set([...cur.assets, ...assets])];
      if (r.venue === 'sodex' && typeof r.account_id === 'number') cur.accountId = r.account_id;
      by.set(address, cur);
    }
    return [...by.values()];
  }

  // --- cohorts ------------------------------------------------------------------

  putCohortMembers(venue: Venue, rows: ReadonlyArray<CohortMemberRow>, at: number): void {
    if (!rows.length) return;
    this.tx(() => {
      const ins = this.q(MEMBER_PUT);
      let rev = this.takeRevs(rows.length);
      for (const r of rows) ins.run(venue, r.address, r.pnl, r.equity, r.label, at, r.pnl1d ?? null, r.pnl7d ?? null, r.pnl30d ?? null, rev++);
    });
  }

  /**
   * putCohortMembers on the writer thread (2026-11-25: 18-22% of the indexer's thread was these small transactions, each
   * waiting for the lock and the disk). Each row takes its rev in the transaction that writes it; written twice after a
   * death, it is the same row under a newer rev. Not written by a stop: WriterStopped (the next start's pass writes it).
   */
  async putCohortMembersAsync(venue: Venue, rows: ReadonlyArray<CohortMemberRow>, at: number): Promise<void> {
    if (!rows.length) return;
    await this.warmCohort('members', rows.map((r): [string, string] => [venue, r.address]));
    if (!this.writer?.on) {
      if (this.hadWriter && !this.writer) throw new WriterStopped();
      return this.putCohortMembers(venue, rows, at);
    }
    await this.writer.send({
      kind: 'members', venue, at, prio: true,
      rows: rows.map((r): MemberWire => [r.address, r.pnl, r.equity, r.label, r.pnl1d ?? null, r.pnl7d ?? null, r.pnl30d ?? null]),
    }, rows.length, {});
  }

  /** Every Hyperliquid account's PnL flow since its perp PnL read, as saved (cohortTracker). */
  pnlFlowRows(): Array<{ address: string; flow: number; u0: number }> {
    return this.q('SELECT address, flow, u0 FROM cohort_pnl_flow').all() as Array<{ address: string; flow: number; u0: number }>;
  }

  /**
   * Flows that changed since the last save, and accounts whose flow ended. Row by row (2026-11-08: the whole map as one
   * 11 MB meta value every 5 min was the biggest single share of the indexer's 10-30 s stalls).
   */
  putPnlFlows(rows: ReadonlyArray<readonly [string, number, number]>, gone: readonly string[] = []): void {
    if (!rows.length && !gone.length) return;
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO cohort_pnl_flow (address, flow, u0) VALUES (?, ?, ?)');
      for (const [a, flow, u0] of rows) ins.run(a, flow, u0);
      if (gone.length) {
        const del = this.q('DELETE FROM cohort_pnl_flow WHERE address = ?');
        for (const a of gone) del.run(a);
      }
    });
  }

  /** Every address a venue's member table holds. */
  cohortMemberAddresses(venue: Venue): string[] {
    return (this.q('SELECT address FROM cohort_member WHERE venue = ?').all(venue) as Array<{ address: string }>).map((r) => r.address);
  }

  /** Members that left the set: the API thread would otherwise keep counting them (with no book, as "not covered"). */
  dropCohortMembers(venue: Venue, addresses: readonly string[], now = Date.now()): void {
    this.tx(() => {
      // Kept in cohort_member_gone as they were (retention.ts): out of the cohorts, not lost.
      const keep = this.q(`INSERT OR REPLACE INTO cohort_member_gone (venue, address, pnl, equity, label, at, pnl_1d, pnl_7d, pnl_30d, gone_at)
        SELECT venue, address, pnl, equity, label, at, pnl_1d, pnl_7d, pnl_30d, ? FROM cohort_member WHERE venue = ? AND address = ?`);
      const del = this.q('DELETE FROM cohort_member WHERE venue = ? AND address = ?');
      // A tombstone per row removed, so the API's load drops it too (COHORT_REV_SCHEMA).
      const tomb = this.q("INSERT OR REPLACE INTO cohort_tomb (venue, kind, address, rev, at) VALUES (?, 'm', ?, ?, ?)");
      const gone: string[] = [];
      for (const a of addresses) {
        keep.run(now, venue, a);
        if (Number(del.run(venue, a).changes)) gone.push(a);
      }
      let rev = gone.length ? this.takeRevs(gone.length) : 0;
      for (const a of gone) tomb.run(venue, a, rev++, now);
      this.pruneTombs(now);
    });
  }

  cohortMembers(venue: Venue): Map<string, CohortMemberRow> {
    const out = new Map<string, CohortMemberRow>();
    for (const r of this.q('SELECT address, pnl, equity, label, pnl_1d, pnl_7d, pnl_30d FROM cohort_member WHERE venue = ?').all(venue) as Array<Record<string, unknown>>) {
      out.set(r.address as string, memberRow(r));
    }
    return out;
  }

  /**
   * cohortMembers a page at a time, in the same (address) order: `limit` rows
   * after `after` ('' starts). For a reader that lets other work run between
   * pages (indexer/read.ts): one statement over a venue's 170k members holds
   * the thread for a second.
   */
  cohortMembersPage(venue: Venue, after: string, limit: number): CohortMemberRow[] {
    return (this.q('SELECT address, pnl, equity, label, pnl_1d, pnl_7d, pnl_30d FROM cohort_member WHERE venue = ? AND address > ? ORDER BY address LIMIT ?')
      .all(venue, after, limit) as Array<Record<string, unknown>>).map(memberRow);
  }

  /** Every PnL a venue's window list gave the index (address -> PnL). */
  pnlWindow(venue: Venue, window: BoardWindow, minAt = 0): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of this.q('SELECT address, pnl FROM pnl_snap WHERE venue = ? AND win = ? AND at >= ?').all(venue, window, minAt) as Array<{ address: string; pnl: number }>) {
      out.set(r.address, r.pnl);
    }
    return out;
  }

  /** The largest books a cohort read found on a venue, largest first. */
  topCohortBooks(venue: Venue, limit: number): string[] {
    return (this.q('SELECT address FROM cohort_book WHERE venue = ? AND equity IS NOT NULL ORDER BY equity DESC LIMIT ?').all(venue, limit) as Array<{ address: string }>)
      .map((r) => r.address);
  }

  /** A cohort read's equity for one wallet (null if never read). */
  cohortEquity(venue: Venue, address: string): number | null {
    const r = this.q('SELECT equity FROM cohort_book WHERE venue = ? AND address = ?').get(venue, address) as { equity?: number | null } | undefined;
    return num(r?.equity);
  }

  /**
   * Write book rows; `meta` (key, value) is set in the same transaction (cohortTracker writes its prints-through mark
   * with the last batch of a flush, so the saved books and the mark move together).
   */
  putCohortBooks(rows: ReadonlyArray<{
    venue: Venue; address: string; equity: number | null; positions: ReadonlyArray<BookPosition>; at: number;
    collateral?: number | null; spotAt?: number | null; cash?: number | null;
  }>, meta?: readonly [string, string]): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO cohort_book (venue, address, equity, positions, at, collateral, spot_at, cash, rev) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
      let rev = rows.length ? this.takeRevs(rows.length) : 0;
      for (const r of rows) {
        ins.run(r.venue, r.address, r.equity, JSON.stringify(r.positions.map(bookEntry)), r.at, r.collateral ?? null, r.spotAt ?? null, r.cash ?? null, rev++);
      }
      if (meta) this.setMeta(meta[0], meta[1]);
    });
  }

  /** Every wallet's book on a venue: positions as the stream keeps them. */
  cohortBooks(venue: Venue): Map<string, CohortBookRow> {
    const out = new Map<string, CohortBookRow>();
    for (const r of this.q('SELECT address, equity, positions, at, collateral, spot_at, cash FROM cohort_book WHERE venue = ?').all(venue) as Array<Record<string, unknown>>) {
      out.set(r.address as string, bookRow(r));
    }
    return out;
  }

  /** One wallet's book on a venue (null if it was never read). */
  cohortBook(venue: Venue, address: string): CohortBookRow | null {
    const r = this.q('SELECT equity, positions, at, collateral, spot_at, cash FROM cohort_book WHERE venue = ? AND address = ?').get(venue, address) as Record<string, unknown> | undefined;
    return r ? bookRow(r) : null;
  }

  /** cohortBooks a page at a time, in the same (address) order (see cohortMembersPage). */
  cohortBooksPage(venue: Venue, after: string, limit: number): Array<[string, CohortBookRow]> {
    return (this.q('SELECT address, equity, positions, at, collateral, spot_at, cash FROM cohort_book WHERE venue = ? AND address > ? ORDER BY address LIMIT ?')
      .all(venue, after, limit) as Array<Record<string, unknown>>).map((r) => [r.address as string, bookRow(r)]);
  }

  putCohortMarks(rows: ReadonlyArray<[string, number]>, at: number): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO cohort_mark (key, px, at) VALUES (?, ?, ?)');
      for (const [k, px] of rows) ins.run(k, px, at);
    });
  }

  /** `venue|symbol` -> last price. */
  cohortMarks(): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of this.q('SELECT key, px FROM cohort_mark').all() as Array<{ key: string; px: number }>) out.set(r.key, r.px);
    return out;
  }

  /** `rebuilt`: rebuilt for an hour the index did not record (cohortRebuild.ts), not recorded. */
  putCohortSeries(rows: ReadonlyArray<{ scope: string; cohort: string; t: number; long: number; short: number; rebuilt?: boolean }>): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO cohort_series (scope, cohort, t, lng, shrt, wallets, covered, src) VALUES (?, ?, ?, ?, ?, 0, 0, ?)');
      for (const r of rows) ins.run(r.scope, r.cohort, r.t, r.long, r.short, r.rebuilt ? 1 : 0);
      this.keepLastT(SERIES_LAST_T_META, rows);
    });
  }

  cohortSeries(scope: string, fromT: number, cohort?: string, toT = Number.MAX_SAFE_INTEGER): Array<{ cohort: string; t: number; long: number; short: number; rebuilt: boolean }> {
    const rows = (cohort
      ? this.q('SELECT cohort, t, lng, shrt, src FROM cohort_series WHERE scope = ? AND cohort = ? AND t >= ? AND t <= ? ORDER BY t').all(scope, cohort, fromT, toT)
      : this.q('SELECT cohort, t, lng, shrt, src FROM cohort_series WHERE scope = ? AND t >= ? AND t <= ? ORDER BY t').all(scope, fromT, toT)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({ cohort: String(r.cohort), t: Number(r.t), long: Number(r.lng), short: Number(r.shrt), rebuilt: Number(r.src) === 1 }));
  }

  /** When a scope's cohort was recorded (not rebuilt), from `fromT` on: the gaps between are what a rebuild fills. */
  cohortSeriesRecorded(scope: string, cohort: string, fromT: number): number[] {
    return (this.q('SELECT t FROM cohort_series WHERE scope = ? AND cohort = ? AND t >= ? AND src = 0 ORDER BY t').all(scope, cohort, fromT) as Array<{ t: number }>)
      .map((r) => Number(r.t));
  }

  cohortSeriesLastT(): number {
    return this.lastT(SERIES_LAST_T_META, 'cohort_series');
  }

  pruneCohortSeries(beforeT: number): void {
    this.q('DELETE FROM cohort_series WHERE t < ?').run(beforeT);
  }

  putCohortMix(rows: ReadonlyArray<{ scope: string; cohort: string; t: number; data: string; rebuilt?: boolean }>): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO cohort_mix (scope, cohort, t, data, src) VALUES (?, ?, ?, ?, ?)');
      for (const r of rows) ins.run(r.scope, r.cohort, r.t, r.data, r.rebuilt ? 1 : 0);
      this.keepLastT(MIX_LAST_T_META, rows);
    });
  }

  /**
   * putCohortSeries / putCohortMix a few rows per transaction with `pause` between (2026-11-09 12:16, v0.2.202's first
   * start: a cohort record writing its missed hours held the indexer's thread 43 s in one transaction, 37% of it
   * garbage collection, and the indexer gate rolled the release back). Each slice keeps the last-t meta as before.
   */
  async putCohortSeriesSliced(rows: ReadonlyArray<{ scope: string; cohort: string; t: number; long: number; short: number; rebuilt?: boolean }>, pause: () => Promise<void>): Promise<void> {
    for (let i = 0; i < rows.length; i += COHORT_SLICE_ROWS) {
      if (i) await pause();
      this.putCohortSeries(rows.slice(i, i + COHORT_SLICE_ROWS));
    }
  }

  async putCohortMixSliced(rows: ReadonlyArray<{ scope: string; cohort: string; t: number; data: string; rebuilt?: boolean }>, pause: () => Promise<void>): Promise<void> {
    // A mix row carries a JSON blob per cohort: fewer of them a slice.
    for (let i = 0; i < rows.length; i += COHORT_MIX_SLICE_ROWS) {
      if (i) await pause();
      this.putCohortMix(rows.slice(i, i + COHORT_MIX_SLICE_ROWS));
    }
  }

  /** The newest t written to a cohort table, kept in meta (inside the write's transaction). */
  private keepLastT(key: string, rows: ReadonlyArray<{ t: number }>): void {
    let t = 0;
    for (const r of rows) if (r.t > t) t = r.t;
    if (!t) return;
    const was = Number(this.getMeta(key)) || 0;
    if (t > was) this.setMeta(key, String(t));
  }

  /**
   * The newest t of a cohort table: from meta, or once by MAX(t) - a scan of the whole table, as its key starts with
   * scope and cohort (2026-11-08: 22% and 16% of a 27 s start-up stall for cohort_mix and cohort_series).
   */
  private lastT(key: string, table: 'cohort_series' | 'cohort_mix'): number {
    const kept = Number(this.getMeta(key));
    if (kept > 0) return kept;
    const r = this.q(`SELECT MAX(t) AS t FROM ${table}`).get() as { t: number | null } | undefined;
    const t = r?.t ?? 0;
    if (t) this.setMeta(key, String(t));
    return t;
  }

  /** Hourly per-coin and per-sector [long, short] of a cohort. */
  cohortMix(scope: string, fromT: number, cohort?: string, toT = Number.MAX_SAFE_INTEGER): Array<{ cohort: string; t: number; c: Record<string, [number, number]>; s: Record<string, [number, number]>; rebuilt: boolean }> {
    const rows = (cohort
      ? this.q('SELECT cohort, t, data, src FROM cohort_mix WHERE scope = ? AND cohort = ? AND t >= ? AND t <= ? ORDER BY t').all(scope, cohort, fromT, toT)
      : this.q('SELECT cohort, t, data, src FROM cohort_mix WHERE scope = ? AND t >= ? AND t <= ? ORDER BY t').all(scope, fromT, toT)) as Array<Record<string, unknown>>;
    return rows.flatMap((r) => {
      try {
        const d = JSON.parse(String(r.data)) as { c?: Record<string, [number, number]>; s?: Record<string, [number, number]> };
        return [{ cohort: String(r.cohort), t: Number(r.t), c: d.c ?? {}, s: d.s ?? {}, rebuilt: Number(r.src) === 1 }];
      } catch {
        return [];
      }
    });
  }

  /**
   * A history rebuild's reads (cohortRebuild.ts), per span (its first missing
   * hour): `kind` 'w' = a wallet's positions hour by hour (key: address), 'px' =
   * a symbol's hourly prices (key: symbol). JSON as the rebuild writes it.
   */
  putCohortHist(span: number, kind: string, rows: ReadonlyArray<[string, string]>, at: number): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO cohort_hist (span, kind, key, data, at) VALUES (?, ?, ?, ?, ?)');
      for (const [key, data] of rows) ins.run(span, kind, key, data, at);
    });
  }

  cohortHist(span: number, kind: string): Map<string, string> {
    const out = new Map<string, string>();
    for (const r of this.q('SELECT key, data FROM cohort_hist WHERE span = ? AND kind = ?').all(span, kind) as Array<{ key: string; data: string }>) out.set(r.key, r.data);
    return out;
  }

  /** The keys of a span's kind read so far. */
  cohortHistKeys(span: number, kind: string): Set<string> {
    return new Set((this.q('SELECT key FROM cohort_hist WHERE span = ? AND kind = ?').all(span, kind) as Array<{ key: string }>).map((r) => r.key));
  }

  /** Spans with reads kept. */
  cohortHistSpans(): number[] {
    return (this.q('SELECT DISTINCT span FROM cohort_hist').all() as Array<{ span: number }>).map((r) => Number(r.span));
  }

  dropCohortHist(span: number): void {
    this.q('DELETE FROM cohort_hist WHERE span = ?').run(span);
  }

  cohortMixLastT(): number {
    return this.lastT(MIX_LAST_T_META, 'cohort_mix');
  }

  pruneCohortMix(beforeT: number): void {
    this.q('DELETE FROM cohort_mix WHERE t < ?').run(beforeT);
  }

  // --- liquidation levels over time (cohortTracker.ts recordLiq) ---------------------------

  putLiqHist(t: number, rows: ReadonlyArray<[string, string]>): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO liq_hist (coin, t, data) VALUES (?, ?, ?)');
      for (const [coin, data] of rows) ins.run(coin, t, data);
      if (rows.length) this.keepLastT(LIQ_HIST_LAST_T_META, [{ t }]);
    });
  }

  /** One coin's snapshots from `fromT`, oldest first (data as written). */
  /** A coin's newest snapshot in [fromT, toT] (undefined: none). */
  liqHistLast(coin: string, fromT: number, toT: number): { t: number; data: string } | undefined {
    return this.q('SELECT t, data FROM liq_hist WHERE coin = ? AND t >= ? AND t <= ? ORDER BY t DESC LIMIT 1').get(coin, fromT, toT) as { t: number; data: string } | undefined;
  }

  liqHist(coin: string, fromT: number): Array<{ t: number; data: string }> {
    return this.q('SELECT t, data FROM liq_hist WHERE coin = ? AND t >= ? ORDER BY t').all(coin, fromT) as Array<{ t: number; data: string }>;
  }

  /**
   * One coin's snapshots in [fromT, toT): time and data length only (liqTiles.ts: what changed
   * since it read them). octet_length (SQLite 3.43+) reads the length from the record header, not
   * the 75 KB of data; liqHistMetaSlow is the same with length() for an older SQLite.
   */
  liqHistMeta(coin: string, fromT: number, toT: number): Array<{ t: number; n: number }> {
    return this.q('SELECT t, octet_length(data) AS n FROM liq_hist WHERE coin = ? AND t >= ? AND t < ? ORDER BY t').all(coin, fromT, toT) as Array<{ t: number; n: number }>;
  }

  liqHistMetaSlow(coin: string, fromT: number, toT: number): Array<{ t: number; n: number }> {
    return this.q('SELECT t, length(data) AS n FROM liq_hist WHERE coin = ? AND t >= ? AND t < ? ORDER BY t').all(coin, fromT, toT) as Array<{ t: number; n: number }>;
  }

  /** One coin's snapshot at `t` (data as written), or null. */
  liqHistAt(coin: string, t: number): string | null {
    return (this.q('SELECT data FROM liq_hist WHERE coin = ? AND t = ?').get(coin, t) as { data: string } | undefined)?.data ?? null;
  }

  /**
   * One coin's snapshots in [fromT, toT] (inclusive), oldest first: one range scan of the primary key (coin, t), not a
   * point lookup per snapshot (liqTiles.ts reads a run of listed snapshots at once: 979 ETH snapshots in 42 ms against
   * 160 ms point by point, page cache warm, 2026-11-17).
   */
  liqHistRange(coin: string, fromT: number, toT: number): Array<{ t: number; data: string }> {
    return this.q('SELECT t, data FROM liq_hist WHERE coin = ? AND t >= ? AND t <= ? ORDER BY t').all(coin, fromT, toT) as Array<{ t: number; data: string }>;
  }

  /** Fine layers of the snapshots at `t` (deflated JSON, levels.ts FineSnap). */
  putLiqHistFine(t: number, rows: ReadonlyArray<[string, Uint8Array]>): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO liq_hist_fine (coin, t, data) VALUES (?, ?, ?)');
      for (const [coin, data] of rows) ins.run(coin, t, data);
    });
  }

  /** One coin's fine layers from `fromT` to `toT`, oldest first (deflated as written). */
  liqHistFine(coin: string, fromT: number, toT: number): Array<{ t: number; data: Uint8Array }> {
    return this.q('SELECT t, data FROM liq_hist_fine WHERE coin = ? AND t >= ? AND t <= ? ORDER BY t').all(coin, fromT, toT) as Array<{ t: number; data: Uint8Array }>;
  }

  /** When a coin's fine layers begin (null: none yet). */
  liqHistFineFrom(coin: string): number | null {
    return (this.q('SELECT MIN(t) AS t FROM liq_hist_fine WHERE coin = ?').get(coin) as { t: number | null }).t;
  }

  /** Fine bands of the snapshots at `t` (levels.ts fineBands): coin, price band, deflated FineSnap. */
  putLiqHistFineBands(t: number, rows: ReadonlyArray<[string, number, number, Uint8Array]>): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO liq_hist_fine_band (coin, t, lo, hi, data) VALUES (?, ?, ?, ?, ?)');
      for (const [coin, lo, hi, data] of rows) ins.run(coin, t, lo, hi, data);
    });
  }

  /** One coin's fine bands from `toT` back to `fromT` that overlap [lo, hi), newest first (deflated as written). */
  liqHistFineBands(coin: string, fromT: number, toT: number, lo: number, hi: number): Array<{ t: number; lo: number; hi: number; data: Uint8Array }> {
    return this.q('SELECT t, lo, hi, data FROM liq_hist_fine_band WHERE coin = ? AND t >= ? AND t <= ? AND lo < ? AND hi > ? ORDER BY t DESC, lo')
      .all(coin, fromT, toT, hi, lo) as Array<{ t: number; lo: number; hi: number; data: Uint8Array }>;
  }

  /** The bands of liqHistFineBands without their data (newest snapshot first): what a tile reads is picked from them. */
  liqHistFineBandKeys(coin: string, fromT: number, toT: number, lo: number, hi: number): Array<{ t: number; lo: number }> {
    return this.q('SELECT t, lo FROM liq_hist_fine_band WHERE coin = ? AND t >= ? AND t <= ? AND lo < ? AND hi > ? ORDER BY t DESC, lo')
      .all(coin, fromT, toT, hi, lo) as Array<{ t: number; lo: number }>;
  }

  /** One fine band's data (null: gone). */
  liqHistFineBandAt(coin: string, t: number, lo: number): Uint8Array | null {
    return (this.q('SELECT data FROM liq_hist_fine_band WHERE coin = ? AND t = ? AND lo = ?').get(coin, t, lo) as { data: Uint8Array } | undefined)?.data ?? null;
  }

  /** When a coin's fine bands begin (null: none yet). */
  liqHistFineBandFrom(coin: string): number | null {
    return (this.q('SELECT MIN(t) AS t FROM liq_hist_fine_band WHERE coin = ?').get(coin) as { t: number | null }).t;
  }

  /** Every coin's levels now (cohortTracker.ts recordLiq), replacing the last pass; coins not in it are dropped. */
  putLiqNow(at: number, rows: ReadonlyArray<[string, Uint8Array]>): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO liq_now (coin, at, data) VALUES (?, ?, ?)');
      for (const [coin, data] of rows) ins.run(coin, at, data);
      this.q('DELETE FROM liq_now WHERE at < ?').run(at);
    });
  }

  /** One coin's levels now (deflated JSON, liquidations/levels.ts LiqNow), or null. */
  liqNow(coin: string): { at: number; data: Uint8Array } | null {
    return (this.q('SELECT at, data FROM liq_now WHERE coin = ?').get(coin) as { at: number; data: Uint8Array } | undefined) ?? null;
  }

  /** The coins of the newest snapshot. */
  liqHistCoins(): string[] {
    // Walked coin by coin on the primary key (coin, t): two seeks per coin. `WHERE t = (SELECT MAX(t))` scanned the whole
    // table twice - 0.57 s on server 1 with it cached (2026-11-07), on the API's thread, on every history answer.
    const next = this.q('SELECT coin FROM liq_hist WHERE coin > ? ORDER BY coin LIMIT 1');
    const last = this.q('SELECT MAX(t) AS t FROM liq_hist WHERE coin = ?');
    const newest: Array<{ coin: string; t: number }> = [];
    for (let r = next.get('') as { coin: string } | undefined; r; r = next.get(r.coin) as { coin: string } | undefined) {
      newest.push({ coin: r.coin, t: Number((last.get(r.coin) as { t: number | null }).t ?? 0) });
    }
    const top = Math.max(0, ...newest.map((x) => x.t));
    return newest.filter((x) => x.t === top).map((x) => x.coin);
  }

  /**
   * The newest step: from meta, or once by MAX(t) - a scan of the whole table (its key starts with the coin): 27 s of an
   * 81 s start-up stall on 2026-11-09, every stream's socket waiting.
   */
  liqHistLastT(): number {
    const kept = Number(this.getMeta(LIQ_HIST_LAST_T_META));
    if (kept > 0) return kept;
    const r = this.q('SELECT MAX(t) AS t FROM liq_hist').get() as { t: number | null } | undefined;
    const t = r?.t ?? 0;
    if (t) this.setMeta(LIQ_HIST_LAST_T_META, String(t));
    return t;
  }

  /** Drop everything before `beforeT`, and between it and `thinBeforeT` all but the hourly snapshots (and their fine layers). */
  pruneLiqHist(beforeT: number, thinBeforeT: number, hourMs: number): void {
    this.q('DELETE FROM liq_hist WHERE t < ?').run(beforeT);
    this.q('DELETE FROM liq_hist WHERE t < ? AND t % ? != 0').run(thinBeforeT, hourMs);
    // The fine layers go with their snapshots.
    this.q('DELETE FROM liq_hist_fine WHERE t < ?').run(beforeT);
    this.q('DELETE FROM liq_hist_fine WHERE t < ? AND t % ? != 0').run(thinBeforeT, hourMs);
    this.q('DELETE FROM liq_hist_fine_band WHERE t < ?').run(beforeT);
    this.q('DELETE FROM liq_hist_fine_band WHERE t < ? AND t % ? != 0').run(thinBeforeT, hourMs);
  }

  // --- the level change log (liq_addr, liq_log, liq_cur) ------------------------------------

  /** The change log's own file (LIQ_SCHEMA), null while the index file holds it. */
  get liqFile(): string | null {
    return this.lqDb && this.lqDb !== this.db ? liqDbPath(this.path) : null;
  }

  /** The change log's connection (a test's look at its rows; null: a reader with no log yet). */
  get liqDb(): DatabaseSync | null {
    return this.lqDb;
  }

  /**
   * The change log's connection: the index's own while it holds liq_log, else its own file's. The writer makes that file
   * and the tables; a reader opens it read-only once it is there.
   */
  private openLiq(): void {
    if (this.lqDb && this.lqDb !== this.db) {
      try { this.lqDb.close(); } catch { /* closing a connection that failed */ }
    }
    this.lqStmts.clear();
    this.lqDb = null;
    let db: DatabaseSync;
    if (hasTable(this.db, 'liq_log')) {
      db = this.db;
    } else {
      const p = liqDbPath(this.path);
      if (this.readOnly && !existsSync(p)) return;
      db = new DatabaseSync(p, this.readOnly ? { readOnly: true } : {});
      db.exec(`PRAGMA busy_timeout = ${this.readOnly ? 5_000 : WRITER_BUSY_MS}`);
      db.exec('PRAGMA temp_store = MEMORY');
      if (!this.readOnly) {
        // Before the first table, as the index's: pages freed later can be handed back in slices.
        db.exec('PRAGMA auto_vacuum = INCREMENTAL');
        db.exec('PRAGMA journal_mode = WAL');
        db.exec('PRAGMA synchronous = NORMAL');
        db.exec(`PRAGMA journal_size_limit = ${WAL_LIMIT_BYTES}`);
      }
    }
    if (!this.readOnly) {
      db.exec(LIQ_SCHEMA);
      const have = new Set((db.prepare('PRAGMA table_info(liq_log)').all() as Array<{ name: string }>).map((c) => c.name));
      for (const [column, type] of LIQ_ADDED_COLUMNS) if (!have.has(column)) db.exec(`ALTER TABLE liq_log ADD COLUMN ${column} ${type}`);
    }
    this.lqDb = db;
  }

  /** A statement on the change log's connection (q() when that is the index's: counted for the writer thread). */
  private lq(sql: string): StatementSync {
    const db = this.lqDb!;
    if (db === this.db) return this.q(sql);
    let st = this.lqStmts.get(sql);
    if (!st) {
      st = db.prepare(sql);
      this.lqStmts.set(sql, st);
    }
    return st;
  }

  /**
   * One transaction on the change log's connection: tx() when that is the index's, else its own file's write lock, which
   * only the writer thread's change log connection shares (nothing to count for it). Nested calls join the outer one.
   */
  private lqTx<T>(fn: () => T): T {
    const db = this.lqDb!;
    if (db === this.db) return this.tx(fn);
    if (this.lqDepth > 0) return fn();
    db.exec('BEGIN IMMEDIATE');
    this.lqDepth = 1;
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      this.lqDepth = 0;
    }
  }

  /**
   * A read of the change log. A reader with no log file yet reads it as empty, and one opened while the index still held
   * the tables finds the new file once tools/liqSplit.ts has moved them (an API that kept running through the split).
   */
  private lqRead<T>(fn: () => T, empty: T): T {
    if (!this.lqDb && this.readOnly) this.openLiq();
    if (!this.lqDb) return empty;
    try {
      return fn();
    } catch (e) {
      if (!this.readOnly || !/no such table/i.test(String(e))) throw e;
      this.openLiq();
      return this.lqDb ? fn() : empty;
    }
  }

  /** Every address the log knows, by id (the tracker holds them; a new one gets its id in putLiqLog). */
  liqAddrs(): Map<string, number> {
    return this.lqRead(() => {
      const out = new Map<string, number>();
      for (const r of this.lq('SELECT id, address FROM liq_addr').all() as Array<{ id: number; address: string }>) out.set(r.address, r.id);
      return out;
    }, new Map<string, number>());
  }

  /** Ids of `addresses` the log knows (a reader: none are made). */
  liqAddrIds(addresses: readonly string[]): Map<string, number> {
    return this.lqRead(() => {
      const out = new Map<string, number>();
      const q = this.lq('SELECT id FROM liq_addr WHERE address = ?');
      for (const a of addresses) {
        const r = q.get(a) as { id?: number } | undefined;
        if (r?.id !== undefined) out.set(a, r.id);
      }
      return out;
    }, new Map<string, number>());
  }

  /** The change log's first step (null: empty). A whole scan: once, at the writer's first step. */
  liqLogFrom(): number | null {
    return this.lqRead(() => (this.lq('SELECT MIN(t) AS t FROM liq_log').get() as { t: number | null }).t, null);
  }

  /** Every open position's last logged state. */
  liqCur(): Array<{ aid: number; coin: string; venue: number; side: number; liq: number; usd: number; t: number }> {
    return this.lqRead(() => this.lq('SELECT aid, coin, venue, side, liq, usd, t FROM liq_cur').all() as Array<{ aid: number; coin: string; venue: number; side: number; liq: number; usd: number; t: number }>, []);
  }

  /**
   * One step of the change log: new addresses get ids, a changed or new position a row (and its
   * current state), a closed one a row with usd 0 (and leaves the current state). One transaction.
   * Returns the ids given to `newAddrs`.
   */
  putLiqLog(
    t: number,
    newAddrs: readonly string[],
    changed: ReadonlyArray<{ aid: number | string; coin: string; venue: number; side: number; liq: number; usd: number } & LiqLogExtra>,
    closed: ReadonlyArray<{ aid: number; coin: string; venue: number; mark?: number | null }>,
  ): Map<string, number> {
    const ids = new Map<string, number>();
    changed = liqLogOrder(changed);
    closed = liqLogOrder(closed);
    this.lqTx(() => {
      const addr = this.lq(LIQ_ADDR_INSERT);
      for (const a of newAddrs) {
        const r = addr.get(a) as { id: number };
        ids.set(a, r.id);
      }
      for (const c of changed) this.liqChangedRow(t, typeof c.aid === 'number' ? c.aid : ids.get(c.aid)!, c);
      for (const c of closed) this.liqClosedRow(t, c);
    });
    return ids;
  }

  private liqChangedRow(t: number, aid: number, c: { coin: string; venue: number; side: number; liq: number; usd: number } & LiqLogExtra): void {
    this.lq(LIQ_LOG_INSERT).run(aid, c.coin, c.venue, t, c.side, c.liq, c.usd, c.sym ?? null, finiteOrNull(c.sz), finiteOrNull(c.entry), finiteOrNull(c.mark),
      c.iso === undefined || c.iso === null ? null : c.iso ? 1 : 0, finiteOrNull(c.lev), finiteOrNull(c.eq), finiteOrNull(c.cash), finiteOrNull(c.readAt));
    this.lq(LIQ_CUR_INSERT).run(aid, c.coin, c.venue, c.side, c.liq, c.usd, t);
  }

  private liqClosedRow(t: number, c: { aid: number; coin: string; venue: number; mark?: number | null }): void {
    this.lq(LIQ_LOG_INSERT).run(c.aid, c.coin, c.venue, t, 0, 0, 0, null, 0, null, finiteOrNull(c.mark), null, null, null, null, null);
    this.lq(LIQ_CUR_DELETE).run(c.aid, c.coin, c.venue);
  }

  /**
   * putLiqLog a transaction at a time with `pause` between them, each as long as liqTurnMs allows and LIQ_LOG_SLICE rows at most:
   * about 36k rows a step (2026-11-05) in one transaction held the indexer's only thread, and a stall past 45 s called every
   * stream's socket dead. Run again for the same step after a failure, it replaces what it wrote. A reader sees whole rows.
   */
  async putLiqLogSliced(
    t: number,
    newAddrs: readonly string[],
    changed: ReadonlyArray<{ aid: number | string; coin: string; venue: number; side: number; liq: number; usd: number } & LiqLogExtra>,
    closed: ReadonlyArray<{ aid: number; coin: string; venue: number; mark?: number | null }>,
    pause: () => Promise<void>,
    now: () => number = Date.now,
  ): Promise<Map<string, number>> {
    // The writer thread takes the step whole (its transactions cut by time there): 54 min for one step on 2026-11-08, on
    // this thread a slice at a time between everything else.
    if (this.writer?.on) {
      const wire: LiqChangedWire[] = changed.map((c) => [c.aid, c.coin, c.venue, c.side, c.liq, c.usd, c.sym ?? null, finiteOrNull(c.sz), finiteOrNull(c.entry), finiteOrNull(c.mark),
        c.iso === undefined || c.iso === null ? null : c.iso ? 1 : 0, finiteOrNull(c.lev), finiteOrNull(c.eq), finiteOrNull(c.cash), finiteOrNull(c.readAt)]);
      const gone: LiqClosedWire[] = closed.map((c) => [c.aid, c.coin, c.venue, finiteOrNull(c.mark)]);
      // The step's pages first, read side by side (a step of 92k rows was 14 min of one read after another on 2026-11-25).
      if (this.warmer?.on && this.liqFile) {
        const keys: WarmLiq[] = [];
        for (const c of changed) if (typeof c.aid === 'number') keys.push([c.aid, c.coin, c.venue, t, c.liq]);
        for (const c of closed) keys.push([c.aid, c.coin, c.venue, t, 0]);
        for (let i = 0; i < keys.length; i += 8_000) {
          await this.warmer?.warm('liq', keys.slice(i, i + 8_000));
          await pause();
        }
        if (!this.writer) throw new WriterStopped();
      }
      const a = await (this.liqWriter ?? this.writer).send({ kind: 'liqLog', t, newAddrs: [...newAddrs], changed: wire, closed: gone }, wire.length + gone.length, { liq: { t, newAddrs, changed, closed } });
      return new Map(a.ids ?? []);
    }
    const ids = this.putLiqLog(t, newAddrs, [], []);
    const known = liqLogOrder(changed.map((c) => (typeof c.aid === 'number' ? c : { ...c, aid: ids.get(c.aid)! })));
    const gone = liqLogOrder(closed);
    const started = now();
    // One list at a time, every row in the order it would go in at once. The clock is asked every few rows: cheap, and a row is rarely long.
    const inTurns = async <R>(rows: readonly R[], write: (row: R) => void): Promise<void> => {
      for (let i = 0; i < rows.length; ) {
        const until = now() + liqTurnMs(now() - started);
        const end = Math.min(rows.length, i + LIQ_LOG_SLICE);
        this.lqTx(() => {
          do write(rows[i++]!);
          while (i < end && ((i & 7) !== 0 || now() < until));
        });
        await pause();
      }
    };
    await inTurns(known, (c) => this.liqChangedRow(t, c.aid as number, c));
    await inTurns(gone, (c) => this.liqClosedRow(t, c));
    return ids;
  }

  /**
   * The log of some addresses for a coin from `fromT` on, oldest first - with, for each of their
   * positions, the last row before `fromT` (its state when the range begins). Each row carries what
   * its leverage is read from (liqRead.ts logLev): size, mark, isolated or not, leverage, equity
   * (null in rows before 2026-10-29).
   */
  liqLog(aids: readonly number[], coin: string, fromT: number): Array<{ aid: number; venue: number; t: number; side: number; liq: number; usd: number; sz: number | null; mark: number | null; iso: number | null; lev: number | null; eq: number | null }> {
    type Row = { aid: number; venue: number; t: number; side: number; liq: number; usd: number; sz: number | null; mark: number | null; iso: number | null; lev: number | null; eq: number | null };
    return this.lqRead(() => this.liqLogRead<Row>(aids, coin, fromT), []);
  }

  private liqLogRead<Row extends { t: number; usd: number }>(aids: readonly number[], coin: string, fromT: number): Row[] {
    const out: Row[] = [];
    const cols = 'aid, venue, t, side, liq, usd, sz, mark, iso, lev, eq';
    const before = this.lq(`SELECT ${cols} FROM liq_log WHERE aid = ? AND coin = ? AND venue = ? AND t < ? ORDER BY t DESC LIMIT 1`);
    const venues = this.lq('SELECT DISTINCT venue FROM liq_log WHERE aid = ? AND coin = ?');
    const after = this.lq(`SELECT ${cols} FROM liq_log WHERE aid = ? AND coin = ? AND t >= ? ORDER BY t`);
    for (const aid of aids) {
      for (const v of venues.all(aid, coin) as Array<{ venue: number }>) {
        const r = before.get(aid, coin, v.venue, fromT) as Row | undefined;
        if (r && r.usd > 0) out.push(r);
      }
      out.push(...(after.all(aid, coin, fromT) as Row[]));
    }
    return out.sort((a, b) => a.t - b.t);
  }

  /**
   * Every position whose liquidation level stood in [lo, hi) at time `t` on `venues`, by its
   * row in force then: the positions with any row of that coin in the range up to `t` (the cell
   * index), then each one's last row up to `t` by its key - kept when it is open, in the range
   * and on that side. Each comes with when its current run began (the row after its last close)
   * and its next row after `t` (what happened next: a move, a close - null while unchanged).
   */
  liqAt(coin: string, venues: readonly number[], t: number, lo: number, hi: number, side: 1 | -1 | 0 = 0): LiqAtRow[] {
    return this.lqRead(() => this.liqAtRead(coin, venues, t, lo, hi, side), []);
  }

  private liqAtRead(coin: string, venues: readonly number[], t: number, lo: number, hi: number, side: 1 | -1 | 0): LiqAtRow[] {
    const cand = this.lq('SELECT DISTINCT aid, venue FROM liq_log WHERE coin = ? AND liq >= ? AND liq < ? AND t <= ?').all(coin, lo, hi, t) as Array<{ aid: number; venue: number }>;
    const at = this.lq(`SELECT l.aid, a.address, l.venue, l.t, l.side, l.liq, l.usd, l.sym, l.sz, l.entry, l.mark, l.iso, l.lev, l.eq, l.cash, l.read_at
      FROM liq_log l JOIN liq_addr a ON a.id = l.aid WHERE l.aid = ? AND l.coin = ? AND l.venue = ? AND l.t <= ? ORDER BY l.t DESC LIMIT 1`);
    const lastClose = this.lq('SELECT MAX(t) AS t FROM liq_log WHERE aid = ? AND coin = ? AND venue = ? AND t <= ? AND usd = 0');
    const since = this.lq('SELECT MIN(t) AS t FROM liq_log WHERE aid = ? AND coin = ? AND venue = ? AND t > ? AND t <= ?');
    const next = this.lq('SELECT t, side, liq, usd, mark FROM liq_log WHERE aid = ? AND coin = ? AND venue = ? AND t > ? ORDER BY t LIMIT 1');
    const want = new Set(venues);
    const out: LiqAtRow[] = [];
    for (const c of cand) {
      if (want.size && !want.has(c.venue)) continue;
      const r = at.get(c.aid, coin, c.venue, t) as (Omit<LiqAtRow, 'since' | 'next'> & { read_at: number | null }) | undefined;
      if (!r || r.usd <= 0 || r.liq < lo || r.liq >= hi || (side && r.side !== side)) continue;
      const closedAt = (lastClose.get(c.aid, coin, c.venue, t) as { t: number | null }).t ?? -1;
      const first = (since.get(c.aid, coin, c.venue, closedAt, t) as { t: number | null }).t;
      const nx = next.get(c.aid, coin, c.venue, t) as LiqAtRow['next'] | undefined;
      const { read_at, ...rest } = r;
      out.push({ ...rest, readAt: read_at, since: first ?? r.t, next: nx ?? null });
    }
    return out.sort((a, b) => b.usd - a.usd);
  }

  /**
   * Rows older than `beforeT` that a later row (still older than it) replaces: what the state at
   * `beforeT` needs stays - each position's last row before it - and closes older than it go.
   */
  pruneLiqLog(beforeT: number): void {
    this.lq(`DELETE FROM liq_log WHERE t < ?1 AND EXISTS (
      SELECT 1 FROM liq_log b WHERE b.aid = liq_log.aid AND b.coin = liq_log.coin AND b.venue = liq_log.venue AND b.t > liq_log.t AND b.t < ?1)`).run(beforeT);
    this.lq('DELETE FROM liq_log WHERE t < ? AND usd = 0').run(beforeT);
  }



  /**
   * PnL read for a cohort wallet the venue's own list does not rank (Hyperliquid:
   * its portfolio, for a holder missing from the leaderboard file) - all-time and
   * the 1d / 7d / 30d windows, and when it was read.
   */
  putCohortPnl(venue: Venue, rows: ReadonlyArray<CohortPnlRow>, at: number): void {
    this.tx(() => {
      const ins = this.q('INSERT OR REPLACE INTO cohort_pnl (venue, address, pnl, pnl_1d, pnl_7d, pnl_30d, at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const r of rows) ins.run(venue, r.address, r.pnl, r.pnl1d, r.pnl7d, r.pnl30d, at);
    });
  }

  cohortPnl(venue: Venue): Map<string, CohortPnlRow & { at: number }> {
    const out = new Map<string, CohortPnlRow & { at: number }>();
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    for (const r of this.q('SELECT address, pnl, pnl_1d, pnl_7d, pnl_30d, at FROM cohort_pnl WHERE venue = ?').all(venue) as Array<Record<string, unknown>>) {
      out.set(r.address as string, { address: r.address as string, pnl: n(r.pnl), pnl1d: n(r.pnl_1d), pnl7d: n(r.pnl_7d), pnl30d: n(r.pnl_30d), at: r.at as number });
    }
    return out;
  }

  /** All-time PnL of every wallet the venue's lists gave the index. */
  /** pnlAll a page at a time, in address order after `after` (the cohort pass reads ~400k rows between breaths). */
  pnlAllPage(venue: Venue, after: string, limit: number): Array<[string, number]> {
    return (this.q("SELECT address, pnl FROM pnl_snap WHERE venue = ? AND win = 'all' AND address > ? ORDER BY address LIMIT ?").all(venue, after, limit) as Array<{ address: string; pnl: number }>)
      .map((r) => [r.address, r.pnl]);
  }

  /** accountValues a page at a time, in address order after `after`. */
  accountValuesPage(venue: Venue, after: string, limit: number): Array<[string, number]> {
    return (this.q('SELECT address, account_value FROM accounts WHERE venue = ? AND address > ? AND account_value IS NOT NULL ORDER BY address LIMIT ?').all(venue, after, limit) as Array<{ address: string; account_value: number }>)
      .map((r) => [r.address, r.account_value]);
  }

  pnlAll(venue: Venue): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of this.q("SELECT address, pnl FROM pnl_snap WHERE venue = ? AND win = 'all'").all(venue) as Array<{ address: string; pnl: number }>) out.set(r.address, r.pnl);
    return out;
  }

  accountValues(venue: Venue): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of this.q('SELECT address, account_value FROM accounts WHERE venue = ? AND account_value IS NOT NULL').all(venue) as Array<{ address: string; account_value: number }>) {
      out.set(r.address, r.account_value);
    }
    return out;
  }

  // --- stream continuity --------------------------------------------------------------

  /**
   * The stream wrote every fill of every tracked wallet from `upSince` to
   * `now` (one socket, no reconnect in between). A held range that reaches
   * into that span therefore reaches `now`: its `to_t` moves up with it, so a
   * restart later only has to re-read the downtime, not everything since the
   * last REST read. `rest_at` (the last REST read) is left alone: realised
   * PnL and closes still come only from REST rows.
   */
  advanceCoverage(venue: Venue, kinds: readonly HistoryKind[], upSince: number, now: number, onlyIndexed = false): number {
    if (this.readOnly) return 0;
    let n = 0;
    // `onlyIndexed`: the venue's prints name sub-accounts; a wallet whose indices are unknown gets none.
    // The venue is bound, not `= coverage.venue`: that made the list a correlated subquery, rebuilt from ext_index for
    // every row the UPDATE visited. On production (2026-11-13: 1,771 Lighter rows, 92k indices) it took 9-14 s every
    // 30 s on the indexer's thread - 45% of its stalled time, and behind most "indexer degraded" incidents. Bound: 47 ms.
    const sql = onlyIndexed
      ? 'UPDATE coverage SET to_t = ? WHERE venue = ? AND kind = ? AND to_t >= ? AND to_t < ? AND address IN (SELECT address FROM ext_index WHERE venue = ?)'
      : 'UPDATE coverage SET to_t = ? WHERE venue = ? AND kind = ? AND to_t >= ? AND to_t < ?';
    this.tx(() => {
      for (const kind of kinds) {
        const st = this.q(sql);
        n += Number((onlyIndexed ? st.run(now, venue, kind, upSince, now, venue) : st.run(now, venue, kind, upSince, now)).changes);
      }
    });
    return n;
  }

  /** Held ranges of a venue that stop short of `before` (to be caught up after a stream gap), most recently read first. */
  staleCoverage(venue: Venue, kind: HistoryKind, before: number, limit: number): Array<{ address: string; toT: number }> {
    return (this.q('SELECT address, to_t FROM coverage WHERE venue = ? AND kind = ? AND to_t < ? ORDER BY rest_at DESC LIMIT ?')
      .all(venue, kind, before, limit) as Array<{ address: string; to_t: number }>).map((r) => ({ address: r.address, toT: r.to_t }));
  }

  // --- per-trader figures for every surface -------------------------------------------------

  putTraderStats(rows: readonly TraderStatsRow[]): void {
    if (!rows.length || this.readOnly) return;
    const ins = this.q(
      `INSERT OR REPLACE INTO trader_stats (venue, win, address, trades, trades_exact, wins, closes, win_exact, win_from, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    this.tx(() => {
      for (const r of rows) {
        ins.run(r.venue, r.window, r.address, r.trades, r.tradesExact ? 1 : 0, r.wins, r.closes, r.winExact ? 1 : 0, r.winFrom, r.at);
      }
    });
  }

  /** Stats of these addresses on one venue and window (missing = not indexed). */
  traderStats(venue: Venue, window: BoardWindow, addresses: readonly string[]): Map<string, TraderStatsRow> {
    const out = new Map<string, TraderStatsRow>();
    const get = this.q('SELECT trades, trades_exact, wins, closes, win_exact, win_from, at FROM trader_stats WHERE venue = ? AND win = ? AND address = ?');
    for (const address of new Set(addresses)) {
      const r = get.get(venue, window, address) as Record<string, unknown> | undefined;
      if (!r) continue;
      out.set(address, {
        venue, window, address,
        trades: num(r.trades), tradesExact: r.trades_exact === 1,
        wins: Number(r.wins) || 0, closes: Number(r.closes) || 0,
        winExact: r.win_exact === 1, winFrom: num(r.win_from), at: Number(r.at) || 0,
      });
    }
    return out;
  }

  pruneTraderStats(beforeAt: number): void {
    this.q('DELETE FROM trader_stats WHERE at < ?').run(beforeAt);
  }

  // --- board rank snapshots ---------------------------------------------------------------

  /** Keep a board's ranks as of `t` (one snapshot per hour; older than `keepFrom` go). */
  snapshotBoardRanks(key: { venue: Venue; window: BoardWindow; side: Side; filter: BoardFilter }, t: number, ranks: ReadonlyArray<{ address: string; rank: number }>, keepFrom: number): void {
    const { venue, window, side, filter } = key;
    this.tx(() => {
      this.q('DELETE FROM board_rank WHERE venue = ? AND win = ? AND side = ? AND filter = ? AND (t = ? OR t < ?)').run(venue, window, side, filter, t, keepFrom);
      const ins = this.q('INSERT OR REPLACE INTO board_rank (venue, win, side, filter, t, address, rank) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const r of ranks) ins.run(venue, window, side, filter, t, r.address, r.rank);
    });
  }

  /** The newest snapshot taken at or before `atOrBefore`, else null. */
  boardRanksAt(key: { venue: Venue; window: BoardWindow; side: Side; filter: BoardFilter }, atOrBefore: number): { t: number; ranks: Map<string, number> } | null {
    const { venue, window, side, filter } = key;
    const r = this.q('SELECT MAX(t) AS t FROM board_rank WHERE venue = ? AND win = ? AND side = ? AND filter = ? AND t <= ?')
      .get(venue, window, side, filter, atOrBefore) as { t: number | null } | undefined;
    if (r?.t == null) return null;
    const rows = this.q('SELECT address, rank FROM board_rank WHERE venue = ? AND win = ? AND side = ? AND filter = ? AND t = ?')
      .all(venue, window, side, filter, r.t) as Array<{ address: string; rank: number }>;
    return { t: r.t, ranks: new Map(rows.map((x) => [x.address, x.rank])) };
  }

  /** The oldest snapshot of a board, if any. */
  boardRanksFirst(key: { venue: Venue; window: BoardWindow; side: Side; filter: BoardFilter }): number | null {
    const { venue, window, side, filter } = key;
    const r = this.q('SELECT MIN(t) AS t FROM board_rank WHERE venue = ? AND win = ? AND side = ? AND filter = ?')
      .get(venue, window, side, filter) as { t: number | null } | undefined;
    return r?.t ?? null;
  }

  // --- wallets a venue's rank lookup does not know ----------------------------------------------

  /** SoDEX answered "not ranked" for this wallet and window at `at` (kept across restarts). */
  putUnranked(venue: Venue, window: BoardWindow, address: string, at: number): void {
    if (this.readOnly) return;
    this.q('INSERT OR REPLACE INTO unranked (venue, win, address, at) VALUES (?, ?, ?, ?)').run(venue, window, address, at);
  }

  /** Every "not ranked" answer since `sinceAt`, as `window|address` -> when. Older ones are dropped. */
  unrankedSince(venue: Venue, sinceAt: number): Map<string, number> {
    if (!this.readOnly) this.q('DELETE FROM unranked WHERE venue = ? AND at < ?').run(venue, sinceAt);
    const rows = this.q('SELECT win, address, at FROM unranked WHERE venue = ? AND at >= ?').all(venue, sinceAt) as Array<{ win: string; address: string; at: number }>;
    return new Map(rows.map((r) => [`${r.win}|${r.address}`, r.at]));
  }

  // --- sub-account indices (venues whose stream names accounts by index) ----------------------

  putExtIndex(venue: Venue, rows: ReadonlyArray<{ idx: string; address: string }>): void {
    if (!rows.length || this.readOnly) return;
    const ins = this.q('INSERT OR REPLACE INTO ext_index (venue, idx, address) VALUES (?, ?, ?)');
    this.tx(() => {
      for (const r of rows) ins.run(venue, r.idx, r.address);
    });
  }

  extIndex(venue: Venue): Map<string, string> {
    return new Map((this.q('SELECT idx, address FROM ext_index WHERE venue = ?').all(venue) as Array<{ idx: string; address: string }>).map((r) => [r.idx, r.address]));
  }

  // --- boards -------------------------------------------------------------------

  /** When the newest board was written (null: none). What a reader can judge the boards by, whatever the writer's process did. */
  newestBoardAt(): number | null {
    const r = this.q('SELECT MAX(updated_at) AS t FROM board_meta').get() as { t: number | null } | undefined;
    return typeof r?.t === 'number' ? r.t : null;
  }

  writeBoard(meta: BoardMeta, rows: readonly BoardRow[]): void {
    this.tx(() => {
      this.q('DELETE FROM boards WHERE venue = ? AND win = ? AND side = ? AND filter = ?').run(meta.venue, meta.window, meta.side, meta.filter);
      const ins = this.q(
        `INSERT INTO boards (venue, win, side, filter, rank, address, label, account_id, pnl, volume, trades,
           trades_capped, win_rate, account_value, assets, win_exact, win_closes, win_from, rank_change)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const r of rows) {
        ins.run(
          meta.venue, meta.window, meta.side, meta.filter, r.rank, r.address, r.label, r.accountId, r.pnl, r.volume, r.trades,
          r.tradesCapped ? 1 : 0, r.winRate, r.accountValue, JSON.stringify(r.assets),
          r.winExact == null ? null : r.winExact ? 1 : 0, r.winCloses ?? null, r.winFrom ?? null, r.rankChange ?? null,
        );
      }
      this.q(
        `INSERT INTO board_meta (venue, win, side, filter, updated_at, source_at, complete, pending, scanned, note, rank_since)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (venue, win, side, filter) DO UPDATE SET updated_at = excluded.updated_at,
           source_at = excluded.source_at, complete = excluded.complete, pending = excluded.pending,
           scanned = excluded.scanned, note = excluded.note, rank_since = excluded.rank_since`,
      ).run(
        meta.venue, meta.window, meta.side, meta.filter, meta.updatedAt, meta.sourceAt, meta.complete ? 1 : 0,
        meta.pending, meta.scanned, meta.note, meta.rankSince ?? null,
      );
    });
  }

  /**
   * A board's meta row alone (no rows): what a netted page shows of each board, and what tells a reader whether the board
   * it kept is still the one written (writeBoard replaces both in one transaction and sets a new updated_at).
   */
  readBoardMeta(venue: Venue, window: BoardWindow, side: Side, filter: BoardFilter): BoardMeta | null {
    const m = this.q('SELECT * FROM board_meta WHERE venue = ? AND win = ? AND side = ? AND filter = ?').get(venue, window, side, filter) as
      | Record<string, unknown>
      | undefined;
    if (!m) return null;
    return {
      venue,
      window,
      side,
      filter,
      updatedAt: m.updated_at as number,
      sourceAt: m.source_at as number,
      complete: m.complete === 1,
      pending: m.pending as number,
      scanned: m.scanned as number,
      note: typeof m.note === 'string' ? m.note : null,
      rankSince: num(m.rank_since),
    };
  }

  readBoard(venue: Venue, window: BoardWindow, side: Side, filter: BoardFilter): { meta: BoardMeta; rows: BoardRow[] } | null {
    const meta = this.readBoardMeta(venue, window, side, filter);
    if (!meta) return null;
    const rows = (this.q(
      'SELECT * FROM boards WHERE venue = ? AND win = ? AND side = ? AND filter = ? ORDER BY rank',
    ).all(venue, window, side, filter) as Array<Record<string, unknown>>).map((r): BoardRow => {
      let assets: string[] = [];
      try {
        const a = JSON.parse(String(r.assets ?? '[]'));
        if (Array.isArray(a)) assets = a.filter((s): s is string => typeof s === 'string');
      } catch { /* a corrupt cell reads as no assets */ }
      return {
        rank: r.rank as number,
        venue,
        address: r.address as string,
        label: typeof r.label === 'string' ? r.label : null,
        accountId: num(r.account_id),
        pnl: r.pnl as number,
        volume: num(r.volume),
        trades: num(r.trades),
        tradesCapped: r.trades_capped === 1,
        winRate: num(r.win_rate),
        winExact: r.win_exact === 1,
        winCloses: num(r.win_closes),
        winFrom: num(r.win_from),
        rankChange: num(r.rank_change),
        accountValue: num(r.account_value),
        assets,
      };
    });
    return { meta, rows };
  }

  // --- rows a stop did not write (engine.ts spillUnwritten / replaySpill) --------------------------
  //
  // A stop wrote its whole write backlog into the fills a slice at a time, and that was the stop's minutes. Now the rows go
  // here in one transaction of appends (no page of the big tables is touched), and the next start writes them first, each
  // part leaving this table in the transaction that writes it: written once, whatever stops or crashes in between. Made
  // by the writer when first needed, not in SCHEMA: a reader's schemaReady must not wait for it.

  private spillTable(): void {
    if (this.spillMade) return;
    this.writing(() => this.db.exec('CREATE TABLE IF NOT EXISTS write_spill (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, rows TEXT NOT NULL)'));
    this.spillMade = true;
  }
  private spillMade = false;

  /** Parts of rows, in the order they were to be written, in one transaction. */
  spillWrites(parts: ReadonlyArray<{ kind: 'fills'; rows: readonly FillRow[] } | { kind: 'activity'; rows: ReadonlyArray<{ venue: Venue; acct: string; hour: number; trades: number; volume: number }> }>): number[] {
    const ids: number[] = [];
    if (!parts.length) return ids;
    this.spillTable();
    const ins = this.q('INSERT INTO write_spill (kind, rows) VALUES (?, ?)');
    this.tx(() => {
      for (const p of parts) if (p.rows.length) ids.push(Number(ins.run(p.kind, JSON.stringify(p.rows)).lastInsertRowid));
    });
    return ids;
  }

  /** The next spilled parts after `afterId`, oldest first: read a few at a time (the ids of a 200,000-part spill alone took 72 s). */
  spillBatch(afterId: number, limit: number): Array<{ id: number; kind: string; rows: unknown[] }> {
    this.spillTable();
    return (this.q('SELECT id, kind, rows FROM write_spill WHERE id > ? ORDER BY id LIMIT ?').all(afterId, limit) as Array<{ id: number; kind: string; rows: string }>)
      .map((r) => ({ id: Number(r.id), kind: r.kind, rows: JSON.parse(r.rows) as unknown[] }));
  }

  /** Parts read by spillBatch through the writer thread, their pages warmed first; each part goes with its rows. */
  async replayBatch(parts: ReadonlyArray<{ id: number; kind: string; rows: unknown[] }>): Promise<void> {
    await this.warmFills(parts.flatMap((p) => (p.kind === 'fills' ? (p.rows as FillRow[]) : [])));
    await this.warmActivity(parts.flatMap((p) => (p.kind === 'activity' ? (p.rows as Array<{ venue: Venue; acct: string; hour: number }>) : [])));
    await Promise.all(parts.map((p): Promise<unknown> => {
      if (!this.hasWriter) return Promise.reject(new WriterStopped());
      if (!this.writer?.on) { this.replaySpill(p.id); return Promise.resolve(); }
      if (p.kind === 'activity') return this.writer.send({ kind: 'activity', rows: p.rows as ActivityWire[], spillId: p.id }, p.rows.length, { replay: true });
      if (p.kind !== 'fills') return Promise.reject(new Error(`write_spill ${p.id}: unknown kind ${p.kind}`));
      const derived: number[] = [];
      return this.sendFills(this.takeFills(p.rows as FillRow[], derived), derived, p.id);
    }));
  }

  /** The spilled parts' ids, oldest first. Their rows are not read: counting them parses the whole backlog's JSON. */
  spilledIds(): number[] {
    this.spillTable();
    return (this.q('SELECT id FROM write_spill ORDER BY id').all() as Array<{ id: number }>).map((r) => r.id);
  }

  /** The spilled parts, oldest first: each part's id and how many rows it holds. */
  spilledWrites(): Array<{ id: number; rows: number }> {
    this.spillTable();
    return (this.q("SELECT id, json_array_length(rows) AS n FROM write_spill ORDER BY id").all() as Array<{ id: number; n: number }>).map((r) => ({ id: r.id, rows: r.n }));
  }

  /** Write one spilled part and remove it, in one transaction. A part already gone (written before) does nothing. */
  replaySpill(id: number): void {
    const r = this.q('SELECT kind, rows FROM write_spill WHERE id = ?').get(id) as { kind: string; rows: string } | undefined;
    if (!r) return;
    const rows = JSON.parse(r.rows) as unknown[];
    this.tx(() => {
      if (r.kind === 'fills') this.putFills(rows as FillRow[]);
      else if (r.kind === 'activity') this.addActivity(rows as Array<{ venue: Venue; acct: string; hour: number; trades: number; volume: number }>);
      else throw new Error(`write_spill ${id}: unknown kind ${r.kind}`);
      this.q('DELETE FROM write_spill WHERE id = ?').run(id);
    });
  }

  /**
   * replaySpill through the writer thread: the part's rows and its removal in one transaction there, as here. A stop before
   * that leaves the part in the spill (it is not spilled again). With the thread off, replaySpill now.
   */
  async replaySpillAsync(id: number): Promise<void> {
    if (!this.writer?.on) return this.replaySpill(id);
    const r = this.q('SELECT kind, rows FROM write_spill WHERE id = ?').get(id) as { kind: string; rows: string } | undefined;
    if (!r) return;
    const rows = JSON.parse(r.rows) as unknown[];
    if (r.kind === 'fills') {
      const derived: number[] = [];
      // Every row refused (all late, say): the part still goes, in the thread's transaction with no row.
      await this.sendFills(this.takeFills(rows as FillRow[], derived), derived, id);
    } else if (r.kind === 'activity') {
      await this.writer.send({ kind: 'activity', rows: rows as ActivityWire[], spillId: id }, rows.length, { replay: true });
    } else {
      throw new Error(`write_spill ${id}: unknown kind ${r.kind}`);
    }
  }

  /** Board rows for an address across every board (a trader's standing). */
  boardsOf(venue: Venue, address: string): Array<{ window: BoardWindow; side: Side; filter: BoardFilter; rank: number }> {
    return this.q('SELECT win AS "window", side, filter, rank FROM boards WHERE venue = ? AND address = ?').all(venue, address) as Array<{
      window: BoardWindow;
      side: Side;
      filter: BoardFilter;
      rank: number;
    }>;
  }
}
