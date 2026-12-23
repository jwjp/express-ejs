import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const { assessReset } = await import('#models/passwordReset');
const { deliveryMode } = await import('#utils/mail');
const { registrationAllowed } = await import('#utils/env');

test('a reset token is single use and expires', () => {
  assert.equal(assessReset({ usedAt: null, expiresAt: Date.now() + 1000 }, Date.now()), true);
  assert.equal(assessReset({ usedAt: Date.now(), expiresAt: Date.now() + 1000 }, Date.now()), false);
  assert.equal(assessReset({ usedAt: null, expiresAt: Date.now() - 1 }, Date.now()), false);
  assert.equal(assessReset(null), false);
});

test('mail falls back to the log outside production', () => {
  const previousHost = process.env.SMTP_HOST;
  const previousEnv = process.env.NODE_ENV;
  delete process.env.SMTP_HOST;
  process.env.NODE_ENV = 'test';
  try {
    assert.equal(deliveryMode(), 'log');
    process.env.SMTP_HOST = 'smtp.example.com';
    assert.equal(deliveryMode(), 'smtp');
    delete process.env.SMTP_HOST;
    process.env.NODE_ENV = 'production';
    assert.equal(deliveryMode(), 'unconfigured');
  } finally {
    process.env.NODE_ENV = previousEnv;
    if (previousHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = previousHost;
  }
});

test('closed registration still allows an administrator', () => {
  const previous = process.env.ALLOW_REGISTRATION;
  process.env.ALLOW_REGISTRATION = 'false';
  try {
    assert.equal(registrationAllowed(null), false);
    assert.equal(registrationAllowed({ role: 'user' }), false);
    assert.equal(registrationAllowed({ role: 'admin' }), true);
  } finally {
    if (previous === undefined) delete process.env.ALLOW_REGISTRATION;
    else process.env.ALLOW_REGISTRATION = previous;
  }
});
