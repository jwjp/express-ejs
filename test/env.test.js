import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const { authBypassEnabled, parseList, toBoolean } = await import('#utils/env');

test('toBoolean and parseList honor defaults', () => {
  assert.equal(toBoolean(undefined, true), true);
  assert.equal(toBoolean('off', true), false);
  assert.equal(toBoolean('yes', false), true);
  assert.deepEqual(parseList(' /login , /register ', []), ['/login', '/register']);
  assert.deepEqual(parseList('', ['/']), ['/']);
});

test('AUTH_BYPASS is ignored in production', () => {
  const previousEnv = process.env.NODE_ENV;
  const previousBypass = process.env.AUTH_BYPASS;
  process.env.AUTH_BYPASS = 'true';
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(authBypassEnabled(), false);
  } finally {
    process.env.NODE_ENV = previousEnv;
    if (previousBypass === undefined) {
      delete process.env.AUTH_BYPASS;
    } else {
      process.env.AUTH_BYPASS = previousBypass;
    }
  }
});

test('AUTH_BYPASS can be enabled outside production', () => {
  const previous = process.env.AUTH_BYPASS;
  process.env.AUTH_BYPASS = 'true';
  try {
    assert.equal(authBypassEnabled(), true);
  } finally {
    if (previous === undefined) {
      delete process.env.AUTH_BYPASS;
    } else {
      process.env.AUTH_BYPASS = previous;
    }
  }
});
