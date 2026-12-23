import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { tokensMatch } from '../utils/csrf.js';

test('matches the same token and rejects everything else', () => {
  const token = crypto.randomBytes(32).toString('hex');
  assert.equal(tokensMatch(token, token), true);
  assert.equal(tokensMatch(token, crypto.randomBytes(32).toString('hex')), false);
  assert.equal(tokensMatch('short', token), false);
  assert.equal(tokensMatch('', ''), false);
  assert.equal(tokensMatch(['array'], token), false);
});
