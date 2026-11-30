# Data API + indexer: every incident so far, and the plan to stop them

Written 2026-11-09 from production's own record: status.db (one probe sample per minute since 2026-10-26 21:25), the
indexer journal since 2026-10-26, the status notices, git history and the stability notes. Numbers are measured unless
marked *(inferred)*.

## 1. What happened (2026-10-26 to 2026-11-08)

**Data API:** 8 outages, **22 down minutes** in all, all between 11-05 and 11-08. Every one was synchronous work on the API
thread:
- a 64.6 MB liquidation history parse;
- liqHistMeta disk reads;
- the copy-fills warmer reading SQLite;
- an 11 s garbage-collection pause from the cohort heap.

Each was moved to a worker thread (v0.2.189, 191, 194/195, 196). There has been no API outage since v0.2.196.

**Indexer:** ~260 degraded or down episodes, ~3,300 bad minutes. Each episode was matched to its cause from the journal
(`/tmp/attr.cjs` on server 1).

| Cause class | Since 10-26 | Since 11-05 | What it is |
|---|---|---|---|
| Restart / ship window | 63 episodes, 855 down + 1,468 degraded min | 29 episodes, 39 down + 326 degraded min | Every indexer release or restart: a 6-17 min stop (final checkpoint, held rows), a start-up that replays the spill, and a first build of 15-90 min. **The largest class by far.** |
| Boards not rebuilt for over an hour | 36 episodes, 395 min | 13 episodes, 115 min | The build gets too little of the one thread (it is starved, not heavy: its own reads are 5-8% of a profile). |
| Stream drop | 127 episodes, 293 min | 19 episodes, 36 min | Mostly short. The Lighter/SoDEX compression and false-silence causes were fixed in v0.2.86, 159 and 174. What is left is mostly the venues *(inferred)*. |
| Thread stall (lag / stale status) | 13 episodes, 68 min | 10 episodes, 54 min | 10-413 s holds of the only thread: SQLite writes, the backup's read transaction, GC. Stalls were only logged from 11-05, so this class is under-counted before that. |
| Unattributed | 19 episodes, 223 min | 0 | All before 11-01, when the indexer logged far less. |

The full table of 23 incidents with root causes, fixes and whether each fix held is in the agent report kept in the
session. The classes, with how many incidents each covers:

1. Main-thread saturation by SQLite writes: 8 incidents, **open**.
2. Synchronous work on the API thread: 5 incidents, fixed per route.
3. Board build starved: 4 incidents, **open**.
4. Backup's long read transaction / WAL growth: 3 incidents, **open**. The backup is off.
5. Socket compression and silence: 4 incidents, fixed.
6. Restart and ship windows: 3 incidents plus every release, **open**.
7. GC / heap: 1 incident. Fixed for cohorts; the heatmap is still on the main thread.
8. Lanes starved: 2 incidents, **open**. The HL wallet lane's held-end p50 is about 3 h.
9. The 160 s disk-level stall at 11-08 16:36: unexplained.

## 2. Tonight (11-08 22:09) and why it is the same disease

- **What the system recorded:**
  - The incident: boards over an hour old, HL lane making no progress, indexer behind.
  - When it was stopped at 22:46, the indexer had **883,699 stream rows waiting to be written** (spilled on stop, nothing lost).
  - A board build had been running for **87 min**.
  - One liquidation-history step took **54 min**, against a 15-minute cadence.
- **CPU profile (V8, 60 s, 23:03):** the thread is **idle 0.3% of the time**.
  - Fill inserts: 39.6%.
  - Cohort live repricing: 29.5%.
  - Day sums: 8%.
  - Everything else shares the rest.
- **Native profile (perf, 30 s):**
  - The SQLite time is spread over B-tree seeks, page-cache fetches, WAL checksums and kernel page copies.
  - The JavaScript side is dominated by Map/Set lookups on string keys built per row.
