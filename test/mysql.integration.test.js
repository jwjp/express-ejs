import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';

const enabled = process.env.RUN_MYSQL_TESTS === '1';

if (!enabled) {
  test('mysql integration', { skip: 'Set RUN_MYSQL_TESTS=1 with a reachable MySQL database' }, () => {});
} else {
  process.env.NODE_ENV = 'test';
  process.env.SESSION_STORE = 'mysql';
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret';
  process.env.AUTH_BYPASS = 'false';
  process.env.ALLOW_REGISTRATION = 'true';
  process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
  process.env.DB_PORT = process.env.DB_PORT || '3306';
  process.env.DB_USER = process.env.DB_USER || 'root';
  process.env.DB_PASSWORD = process.env.DB_PASSWORD ?? '';
  process.env.DB_DATABASE = process.env.DB_DATABASE || 'express_ejs';
  process.env.PUBLIC_PATHS = '/,/login,/register,/forgot,/reset,/auth/login,/auth/logout,/auth/register,/auth/forgot,/auth/reset,/auth/csrf,/stylesheets/,/fonts/,/images/,/javascripts/';

  const { default: app } = await import('../app.js');
  const { closePool, db } = await import('#utils/db');
  const { createMysqlSessionStore } = await import('#utils/sessionStore');
  const { createMysqlTracker } = await import('#utils/loginAttempts');
  const { createResetToken } = await import('#models/passwordReset');
  const session = (await import('express-session')).default;

  const browserAccept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
  let server;
  let base;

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

  const send = async (urlPath, { method = 'GET', accept, jar, body } = {}) => {
    const headers = {};
    if (accept) headers.accept = accept;
    if (jar?.header()) headers.cookie = jar.header();

    let payload;
    if (body instanceof URLSearchParams) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      payload = body;
    }

    const response = await fetch(base + urlPath, {
      method,
      headers,
      body: payload,
      redirect: 'manual'
    });
    if (jar) jar.store(response);
    const text = await response.text();
    return { status: response.status, location: response.headers.get('location') || '', text };
  };

  const csrf = (html) => {
    const match = html.match(/name="_csrf" value="([^"]+)"/);
    assert.ok(match, 'expected a CSRF field');
    return match[1];
  };

  const callback = (store, method, ...args) => new Promise((resolve, reject) => {
    store[method](...args, (error, value) => error ? reject(error) : resolve(value));
  });

  test.before(async () => {
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  });

  test.after(async () => {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
    await closePool();
  });

  test('two session stores share one MySQL row', async () => {
    const sid = `it-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const first = createMysqlSessionStore(session);
    const second = createMysqlSessionStore(session);
    const saved = { cookie: { expires: new Date(Date.now() + 60_000) }, name: 'Ada' };

    await callback(first, 'set', sid, saved);
    const loaded = await callback(second, 'get', sid);
    assert.equal(loaded.name, 'Ada');

    await callback(second, 'destroy', sid);
    assert.equal(await callback(first, 'get', sid), null);
  });

  test('two login trackers share one locked counter', async () => {
    const key = `10.0.0.1 mysql-it-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
    const first = createMysqlTracker({ windowMs: 30_000, maxAttempts: 5 });
    const second = createMysqlTracker({ windowMs: 30_000, maxAttempts: 5 });
    const hits = await Promise.all([
      first.hit(key),
      second.hit(key),
      first.hit(key),
      second.hit(key),
      first.hit(key)
    ]);

    assert.deepEqual(hits.map((hit) => hit.count).sort((left, right) => left - right), [1, 2, 3, 4, 5]);
    assert.equal(hits.every((hit) => hit.limited === false), true);

    const blocked = await second.hit(key);
    assert.equal(blocked.limited, true);
    await first.clear(key);
  });

  test('a browser can register, sign in, and reset a password', async () => {
    const stamp = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const email = `mysql-it-${stamp}@example.com`;
    const name = 'Mysql It';
    const password = 'Abcdef1!';
    const replacement = 'Abcdef2!';
    const jar = new Jar();
    let userId;

    try {
    const registerPage = await send('/register', { accept: browserAccept, jar });
    assert.equal(registerPage.status, 200);
    const registered = await send('/auth/register', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({
        _csrf: csrf(registerPage.text),
        name,
        email,
        password,
        confirmPassword: password
      })
    });
    assert.equal(registered.status, 302);
    assert.match(registered.location, /\/login\?registered=1$/);

    const loginPage = await send(registered.location, { accept: browserAccept, jar });
    assert.equal(loginPage.status, 200);
    assert.match(loginPage.text, /Account created/);
    const loggedIn = await send('/auth/login', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({
        _csrf: csrf(loginPage.text),
        email,
        password
      })
    });
    assert.equal(loggedIn.status, 302);
    assert.equal(loggedIn.location, '/');

    const posts = await send('/posts', { accept: browserAccept, jar });
    assert.equal(posts.status, 200);
    assert.match(posts.text, /No posts yet/);
    assert.match(posts.text, new RegExp(name));

    const sessions = await db('SELECT COUNT(*) AS total FROM sessions');
    assert.ok(Number(sessions[0].total) >= 1);

    const forgotPage = await send('/forgot', { accept: browserAccept, jar });
    const forgot = await send('/auth/forgot', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({
        _csrf: csrf(forgotPage.text),
        email
      })
    });
    assert.equal(forgot.status, 302);
    assert.match(forgot.location, /\/forgot\?sent=1$/);

    const users = await db('SELECT id FROM users WHERE email = ?', [email]);
    assert.equal(users.length, 1);
    userId = users[0].id;
    const resets = await db('SELECT COUNT(*) AS total FROM password_resets WHERE user_id = ?', [userId]);
    assert.equal(Number(resets[0].total), 1);

    const token = await createResetToken(userId);
    const resetPage = await send(`/reset?token=${token}`, { accept: browserAccept, jar });
    assert.match(resetPage.text, /Choose a new password/);
    const reset = await send('/auth/reset', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({
        _csrf: csrf(resetPage.text),
        token,
        password: replacement,
        confirmPassword: replacement
      })
    });
    assert.equal(reset.status, 302);
    assert.match(reset.location, /\/login\?reset=1$/);

    const stillIn = await send('/posts', { accept: browserAccept, jar });
    assert.equal(stillIn.status, 200);
    const loggedOutFirst = await send('/auth/logout', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({ _csrf: csrf(stillIn.text) })
    });
    assert.equal(loggedOutFirst.status, 302);

    const nextLogin = await send('/login?reset=1', { accept: browserAccept, jar });
    assert.equal(nextLogin.status, 200);
    assert.match(nextLogin.text, /Password updated/);
    const rejected = await send('/auth/login', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({
        _csrf: csrf(nextLogin.text),
        email,
        password
      })
    });
    assert.equal(rejected.status, 302);
    assert.match(rejected.location, /error=invalid/);

    const retryPage = await send('/login', { accept: browserAccept, jar });
    const accepted = await send('/auth/login', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({
        _csrf: csrf(retryPage.text),
        email,
        password: replacement
      })
    });
    assert.equal(accepted.status, 302);
    assert.equal(accepted.location, '/');

    const afterReset = await send('/posts', { accept: browserAccept, jar });
    assert.equal(afterReset.status, 200);
    assert.match(afterReset.text, new RegExp(name));

    const loggedOut = await send('/auth/logout', {
      method: 'POST',
      accept: browserAccept,
      jar,
      body: new URLSearchParams({ _csrf: csrf(afterReset.text) })
    });
    assert.equal(loggedOut.status, 302);

    const signedOut = await send('/posts', { accept: browserAccept, jar });
    assert.equal(signedOut.status, 302);
    assert.match(signedOut.location, /\/login/);
    } finally {
      if (userId) {
        await db('DELETE FROM password_resets WHERE user_id = ?', [userId]);
        await db('DELETE FROM users WHERE id = ?', [userId]);
      }
    }
  });
}
