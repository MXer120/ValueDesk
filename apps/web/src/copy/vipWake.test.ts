/** The VIP servers on demand (vipWake.ts, owner 2026-12-04): the wait for the box, and the VIP client's one retry. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIP_WAKE_DEADLINE_MS, _resetVipWakeForTests, wakeVip } from './vipWake';
import { ExecutorClient, VIP_BASE, HOSTED_BASE } from './executor';

const answers = (states: string[]) => {
  const asked: string[] = [];
  const fetchFn = async (u: string) => {
    asked.push(u);
    const s = states.length > 1 ? states.shift()! : states[0]!;
    return new Response(JSON.stringify({ ok: true, state: s }), { status: 200 });
  };
  return { asked, fetchFn };
};

test('wake: waits through starting until ready; callers at the same time share one wait', async () => {
  _resetVipWakeForTests();
  const a = answers(['starting', 'starting', 'ready']);
  let t = 0;
  const o = { fetchFn: a.fetchFn as never, sleep: async (ms: number) => { t += ms; }, now: () => t, quiet: true };
  const [x, y] = await Promise.all([wakeVip(o), wakeVip(o)]);
  assert.equal(x, true);
  assert.equal(y, true);
  assert.deepEqual(a.asked, ['/api/vs/vip/wake', '/api/vs/vip/wake', '/api/vs/vip/wake']);
});

test('wake: not managed (off) is no wait; past the deadline or EC2 unknown 5 times it gives up', async () => {
  _resetVipWakeForTests();
  let t = 0;
  const base = { sleep: async (ms: number) => { t += ms; }, now: () => t, quiet: true };
  assert.equal(await wakeVip({ ...base, fetchFn: answers(['off']).fetchFn as never }), true);
  t = 0;
  assert.equal(await wakeVip({ ...base, fetchFn: answers(['starting']).fetchFn as never }), false);
  assert.ok(t >= VIP_WAKE_DEADLINE_MS);
  const u = answers(['unknown']);
  assert.equal(await wakeVip({ ...base, fetchFn: u.fetchFn as never }), false);
  assert.equal(u.asked.length, 5);
});

test('client: a VIP read that finds the box down wakes it and is sent once more; writes only on the 502', async () => {
  const real = globalThis.fetch;
  const sent: string[] = [];
  let boxUp = false;
  let wakes = 0;
  globalThis.fetch = (async (u: string | URL, init?: RequestInit) => {
    const url = String(u);
    if (url === '/api/vs/vip/wake') {
      wakes++;
      boxUp = true;
      return new Response(JSON.stringify({ ok: true, state: 'ready' }));
    }
    sent.push(`${init?.method ?? 'GET'} ${url}`);
    if (!boxUp) {
      if (url.endsWith('/info')) throw new TypeError('Failed to fetch');
      return new Response('', { status: 502 });
    }
    return new Response(JSON.stringify({ executorId: 'x', ok: true }), { status: 200 });
  }) as typeof fetch;
  try {
    _resetVipWakeForTests();
    const vip = new ExecutorClient(VIP_BASE, 'hosted');
    const i = await vip.info();
    assert.equal(i.executorId, 'x');
    assert.deepEqual(sent, [`GET ${VIP_BASE}/info`, `GET ${VIP_BASE}/info`]);
    assert.equal(wakes, 1);

    // A write that got no connection at all may have arrived: not sent twice.
    boxUp = false;
    sent.length = 0;
    globalThis.fetch = (async (u: string | URL, init?: RequestInit) => {
      if (String(u) === '/api/vs/vip/wake') { wakes++; return new Response(JSON.stringify({ state: 'ready' })); }
      sent.push(`${init?.method ?? 'GET'} ${String(u)}`);
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    await assert.rejects(vip.vipMove({} as never));
    assert.equal(sent.length, 1);

    // The standard executor is never woken.
    sent.length = 0;
    const w = wakes;
    await assert.rejects(new ExecutorClient(HOSTED_BASE, 'hosted').info());
    assert.equal(wakes, w);
  } finally {
    globalThis.fetch = real;
  }
});
