import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig, testAlgoFeeFrom } from '../src/config.ts';

test('EXECUTOR_TEST_ALGO_FEE: self-hosted only, whole 1..2000, absent = null', () => {
  assert.equal(testAlgoFeeFrom('self', undefined), null);
  assert.equal(testAlgoFeeFrom('self', ' '), null);
  assert.equal(testAlgoFeeFrom('self', '200'), 200);
  assert.equal(testAlgoFeeFrom('self', '2000'), 2000);
  for (const bad of ['0', '2001', '1.5', 'x', '-3']) assert.throws(() => testAlgoFeeFrom('self', bad));
  assert.throws(() => testAlgoFeeFrom('hosted', '200'), /self-hosted/);
  assert.equal(loadConfig({ EXECUTOR_KIND: 'self', EXECUTOR_DATA_DIR: '.tmp-test-algo-fee', EXECUTOR_EDGE: 'none' }).testAlgoFee, null);
});
