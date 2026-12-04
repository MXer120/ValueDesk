/**
 * The VIP box on demand (ops/vipBox.ts): the EC2 signature, the states it reports, one start per 20 s, and the route.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';

import { VipBox, ec2StateOf, signEc2, vipBoxConfigFrom, type VipBoxConfig } from '../src/ops/vipBox.js';
import { builderRoutes } from '../src/routes/builder.js';
import { HOSTED_ROUTES } from '../src/hosted.js';

const CFG: VipBoxConfig = { instance: 'i-0398e4c2976e34b1c', region: 'ap-northeast-1', keyId: 'AKIDEXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', origin: 'https://vip.example', originSecret: 's3' };

const describe = (state: string) => `<DescribeInstancesResponse><reservationSet><item><instancesSet><item><instanceId>i-0398e4c2976e34b1c</instanceId><instanceState>\n<code>16</code>\n<name>${state}</name></instanceState></item></instancesSet></item></reservationSet></DescribeInstancesResponse>`;
const started = '<StartInstancesResponse><instancesSet><item><currentState><code>0</code><name>pending</name></currentState><previousState><code>80</code><name>stopped</name></previousState></item></instancesSet></StartInstancesResponse>';

function fakeAws(opts: { state: string; health?: boolean }) {
  const calls: string[] = [];
  const fetchFn = async (url: string, init: { body?: string; headers?: Record<string, string> }) => {
    if (url.endsWith('/api/copy/v1/health')) {
      calls.push(`health ${init.headers?.['X-Origin-Verify'] ?? ''}`);
      if (!opts.health) throw new Error('connect ECONNREFUSED');
      return { ok: true, status: 200, text: async () => '{"ok":true}' };
    }
    const action = /Action=(\w+)/.exec(init.body ?? '')?.[1] ?? '?';
    calls.push(action);
    assert.match(init.headers?.Authorization ?? '', /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/ap-northeast-1\/ec2\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/);
    if (action === 'StartInstances') {
      opts.state = 'pending';
      return { ok: true, status: 200, text: async () => started };
    }
    return { ok: true, status: 200, text: async () => describe(opts.state) };
  };
  return { calls, fetchFn };
}

test('vip box: config needs the instance and both key halves; unset is unmanaged (off)', async () => {
  assert.equal(vipBoxConfigFrom({}), null);
  assert.equal(vipBoxConfigFrom({ VALUESCAN_VIP_INSTANCE: 'i-0398e4c2976e34b1c', VALUESCAN_VIP_AWS_KEY_ID: 'A' }), null);
  const c = vipBoxConfigFrom({ VALUESCAN_VIP_INSTANCE: 'i-0398e4c2976e34b1c', VALUESCAN_VIP_AWS_KEY_ID: 'A', VALUESCAN_VIP_AWS_SECRET: 'B', VALUESCAN_ADMIN_VIP_URL: 'https://x.example/', VALUESCAN_ORIGIN_SECRET: 'one,two' });
  assert.deepEqual(c, { instance: 'i-0398e4c2976e34b1c', region: 'ap-northeast-1', keyId: 'A', secret: 'B', origin: 'https://x.example', originSecret: 'one' });
  assert.equal(await new VipBox(null).wake(), 'off');
});

test('vip box: the SigV4 signature is deterministic and covers the body', () => {
  const at = new Date('2026-12-04T20:00:00.000Z');
  const a = signEc2(CFG, { Action: 'DescribeInstances', 'InstanceId.1': CFG.instance, Version: '2016-11-15' }, at);
  const b = signEc2(CFG, { Action: 'DescribeInstances', 'InstanceId.1': CFG.instance, Version: '2016-11-15' }, at);
  const c = signEc2(CFG, { Action: 'StartInstances', 'InstanceId.1': CFG.instance, Version: '2016-11-15' }, at);
  assert.equal(a.url, 'https://ec2.ap-northeast-1.amazonaws.com/');
  assert.equal(a.body, 'Action=DescribeInstances&InstanceId.1=i-0398e4c2976e34b1c&Version=2016-11-15');
  assert.equal(a.headers['X-Amz-Date'], '20261204T200000Z');
  assert.equal(a.headers.Authorization, b.headers.Authorization);
  assert.notEqual(a.headers.Authorization, c.headers.Authorization);
});

test('vip box: EC2 state names out of both answers', () => {
  assert.equal(ec2StateOf(describe('stopped')), 'stopped');
  assert.equal(ec2StateOf(started), 'pending');
  assert.equal(ec2StateOf('<x/>'), null);
});

test('vip box: stopped -> one start, then starting until the executor answers, then ready', async () => {
  let t = 1_000_000;
  const aws = fakeAws({ state: 'stopped' });
  const box = new VipBox(CFG, aws.fetchFn, () => t);
  assert.equal(await box.wake(), 'starting');
  assert.deepEqual(aws.calls, ['DescribeInstances', 'StartInstances']);
  // Within 3 s: the kept answer, EC2 not asked.
  assert.equal(await box.wake(), 'starting');
  assert.equal(aws.calls.length, 2);
  t += 5_000;
  aws.calls.length = 0;
  // pending
  assert.equal(await box.wake(), 'starting');
  assert.deepEqual(aws.calls, ['DescribeInstances']);
});

test('vip box: running with the executor answering is ready; without it starting; the origin secret is sent', async () => {
  let t = 0;
  const up = fakeAws({ state: 'running', health: true });
  assert.equal(await new VipBox(CFG, up.fetchFn, () => t).wake(), 'ready');
  assert.deepEqual(up.calls, ['DescribeInstances', 'health s3']);
  const down = fakeAws({ state: 'running', health: false });
  assert.equal(await new VipBox(CFG, down.fetchFn, () => t).wake(), 'starting');
});

test('vip box: stopping says so (the next ask starts it); a second start waits 20 s; EC2 errors are unknown', async () => {
  let t = 0;
  const s = fakeAws({ state: 'stopping' });
  const box = new VipBox(CFG, s.fetchFn, () => t);
  assert.equal(await box.wake(), 'stopping');
  t += 4_000;
  s.calls.length = 0;
  // stopped now: started
  const s2 = fakeAws({ state: 'stopped' });
  const box2 = new VipBox(CFG, s2.fetchFn, () => t);
  assert.equal(await box2.wake(), 'starting');
  // AWS stopped it again at once (it was racing its own power-off): no second start inside 20 s
  const again = fakeAws({ state: 'stopped' });
  (box2 as unknown as { fetchFn: unknown }).fetchFn = again.fetchFn;
  t += 4_000;
  assert.equal(await box2.wake(), 'starting');
  assert.deepEqual(again.calls, ['DescribeInstances']);
  t += 20_000;
  assert.equal(await box2.wake(), 'starting');
  assert.deepEqual(again.calls, ['DescribeInstances', 'DescribeInstances', 'StartInstances']);

  const bad = new VipBox(CFG, async () => ({ ok: false, status: 403, text: async () => '<Response><Errors><Error><Code>UnauthorizedOperation</Code></Error></Errors></Response>' }), () => t);
  assert.equal(await bad.wake(), 'unknown');
});

test('route: GET /api/vs/vip/wake answers the state, never cached; it is on the hosted list', async () => {
  const app = Fastify();
  const aws = fakeAws({ state: 'running', health: true });
  await app.register(builderRoutes, { vipBox: new VipBox(CFG, aws.fetchFn, () => 0) });
  const r = await app.inject({ method: 'GET', url: '/api/vs/vip/wake' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { ok: true, state: 'ready' });
  assert.equal(r.headers['cache-control'], 'no-store');
  const off = Fastify();
  await off.register(builderRoutes, { vipBox: new VipBox(null) });
  assert.deepEqual((await off.inject({ method: 'GET', url: '/api/vs/vip/wake' })).json(), { ok: true, state: 'off' });
  assert.ok(HOSTED_ROUTES.some((x) => x.method === 'GET' && x.url === '/api/vs/vip/wake' && x.cls === 'upstream'));
  await app.close();
  await off.close();
});
