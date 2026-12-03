/**
 * The pages a bulk write will touch, read from disk by many threads just before it (2026-11-25).
 *
 * SQLite reads a page at a time. On production's disk that is 270 reads a second (1.5 ms p50, 12 ms p95), and 16 reads at
 * once give 1,901, 64 give 4,664 (measured 2026-11-25 with O_DIRECT on the liquidation file). Every fill, activity and
 * liquidation row lands on two to four cold pages of files larger than memory, so the writer wrote 82 stream rows a second
 * while 240 came in: 9.9M rows waited in memory, a liquidation step took 14 min, and the process ended out of heap
 * (2026-11-24 17:00), those rows with it. Here the same key lookups run first, side by side, on read-only connections: the
 * pages are in the OS's cache when the one writing thread gets there. Nothing is decided from them and they hold no lock;
 * a lookup that fails or takes too long is only a page the writer reads itself.
 *
 * Warm lookups read the files as `immutable` (2026-11-30): no lock and no WAL snapshot. Measured that day, the index's WAL
 * read slots were held 99% of the time (one stretch 30.7 s), all by the indexer's process, so the WAL never started over
 * (2-9 GB, every read looking through it) and walguard's TRUNCATE held the write lock 15-40 s (the 14:30 incident).
 * Sixteen threads reading without a pause were the steady readers. A warm lookup only brings the file's pages into the
 * OS cache, so the main file's pages are what it wants anyway (a page's newer copy in the WAL is recent, so cached), and
 * a page caught mid-checkpoint is at worst an error counted in `bad`. The `scan` (store.dropStreamRowsAsync decides from
 * its ids) keeps a normal reader with its snapshot.
 */
import { Worker } from 'node:worker_threads';

/** VALUESCAN_WARM_THREADS, 0 = off; off in the tests unless set. */
export const warmThreads = (): number => {
  const d = process.env.NODE_TEST_CONTEXT ? 0 : 16;
  const n = Number(process.env.VALUESCAN_WARM_THREADS ?? d);
  return Number.isFinite(n) ? Math.max(0, Math.min(64, Math.floor(n))) : d;
};
/** A warm-up never holds a write longer than this. */
export const WARM_MAX_MS = 20_000;
/** Keys per message: small, so the threads share the work evenly. */
const CHUNK = 64;

/** venue, address, id, t */
export type WarmFill = [string, string, string, number];
/** venue, acct, hour */
export type WarmActivity = [string, string, number];
/** aid, coin, venue, t, level */
export type WarmLiq = [number, string, number, number, number];
/** venue, address */
export type WarmBook = readonly [string, string];
/** venue, address, after t, after id, to t, ids at most */
export type ScanAsk = [string, string, number, string, number, number];
export interface ScanAnswer { ids: string[]; next: [number, string] | null }
/** A scan may take this long (a whale's range of cold rows); then the caller reads it itself. */
export const SCAN_MAX_MS = 5 * 60_000;
export type WarmKind = 'fills' | 'activity' | 'liq' | 'wallets' | 'members' | 'books' | 'scan';

