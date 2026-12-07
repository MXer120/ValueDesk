/**
 * Engine orders counted on a later proven one (store.ts trustCandidates / commitTrusted, verifier trustStep).
 * Production 2026-12-07: the explorer answers one order per call at 3 a minute (~4,300 a day); two bot wallets placed
 * ~7,000 engine orders a day. 0xe941 had 5,242 in 24 h with none counted, EDDIE a backlog from 12-05 05:31 that froze
 * his Referrals "Updated" stamp at 2 days.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BuilderStore } from '../src/builder/store.js';
import { OrderState } from '../src/builder/counting.js';

const B = 234812;
const A1 = '0x' + '1'.repeat(40);
const A2 = '0x' + '2'.repeat(40);
const DAY = 86_400_000;
const T0 = 20_000 * DAY;

function put(s: BuilderStore, address: string, id: number, cl: string | null, t: number, state: number, o: { tries?: number; paid?: number; engine?: 'perps' | 'spot'; rate?: number } = {}): void {
  s.db.prepare(
    `INSERT INTO orders (builder, address, engine, order_key, order_id, symbol, cl, t, last_t, state, paid_micro, rate, counted_micro, tries, next_at)
     VALUES (?, ?, ?, ?, ?, 'BTC-USD', ?, ?, ?, ?, ?, ?, 0, ?, 0)`,
  ).run(B, address, o.engine ?? 'perps', `BTC-USD:${id}`, String(id), cl, t, t, state, o.paid ?? 1_000_000, o.rate ?? 2, o.tries ?? 0);
}
function store(): BuilderStore {
  const s = new BuilderStore(':memory:', { now: T0 });
  for (const [i, a] of [A1, A2].entries()) s.createWallet(B, a, 100 + i, T0, 0);
  return s;
}
/** The wallets' waiting counts, as the ledger keeps them (trustCandidates walks the wallets with any). */
function recount(s: BuilderStore): void {
  s.db.prepare(`UPDATE wallets SET open_n = (SELECT count(*) FROM orders o WHERE o.builder = wallets.builder AND o.address = wallets.address AND o.state IN (${OrderState.pending}, ${OrderState.check}))`).run();
}
const ids = (s: BuilderStore, before = T0 + DAY, clean = T0 - 30 * DAY) => { recount(s); return s.trustCandidates(B, before, clean, 100).map((c) => c.row.orderId).sort(); };

test('an engine order counts on a later one the explorer proved ours - not a newer one, not a site order, not a stranger', () => {
  const s = store();
  put(s, A1, 1, 'va-old', T0 + 1_000, OrderState.pending);
  put(s, A1, 2, 'vdc-old', T0 + 2_000, OrderState.pending);
  put(s, A1, 3, 'va-proven', T0 + 3_000, OrderState.counted, { tries: 1 });
  put(s, A1, 4, 'va-newer', T0 + 4_000, OrderState.pending); // after the proof: waits for the explorer
  put(s, A1, 5, 'vs-ticket', T0 + 500, OrderState.pending); // a site order: always looked up
  put(s, A1, 6, null, T0 + 600, OrderState.pending); // another builder's, maybe
  put(s, A1, 7, 'va-spot', T0 + 700, OrderState.pending, { engine: 'spot' }); // no spot order proven
  put(s, A2, 8, 'va-a2', T0 + 1_000, OrderState.pending); // A2 has no proven order
  put(s, A2, 9, 'va-a2-trusted', T0 + 2_000, OrderState.counted, { tries: 0 }); // counted on trust is no proof
  assert.deepEqual(ids(s), ['1', '2']);
  // Too young (the explorer gets the newest first): not yet.
  assert.deepEqual(ids(s, T0 + 1_500), ['1']);
});

test('an engine order the explorer found not ours stops it for its wallet, for the clean window', () => {
  const s = store();
  put(s, A1, 1, 'va-old', T0 + 1_000, OrderState.pending);
  put(s, A1, 2, 'va-proven', T0 + 3_000, OrderState.counted, { tries: 1 });
  put(s, A1, 3, 'va-spoof', T0 + 2_000, OrderState.other, { tries: 1 });
  assert.deepEqual(ids(s), []);
  put(s, A2, 4, 'va-old', T0 + 1_000, OrderState.pending);
  put(s, A2, 5, 'va-proven', T0 + 3_000, OrderState.counted, { tries: 1 });
  put(s, A2, 6, 'va-low', T0 + 2_000, OrderState.underpaid, { tries: 1 });
  assert.deepEqual(ids(s), []);
  // Older than the window: it no longer holds the wallet back.
  assert.deepEqual(ids(s, T0 + DAY, T0 + 2_500), ['1', '4']);
});

test('committing trusted orders counts their paid volume once, on their day, and leaves the lookup turns alone', () => {
  const s = store();
  put(s, A1, 1, 'va-old', T0 + 1_000, OrderState.pending, { paid: 5_000_000 });
  put(s, A1, 2, 'va-old2', T0 + DAY + 1_000, OrderState.pending, { paid: 7_000_000 });
  put(s, A1, 3, 'va-proven', T0 + 2 * DAY, OrderState.counted, { tries: 1 });
  s.db.prepare('UPDATE wallets SET open_n = 2, looked_at = 123, misses = 4 WHERE builder = ? AND address = ?').run(B, A1);
  const found = s.trustCandidates(B, T0 + 3 * DAY, 0, 100);
  const w = found[0]!.wallet;
  assert.equal(s.commitTrusted(B, A1, w.createdAt, 'perps', found.map((f) => f.row)), 12_000_000);
  const after = s.wallet(B, A1)!;
  assert.equal(after.perpsMicro, 12_000_000);
  assert.equal(after.openN, 0);
  assert.deepEqual([after.lookedAt, after.misses], [123, 4]);
  const rows = s.db.prepare(`SELECT order_id, state, tries, counted_micro FROM orders WHERE builder = ? AND address = ? AND order_id IN ('1', '2') ORDER BY order_id`).all(B, A1) as Array<{ state: number; tries: number; counted_micro: number }>;
  assert.deepEqual(rows.map((r) => [r.state, Number(r.tries), Number(r.counted_micro)]), [[OrderState.counted, 0, 5_000_000], [OrderState.counted, 0, 7_000_000]]);
  assert.equal(s.windowMicro(B, A1, Math.floor(T0 / DAY)).perps, 12_000_000);
  assert.equal(s.windowMicro(B, A1, Math.floor(T0 / DAY) + 1).perps, 7_000_000);
  // Nothing left: a second run finds nothing, and the oldest waiting order no longer holds "counted up to" back.
  assert.deepEqual(s.trustCandidates(B, T0 + 3 * DAY, 0, 100), []);
  // A wallet re-created since (another generation): nothing is written.
  assert.equal(s.commitTrusted(B, A1, w.createdAt + 1, 'perps', found.map((f) => f.row)), 0);
});
