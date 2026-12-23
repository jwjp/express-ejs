import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
const session = (await import('express-session')).default;
const { createMysqlSessionStore } = await import('#utils/sessionStore');

test('mysql session store round-trips a session and drops an expired one', async () => {
  const table = new Map();
  const query = async (sql, params) => {
    if (sql.startsWith('SELECT')) {
      const [sid, now] = params;
      const row = table.get(sid);
      if (!row || row.expires <= now) return [];
      return [{ data: row.data }];
    }
    if (sql.startsWith('INSERT')) {
      const [sid, expires, data] = params;
      table.set(sid, { expires, data });
      return { affectedRows: 1 };
    }
    if (sql.startsWith('DELETE')) {
      table.delete(params[0]);
      return { affectedRows: 1 };
    }
    if (sql.startsWith('UPDATE')) {
      const [expires, sid] = params;
      const row = table.get(sid);
      if (row) row.expires = expires;
      return { affectedRows: row ? 1 : 0 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  };

  const store = createMysqlSessionStore(session, query);
  const saved = { cookie: { expires: new Date(Date.now() + 60_000) }, name: 'Ada' };

  await new Promise((resolve, reject) => {
    store.set('sid', saved, (error) => error ? reject(error) : resolve());
  });

  const loaded = await new Promise((resolve, reject) => {
    store.get('sid', (error, sessionData) => error ? reject(error) : resolve(sessionData));
  });
  assert.equal(loaded.name, 'Ada');

  table.get('sid').expires = Date.now() - 1;
  const expired = await new Promise((resolve, reject) => {
    store.get('sid', (error, sessionData) => error ? reject(error) : resolve(sessionData));
  });
  assert.equal(expired, null);

  await new Promise((resolve, reject) => {
    store.destroy('sid', (error) => error ? reject(error) : resolve());
  });
  assert.equal(table.has('sid'), false);
});