const CODE = `
const { workerData, parentPort } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');
const open = (p) => { const d = new DatabaseSync(p, { readOnly: true }); d.exec('PRAGMA cache_size = -512'); d.exec('PRAGMA busy_timeout = 2000'); return d; };
// The same file as immutable: no lock, no WAL snapshot (see the file's header). Any failure: a normal reader.
const uriOf = (p) => 'file:' + (p.startsWith('/') ? '' : '/') + p.split(String.fromCharCode(92)).join('/').replace(/[%?# ]/g, (c) => encodeURIComponent(c)) + '?immutable=1';
// Only when the main file already holds the tables its lookups use (a new file has them in its WAL alone); a small page
// cache, so pages are taken fresh from the OS for each lookup rather than kept from before a checkpoint changed them.
const openWarm = (p, table) => {
  if (workerData.immutable === false) return open(p);
  try {
    const d = new DatabaseSync(uriOf(p), { readOnly: true });
    d.exec('PRAGMA cache_size = -64');
    d.prepare('SELECT 1 FROM ' + table + ' LIMIT 0').all();
    imm = 1;
    return d;
  } catch (e) { return open(p); }
};
let imm = 0, told = false;
let db = null, ldb = null, wdb = null, wldb = null;
// Statements per connection: the same SQL runs on the scan's reader and the warm one.
const S = new Map();
const q = (d, sql) => { let m = S.get(d); if (!m) S.set(d, (m = new Map())); let s = m.get(sql); if (!s) m.set(sql, (s = d.prepare(sql))); return s; };
const RUN = {
  fills(k) {
    q(wdb, 'SELECT 1 FROM fills WHERE venue = ? AND address = ? AND id >= ? LIMIT 1').get(k[0], k[1], k[2]);
    q(wdb, 'SELECT 1 FROM fills INDEXED BY fills_t WHERE venue = ? AND address = ? AND t >= ? LIMIT 1').get(k[0], k[1], k[3]);
  },
  wallets(k) {
    q(wdb, 'SELECT to_t FROM coverage WHERE venue = ? AND address = ?').all(k[0], k[1]);
    q(wdb, 'SELECT built_at FROM fill_agg WHERE venue = ? AND address = ?').get(k[0], k[1]);
    q(wdb, 'SELECT MAX(day) FROM fill_day WHERE venue = ? AND address = ? AND frozen = 1').get(k[0], k[1]);
    q(wdb, 'SELECT 1 FROM fill_dirty WHERE venue = ? AND address = ? LIMIT 1').get(k[0], k[1]);
  },
  activity(k) {
    const d = Math.floor(k[2] / 24);
    q(wdb, 'SELECT trades FROM activity_hour WHERE venue = ? AND hour = ? AND acct = ?').get(k[0], k[2], k[1]);
    q(wdb, 'SELECT 1 FROM activity_hour INDEXED BY activity_hour_acct WHERE venue = ? AND acct = ? AND hour >= ? LIMIT 1').get(k[0], k[1], k[2]);
    q(wdb, 'SELECT trades FROM activity_day WHERE venue = ? AND day = ? AND acct = ?').get(k[0], d, k[1]);
    q(wdb, 'SELECT 1 FROM activity_day INDEXED BY activity_day_acct WHERE venue = ? AND acct = ? AND day >= ? LIMIT 1').get(k[0], k[1], d);
  },
  members(k) {
    const r = q(wdb, 'SELECT rev, at FROM cohort_member WHERE venue = ? AND address = ?').get(k[0], k[1]);
    if (r) q(wdb, 'SELECT 1 FROM cohort_member INDEXED BY cohort_member_rev WHERE venue = ? AND rev >= ? LIMIT 1').get(k[0], r.rev);
  },
  books(k) {
    const r = q(wdb, 'SELECT rev, at FROM cohort_book WHERE venue = ? AND address = ?').get(k[0], k[1]);
    if (r) q(wdb, 'SELECT 1 FROM cohort_book INDEXED BY cohort_book_rev WHERE venue = ? AND rev >= ? LIMIT 1').get(k[0], r.rev);
  },
  liq(k) {
    q(wldb, 'SELECT 1 FROM liq_log WHERE aid = ? AND coin = ? AND venue = ? AND t >= ? LIMIT 1').get(k[0], k[1], k[2], k[3]);
    q(wldb, 'SELECT 1 FROM liq_log INDEXED BY liq_log_cell WHERE coin = ? AND liq = ? AND t >= ? LIMIT 1').get(k[1], k[4], k[3]);
    q(wldb, 'SELECT 1 FROM liq_cur WHERE aid = ? AND coin = ? AND venue = ?').get(k[0], k[1], k[2]);
  },
};
// The ids of a wallet's stream rows in a range (store.dropStreamRowsAsync), up to max of them, and where to go on (null: all).
function scan(k) {
  const ids = [];
  let t = k[2], id = k[3];
  for (;;) {
    const rows = q(db, 'SELECT id, t, src FROM fills WHERE venue = ? AND address = ? AND (t, id) > (?, ?) AND t <= ? ORDER BY t, id LIMIT 500').all(k[0], k[1], t, id, k[4]);
    for (const r of rows) if (r.src === 0) ids.push(r.id);
    if (rows.length < 500) return { ids, next: null };
    t = rows[499].t; id = rows[499].id;
    if (ids.length >= k[5]) return { ids, next: [t, id] };
  }
}
parentPort.on('message', (m) => {
  let bad = 0;
  if (m.kind === 'scan') {
    let out = null;
    try {
      if (!db) { db = open(workerData.path); ldb = workerData.liqPath ? open(workerData.liqPath) : db; }
      out = scan(m.keys[0]);
    } catch (e) { bad = 1; }
    parentPort.postMessage({ bad, out });
    return;
  }
  try {
    if (!wdb) { wdb = openWarm(workerData.path, 'fills'); wldb = workerData.liqPath ? openWarm(workerData.liqPath, 'liq_log') : wdb; }
    const run = RUN[m.kind];
    for (const k of m.keys) { try { run(k); } catch (e) { bad++; } }
  } catch (e) { bad = m.keys.length; }
  // Once per thread: whether its warm lookups read without a snapshot (the status: warm.immutable).
  parentPort.postMessage(told || !wdb ? { bad } : (told = true, { bad, imm }));
});
`;

type Job = { id: number; kind: WarmKind; chunks: Array<ReadonlyArray<readonly unknown[]>>; next: number; left: number; low: boolean; out: ScanAnswer | null; done: () => void };
type Slot = { w: Worker | null; job: Job | null };

