import { RedisStore } from 'connect-redis';
import sessionFileStore from 'session-file-store';
import { db } from '#utils/db';
import { redis } from '#utils/redis';

const TTL_SECONDS = 12 * 60 * 60;

const expiry = (sess) => {
  const raw = sess?.cookie?.expires;
  const parsed = raw ? new Date(raw).getTime() : NaN;
  if (Number.isFinite(parsed)) {
    return parsed;
  }
  if (typeof sess?.cookie?.maxAge === 'number') {
    return Date.now() + sess.cookie.maxAge;
  }
  return Date.now() + TTL_SECONDS * 1000;
};

const createMysqlSessionStore = (session, query = db) => {
  class Store extends session.Store {
    get(sid, callback) {
      query(
        'SELECT data FROM sessions WHERE session_id = ? AND expires > ?',
        [sid, Date.now()]
      ).then((rows) => {
        if (!rows.length) {
          callback(null, null);
          return;
        }
        callback(null, JSON.parse(rows[0].data));
      }).catch(callback);
    }

    set(sid, sess, callback) {
      query(
        `INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE expires = VALUES(expires), data = VALUES(data)`,
        [sid, expiry(sess), JSON.stringify(sess)]
      ).then(() => callback(null)).catch(callback);
    }

    destroy(sid, callback) {
      query('DELETE FROM sessions WHERE session_id = ?', [sid])
        .then(() => callback(null))
        .catch(callback);
    }

    touch(sid, sess, callback) {
      query('UPDATE sessions SET expires = ? WHERE session_id = ?', [expiry(sess), sid])
        .then(() => callback(null))
        .catch(callback);
    }
  }

  return new Store();
};

const createSessionStore = (session) => {
  if (process.env.SESSION_STORE === 'mysql') {
    return createMysqlSessionStore(session);
  }

  if (process.env.SESSION_STORE === 'redis') {
    return new RedisStore({ client: redis(), prefix: 'sess:', ttl: TTL_SECONDS });
  }

  const FileStore = sessionFileStore(session);
  return new FileStore({
    path: process.env.SESSION_PATH || './sessions',
    retries: 0,
    ttl: TTL_SECONDS
  });
};

export { createMysqlSessionStore, createSessionStore, expiry };
