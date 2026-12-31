import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import { once } from 'node:events';

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-session-secret';
process.env.AUTH_BYPASS = 'false';
process.env.SESSION_PATH = path.join(os.tmpdir(), 'express-ejs-test-sessions');
process.env.PUBLIC_PATHS = '/,/login,/register,/forgot,/reset,/auth/login,/auth/logout,/auth/register,/auth/forgot,/auth/reset,/auth/csrf,/stylesheets/,/fonts/,/images/,/javascripts/';

const { default: app } = await import('../app.js');

const browserAccept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

class Jar {
  constructor() {
    this.cookies = new Map();
  }

  store(response) {
    const list = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [];
    for (const item of list) {
      const pair = item.split(';')[0];
      const index = pair.indexOf('=');
      if (index > 0) {
        this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
      }
    }
  }

  header() {
    return [...this.cookies].map(([key, value]) => `${key}=${value}`).join('; ');
  }
}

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
    server.close((err) => err ? reject(err) : resolve());
  });
});

const send = async (urlPath, { method = 'GET', accept, jar, body, token } = {}) => {
  const headers = {};
  if (accept) headers.accept = accept;
  if (jar?.header()) headers.cookie = jar.header();
  if (token) headers['x-csrf-token'] = token;

  let payload;
  if (body instanceof URLSearchParams) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    payload = body;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const response = await fetch(base + urlPath, {
    method,
    headers,
    body: payload,
    redirect: 'manual'
  });
  if (jar) jar.store(response);
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, text, json };
};

test('password reset pages render without revealing accounts', async () => {
  const forgot = await send('/forgot', { accept: browserAccept });
  assert.equal(forgot.status, 200);
  assert.match(forgot.text, /action="\/auth\/forgot"/);

  const reset = await send('/reset', { accept: browserAccept });
  assert.equal(reset.status, 200);
  assert.match(reset.text, /Reset link is invalid or expired/);
});

test('home and login pages render for browsers', async () => {
  const home = await send('/', { accept: browserAccept });
  assert.equal(home.status, 200);
  assert.match(home.text, /Log in/);
  assert.match(home.text, /Register/);

  const login = await send('/login', { accept: browserAccept });
  assert.equal(login.status, 200);
  assert.match(login.text, /action="\/auth\/login"/);
  assert.match(login.text, /name="_csrf" value="[a-f0-9]{64}"/);
  const cookie = login.headers.get('set-cookie') || '';
  assert.match(cookie, /HttpOnly/i);
  assert.doesNotMatch(cookie, /Secure/i);
});

test('the health check needs no login and opens no session', async () => {
  const health = await send('/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.data.status, 'ok');
  assert.equal(health.headers.get('set-cookie'), null);
});

test('static assets stay public', async () => {
  const css = await send('/stylesheets/style.css');
  assert.equal(css.status, 200);
  assert.match(css.text, /font:/);
});

test('browsers are redirected and API clients get JSON', async () => {
  const browser = await send('/posts', { accept: browserAccept });
  assert.equal(browser.status, 302);
  assert.match(browser.headers.get('location'), /\/login\?error=unauthorized/);

  const api = await send('/posts', { accept: 'application/json' });
  assert.equal(api.status, 401);
  assert.equal(api.json.success, false);
});

test('unsafe requests require the session CSRF token', async () => {
  const jar = new Jar();
  const issued = await send('/auth/csrf', { accept: 'application/json', jar });
  assert.equal(issued.status, 200);
  assert.match(issued.json.data.csrfToken, /^[a-f0-9]{64}$/);

  const missing = await send('/auth/login', {
    method: 'POST',
    accept: 'application/json',
    jar,
    body: { email: 'person@example.com', password: 'Abcdef1!' }
  });
  assert.equal(missing.status, 403);
  assert.equal(missing.json.message, 'Invalid CSRF token');

  const logout = await send('/auth/logout', {
    method: 'POST',
    accept: 'application/json',
    jar,
    token: issued.json.data.csrfToken
  });
  assert.equal(logout.status, 200);
  assert.equal(logout.json.message, 'Logged out');
});

test('an HTML login form keeps validation errors on the page', async () => {
  const jar = new Jar();
  const page = await send('/login', { accept: browserAccept, jar });
  const token = page.text.match(/name="_csrf" value="([a-f0-9]{64})"/)[1];

  const posted = await send('/auth/login', {
    method: 'POST',
    accept: browserAccept,
    jar,
    body: new URLSearchParams({
      _csrf: token,
      email: 'not-an-email',
      password: 'secret'
    })
  });
  assert.equal(posted.status, 302);
  assert.equal(posted.headers.get('location'), '/login');

  const again = await send('/login', { accept: browserAccept, jar });
  assert.match(again.text, /valid email address/);
});

test('registration rejects a password with characters outside the allowed set', async () => {
  const jar = new Jar();
  const issued = await send('/auth/csrf', { accept: 'application/json', jar });
  const result = await send('/auth/register', {
    method: 'POST',
    accept: 'application/json',
    jar,
    token: issued.json.data.csrfToken,
    body: {
      name: 'Ada',
      email: 'ada@example.com',
      password: 'Abcdef1!<',
      confirmPassword: 'Abcdef1!<'
    }
  });
  assert.equal(result.status, 400);
  assert.equal(result.json.message, 'Validation failed');
  assert.ok(result.json.errors.some((error) => error.field === 'password'));
});