- **Ruled out:** disk (1% IO wait, nothing waiting to be written out), the WAL (stable at 1 GB, checkpoints working) and
  the backup (off).
- **After the restart:**
  - The backlog drained from 12,133 batches to about 1,700, then levelled off. At 23:04-23:05 it was **flat (2,616 → 2,657)**.
  - **Writes only just keep up with incoming trades, with no room to spare.**
  - Incoming at 23:09-23:10: ~227 trades/s in the flow recorder and ~420 prints/s applied to cohorts.

**Root cause:** one Node thread does everything:
- ingest from 6 venues;
- every SQLite write into a 50 GB file;
- cohort repricing for ~560k books;
- the liquidation steps;
- board builds;
- day sums.

That thread has been at ~100% since the cohorts and the new venues were added. Every fix so far took a slice off it, and
the next feature or busy hour used that slice up again. Load near 100% means queues grow without bound: a busy hour
leaves backlog behind, the backlog makes builds and liquidation steps late, and the status page goes degraded. The
restart class is the same thing seen at release time: one process holds the only writer, the only streams and all the
state, so replacing it always means a gap.

## 3. Can 100% be guaranteed?

Honestly, no system can promise 100% in advance. The server, Contabo's network or a venue can fail. What can be
promised and proved:

- **(a) No failure caused by our own load or our own releases.** Every class above gets an engineering fix and a test
  that reproduces it, failing today and passing after.
- **(b) Headroom.** At the peak hour every thread runs at **50% or less**, so a 2x spike is absorbed, not queued.
- **(c) Survival of the things we cannot control.** A second indexer on the second server, so one machine, process or
  network path failing costs no minutes.
- **(d) Freshness measured and published per dataset**, so "as recent as planned" is a number on the status page, not
  a feeling.

## 4. The plan

### Step 1: separate the work onto threads and processes (fixes classes 1, 3, 7, 8)

The machine has 12 cores; the indexer uses about 1.5.

