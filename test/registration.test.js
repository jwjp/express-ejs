import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import { once } from 'node:events';

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.AUTH_BYPASS = 'false';
process.env.ALLOW_REGISTRATION = 'false';
process.env.SESSION_STORE = 'file';
process.env.SESSION_PATH = path.join(os.tmpdir(), `express-ejs-registration-${process.pid}`);
process.env.PUBLIC_PATHS = '/,/login,/register,/forgot,/reset,/auth/login,/auth/logout,/auth/register,/auth/forgot,/auth/reset,/auth/csrf,/stylesheets/,/fonts/,/images/,/javascripts/';

const { default: app } = await import('../app.js');

let server;
let base;

test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (!server) return;
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test('public registration is closed until an administrator opens it', async () => {
  const page = await fetch(`${base}/register`, {
    headers: { accept: 'text/html' },
    redirect: 'manual'
  });
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /Registration is closed/);

  const csrf = await fetch(`${base}/auth/csrf`, {
    headers: { accept: 'application/json' },
    redirect: 'manual'
  });
  const token = (await csrf.json()).data.csrfToken;
  const cookie = csrf.headers.getSetCookie?.()[0]?.split(';')[0] || '';

  const denied = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'x-csrf-token': token,
      cookie
    },
    body: JSON.stringify({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'Abcdef1!',
      confirmPassword: 'Abcdef1!'
    })
  });
  const body = await denied.json();
  assert.equal(denied.status, 403);
  assert.equal(body.message, 'Registration is closed');
});
