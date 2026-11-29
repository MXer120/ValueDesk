import test from 'node:test';
import assert from 'node:assert/strict';
import type { InviteMe } from '@sign/invites/claim';
import { agoText, updatedAt } from './updated';

const NOW = Date.UTC(2026, 10, 29, 1, 0);
const me = (asOf?: InviteMe['asOf']) => ({ asOf } as InviteMe);

test('updated: the earlier of counted and credited; nothing before the server says it', () => {
  assert.equal(updatedAt(null, NOW), null);
  assert.equal(updatedAt(me(undefined), NOW), null, 'a server from before 2026-11-29');
  assert.equal(updatedAt(me({ counted: null, credited: null }), NOW), null);
  assert.equal(updatedAt(me({ counted: NOW - 300_000, credited: NOW - 30_000 }), NOW), NOW - 300_000);
  assert.equal(updatedAt(me({ counted: null, credited: NOW - 30_000 }), NOW), NOW - 30_000);
  assert.equal(updatedAt(me({ counted: NOW + 5_000, credited: null }), NOW), NOW, 'never in the future');
});

test('updated: said in words', () => {
  assert.equal(agoText(NOW - 20_000, NOW), 'just now');
  assert.equal(agoText(NOW - 5 * 60_000, NOW), '5 min ago');
  assert.equal(agoText(NOW - 3 * 3_600_000, NOW), '3 h ago');
  assert.equal(agoText(NOW - 2 * 86_400_000, NOW), '2 d ago');
});
