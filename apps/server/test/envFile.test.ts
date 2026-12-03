/**
 * Run: npx tsx --test test/envFile.test.ts   (from apps/server)
 *
 * The indexer's settings file (envFile.ts): systemd's EnvironmentFile syntax, and the file wins over what was inherited.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyEnvFile, parseEnvFile } from '../src/indexer/envFile.js';

test('EnvironmentFile lines: comments, quotes, export, blanks', () => {
  const m = parseEnvFile('# c\n; c2\n\nA=1\nexport B = "two words"\nC=\'x\'\nbad line\nD=\nE=a=b\r\n');
  assert.deepEqual([...m], [['A', '1'], ['B', 'two words'], ['C', 'x'], ['D', ''], ['E', 'a=b']]);
});

test('the file wins over the inherited value; no file, off, nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs-envfile-'));
  try {
    const file = join(dir, 'indexer.local.env');
    writeFileSync(file, 'VALUESCAN_LIQ_CACHE_MB=6144\nKEEP=same\n');
    const env: NodeJS.ProcessEnv = { VALUESCAN_LIQ_CACHE_MB: '2048', KEEP: 'same', OTHER: 'o' };
    assert.deepEqual(applyEnvFile(env, file), ['VALUESCAN_LIQ_CACHE_MB']);
    assert.equal(env.VALUESCAN_LIQ_CACHE_MB, '6144');
    assert.equal(env.OTHER, 'o', 'keys the file does not name stay');
    assert.equal(applyEnvFile(env, join(dir, 'none.env')), null);
    assert.equal(applyEnvFile({}, ''), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
