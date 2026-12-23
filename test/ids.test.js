import test from 'node:test';
import assert from 'node:assert/strict';
import { sameId } from '../utils/ids.js';

test('treats numeric and string ids as the same user', () => {
  assert.equal(sameId(1, '1'), true);
  assert.equal(sameId('42', 42), true);
});

test('rejects missing or different ids', () => {
  assert.equal(sameId(1, 2), false);
  assert.equal(sameId(null, 1), false);
  assert.equal(sameId(undefined, undefined), false);
});
