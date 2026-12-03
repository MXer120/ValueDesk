/**
 * Which order the explorer is asked about next, and which rows the per-wallet cap may drop (store.ts nextLookup,
 * capOrders). Production 2026-11-29: one busy wallet (misses 0) took every lookup for ~12 h while 6,350 of the 9,061
 * waiting orders were other builders' - our own orders (client ids va-/vdc-/vds-/vs-) sat uncounted, and with them
 * the volume, fees and referral credits users see.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BuilderStore } from '../src/builder/store.js';
import { OrderState } from '../src/builder/counting.js';

const B = 234812;
const A1 = '0x' + '1'.repeat(40);
const A2 = '0x' + '2'.repeat(40);
const A3 = '0x' + '3'.repeat(40);

function put(s: BuilderStore, address: string, id: number, cl: string | null, lastT: number, state: number = OrderState.pending): void {
  s.db.prepare(
    `INSERT INTO orders (builder, address, engine, order_key, order_id, symbol, cl, t, last_t, state, next_at) VALUES (?, ?, 'perps', ?, ?, 'BTC-USD', ?, ?, ?, ?, 0)`,
  ).run(B, address, `BTC-USD:${id}`, String(id), cl, lastT, lastT, state);
}
function setWallet(s: BuilderStore, address: string, misses: number, lookedAt: number): void {
  const open = (s.db.prepare(`SELECT count(*) AS n FROM orders WHERE builder = ? AND address = ? AND state IN (${OrderState.pending}, ${OrderState.check})`).get(B, address) as { n: number }).n;
  s.db.prepare('UPDATE wallets SET misses = ?, looked_at = ?, open_n = ? WHERE builder = ? AND address = ?').run(misses, lookedAt, Number(open), B, address);
}
function store(): BuilderStore {
  const s = new BuilderStore(':memory:', { now: 1_000 });
  for (const [i, a] of [A1, A2, A3].entries()) s.createWallet(B, a, 100 + i, 1_000, 0);
  return s;
}
const look = (s: BuilderStore, now: number) => {
  const n = s.nextLookup(B, now);
  if (n) s.db.prepare('UPDATE wallets SET looked_at = ? WHERE builder = ? AND address = ?').run(now, B, n.wallet.address);
  return n ? `${n.wallet.address.slice(2, 3)}:${n.row.clOrdID ?? '-'}` : null;
};

test('our own orders go first, every wallet in turn - a busy wallet with misses 0 no longer takes every lookup', () => {
  const s = store();
  // A1: the busy one, misses 0, many waiting (others' and ours). A2 and A3: misses 9, one own order each.
  for (let i = 0; i < 50; i++) put(s, A1, 1_000 + i, i % 2 ? 'va-busy' : null, 10_000 + i);
  put(s, A2, 2_000, 'vdc-copy', 9_000);
  put(s, A2, 2_001, null, 9_500);
  put(s, A3, 3_000, 'vs-ticket', 8_000);
  setWallet(s, A1, 0, 50_000);
  setWallet(s, A2, 9, 10_000);
  setWallet(s, A3, 9, 20_000);
  // Before: A1 every time (misses 0 first). Now: A2's own order, A3's, then A1's own ones.
  assert.equal(look(s, 60_000), '2:vdc-copy');
  assert.equal(look(s, 60_001), '3:vs-ticket');
  assert.equal(look(s, 60_002), '1:va-busy');
});

test('with none of ours due, the rest go as before (misses, then the longest wait)', () => {
  const s = store();
  put(s, A1, 1, null, 5_000);
  put(s, A2, 2, 'other-builder', 5_000);
  put(s, A2, 3, 'va-later', 5_000);
  s.db.prepare('UPDATE orders SET next_at = ? WHERE order_id = ?').run(1e15, '3'); // ours, but its retry has not come
  setWallet(s, A1, 9, 1);
  setWallet(s, A2, 0, 2);
  assert.equal(look(s, 10_000), '2:other-builder');
});

test('the cap drops finished rows first, then others\' waiting ones - never a waiting order of ours', () => {
  const s = store();
  let id = 0;
  for (let i = 0; i < 4; i++) put(s, A1, ++id, 'va-old', 1_000 + i, OrderState.counted);
  for (let i = 0; i < 4; i++) put(s, A1, ++id, null, 2_000 + i, OrderState.other);
  for (let i = 0; i < 6; i++) put(s, A1, ++id, 'va-wait', 100 + i); // ours, waiting, the OLDEST rows
  for (let i = 0; i < 6; i++) put(s, A1, ++id, null, 200 + i); // others', waiting
  setWallet(s, A1, 0, 0);
  const count = (where: string) => Number((s.db.prepare(`SELECT count(*) AS n FROM orders WHERE address = ? AND ${where}`).get(A1) as { n: number }).n);
  // 20 rows, keep 12: the 8 finished go.
  assert.equal(s.capOrders(B, A1, 12), 8);
  assert.equal(count(`state IN (${OrderState.counted}, ${OrderState.other})`), 0);
  assert.equal(count(`cl = 'va-wait'`), 6);
  // Keep 8: 4 of the others' waiting ones go, the oldest; ours stay (before: ours went first, being the oldest).
  assert.equal(s.capOrders(B, A1, 8), 4);
  assert.equal(count(`cl = 'va-wait'`), 6);
  assert.equal(count('cl IS NULL'), 2);
  assert.equal(s.wallet(B, A1)!.openN, 8, 'open_n follows the dropped waiting rows');
  // Keep 2: only ours are left to drop - they stay.
  assert.equal(s.capOrders(B, A1, 2), 2);
  assert.equal(count(`cl = 'va-wait'`), 6);
});