/**
 * A thread takes a chunk when it is free, small jobs first (2026-11-25: handed out in turn, a liquidation step's 8,000 keys
 * stood before every wallet read's 50, up to WARM_MAX_MS each: 2 Hyperliquid reads in 10 min with 1,222 waiting). The big
 * ones (a liquidation step) have half of the threads at most, and what a timed-out job has left is not read.
 */
export class WarmPool {
  private slots: Slot[];
  private jobs: Job[] = [];
  private nextId = 1;
  private stopped = false;
  readonly state = { threads: 0, keys: 0, bad: 0, waits: 0, lastMs: 0, maxMs: 0, timeouts: 0, deaths: 0, queued: 0, immutable: 0 };

  constructor(private readonly path: string, private readonly liqPath: string | null, threads: number) {
    this.state.threads = threads;
    this.slots = Array.from({ length: threads }, () => ({ w: null, job: null }));
  }

  /** A pool that keeps dying turns itself off. */
  get on(): boolean {
    return !this.stopped && this.slots.length > 0 && this.state.deaths < 20;
  }

  /** Read these keys' pages. Resolves when they are read, or after WARM_MAX_MS; never rejects. */
  async warm(kind: WarmKind, keys: ReadonlyArray<readonly unknown[]>): Promise<void> {
    await this.run(kind, keys, WARM_MAX_MS);
  }

  /** A wallet's stream rows in a range; null: not answered (no pool, an error, SCAN_MAX_MS). */
  scan(ask: ScanAsk): Promise<ScanAnswer | null> {
    return this.run('scan', [ask], SCAN_MAX_MS);
  }

  private run(kind: WarmKind, keys: ReadonlyArray<readonly unknown[]>, maxMs: number): Promise<ScanAnswer | null> {
    if (!this.on || !keys.length) return Promise.resolve(null);
    const t0 = Date.now();
    return new Promise<ScanAnswer | null>((ok) => {
      const chunks: Job['chunks'] = [];
      for (let i = 0; i < keys.length; i += CHUNK) chunks.push(keys.slice(i, i + CHUNK));
      const job: Job = {
        id: this.nextId++, kind, chunks, next: 0, left: chunks.length, low: kind === 'liq', out: null,
        done: () => {
          const i = this.jobs.indexOf(job);
          if (i < 0) return;
          this.jobs.splice(i, 1);
          clearTimeout(timer);
          this.state.queued = this.jobs.length;
          this.state.lastMs = Date.now() - t0;
          this.state.maxMs = Math.max(this.state.maxMs, this.state.lastMs);
          ok(job.out);
        },
      };
      const timer = setTimeout(() => { this.state.timeouts++; job.done(); }, maxMs);
      this.state.waits++;
      this.state.keys += keys.length;
      this.jobs.push(job);
      this.state.queued = this.jobs.length;
      this.pump();
    });
  }

  private pump(): void {
    if (!this.on) {
      for (const j of [...this.jobs]) j.done();
      return;
    }
    const lowMax = Math.max(1, this.slots.length >> 1);
    let low = this.slots.reduce((n, s) => n + (s.job?.low ? 1 : 0), 0);
    for (const s of this.slots) {
      if (s.job) continue;
      const open = (j: Job) => j.next < j.chunks.length;
      const job = this.jobs.find((j) => !j.low && open(j)) ?? (low < lowMax ? this.jobs.find((j) => j.low && open(j)) : undefined);
      if (!job) return;
      if (job.low) low++;
      s.job = job;
      this.worker(s).postMessage({ kind: job.kind, keys: job.chunks[job.next++]! });
    }
  }

  private worker(s: Slot): Worker {
    if (s.w) return s.w;
    const w = new Worker(CODE, { eval: true, execArgv: [], workerData: { path: this.path, liqPath: this.liqPath }, resourceLimits: { maxOldGenerationSizeMb: 128 } });
    w.unref();
    s.w = w;
    const answered = (): void => {
      const j = s.job;
      s.job = null;
      if (j && --j.left <= 0) j.done();
      this.pump();
    };
    w.on('message', (m: { bad: number; out?: ScanAnswer | null; imm?: number }) => {
      this.state.bad += m.bad;
      if (m.imm) this.state.immutable += m.imm;
      if (m.out && s.job) s.job.out = m.out;
      answered();
    });
    w.on('error', () => {});
    w.on('exit', () => {
      if (s.w !== w) return;
      s.w = null;
      if (this.stopped) return;
      this.state.deaths++;
      answered();
    });
    return w;
  }

  stop(): void {
    this.stopped = true;
    for (const j of [...this.jobs]) j.done();
    const ws = this.slots.map((s) => s.w);
    this.slots = [];
    for (const w of ws) void w?.terminate();
  }
}