| Unit | Owns | Talks via |
|---|---|---|
| **Writer** (worker thread, the only SQLite write connection) | All inserts: fills, activity, liq_log, cohort books and flows, day sums, coverage | Rows batched from the ingest thread; it writes them in key order, **2,000 rows per transaction**. Measured on 11-05: 2,000-row batches take p50 198 ms (≈0.1 ms a row). Today's 50-row transactions cost 1-8 ms a row on production. |
| **Ingest** (main thread) | Sockets of all venues, parsing, the flow recorder, publishing status | Holds no SQLite write. A turn of its event loop is bounded at 50 ms. |
| **Cohort + heatmap engine** (worker; board #79) | Live repricing, liquidation steps, cohort snapshots | Gets prints from ingest and sends rows to the writer. |
| **Board builder** (worker, read-only connection) | Board builds, sweeps, day-sum scans | Reads its own snapshot and sends results to the writer. It is never starved by ingest again. |
| **HL / SoDEX lanes** (fetch thread, already exists) | REST catch-up | Rows to the writer. |

The day-sum version maps (`dayVersion`, `liveDays`, `frozenDay`) move into the writer, since they are written with
the rows. That removes the per-row string-key Map work from the ingest thread.

### Step 2: releases without a gap (fixes class 6, the largest)

- **Handover:**
  1. The new indexer process starts while the old one runs.
  2. It opens its sockets and buffers prints in memory.
  3. It takes over the writer role through a lock file.
  4. The old process stops writing, flushes, hands over its held rows and in-flight state (the spill format exists already), and exits.
  5. The gap in prints is 0, because both were connected during the handover.
- **No full checkpoint on stop.** Its 4-12 min is the bulk of the stop time. The next process continues the WAL.
- **Restart only what changed:** this already exists in ship.sh. In addition, API-only releases never touch the indexer.
- **ship.sh gate:** after an indexer release, watch the write backlog and loop lag for 10 min. Roll back automatically
  if the backlog grows for 3 minutes in a row. This is the same idea as the API freeze gate.

### Step 3: backup without a long read (fixes class 4)

- Continuous WAL shipping to object storage with **Litestream** (or the same idea in our own code). The WAL is read in
  small pieces, so no read transaction is held, the WAL does not grow and the page cache stays warm.
- A full snapshot once a week from the replica, never from the live file.
- Restore drill monthly: restore into a scratch directory and compare row counts and checksums.

### Step 4: a second indexer on server 2 (fixes the uncontrollable part of class 5, plus machine loss)

- Server 2 runs a read-only replica of the index (from Litestream), or its own indexer on the same streams.
- The API fails over in under 60 s if server 1's index status is stale. This needs Contabo resources for a second
  50 GB copy: cost to confirm with you.

### Step 5: freshness targets, checked every minute (proof of "the pace we planned")

| Dataset | Target (99.9% of minutes) | Today (measured) |
|---|---|---|
| Liquidation heatmap, now | ≤ 60 s old | Stalls up to minutes on bad days |
| Heatmap history step | Every 15 min, written within 2 min of the step | Up to 54 min (tonight) |
| Cohorts | ≤ 5 min | Plan pass up to 68 s; record behind under load |
| Trade flow / who traded | ≤ 60 s behind the venue | Stream rows up to 19 min late on 11-05; 884k rows behind tonight |
| Boards | ≤ 15 min | 1-90 min |
| HL wallet lane, held-end p50 | ≤ 30 min | ~3 h |
| Write backlog | ≤ 10 s of input | 884k rows tonight |

Each target becomes:
- a probe on the status page;
- an alert at 50% of its budget, before users see anything;
- a line in the daily report.

Completeness is checked hourly against the venue's REST API (sodexCatchup does this for SoDEX already) and published
per venue as a percentage.

### Step 6: proof before "done"

Each item is shipped only with its test, and the whole is declared done only after the soak.

1. **Replay load test** (CI and beta):
   - Input: tonight's 883,699-row spill plus one recorded peak hour of raw stream frames, replayed at 3x real time.
   - Pass: the backlog never exceeds 10 s of input, every thread is idle at least 50%, and the board build and the
     liquidation step stay within their cadence.
   - It fails on today's code; that is the point.
2. **Release drill:** 10 indexer releases in a peak hour on beta, then 3 on production. Pass: 0 degraded minutes in
   status.db and 0 missing prints in the completeness check.
3. **Backup drill:** a backup during the peak hour. Pass: no stall over 1 s and the WAL under 300 MB.
4. **Chaos drill:**
   - kill -9 the indexer;
   - cut each venue's socket;
   - block server 1's network for 2 min.

   Pass: recovery within 60 s and no data gap. If the second indexer exists: 0 bad minutes.
5. **Soak:** 7 days in a row with 0 degraded and 0 down minutes in status.db and every freshness target met. status.db
   is the evidence; it is kept and exported with the backup.

### Order and size

| # | Work | Size *(inferred)* | Removes |
|---|---|---|---|
| 1 | Writer thread + big batches + replay test | 2-3 days | Tonight's failure, most stalls, the backlog |
| 2 | Board builder and cohort/heatmap into workers (#79) | 2-3 days | Starved builds, 54-min liquidation steps, GC |
| 3 | Handover releases + backlog gate | 2 days | ~70% of all bad minutes so far |
| 4 | Litestream backup + restore drill | 1 day | Backup stalls; the backup alert |
| 5 | Freshness probes + completeness % | 1 day | Proof on the status page |
| 6 | Second indexer / replica on server 2 | 2 days + hosting | Machine and network loss |
| 7 | 7-day soak | 7 days | Evidence |

Until step 1 ships, the stopgap is to restart the indexer when its backlog exceeds 30 min. Production data is held
through a restart (spill), but each restart costs about 25 min degraded.
