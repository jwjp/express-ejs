import crypto from 'crypto';
import { db, transaction } from '#utils/db';
import { sharesSessions } from '#utils/env';

const storageKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

// Pure decision so memory and MySQL workers apply the same limit.
const nextAttempt = (existing, now, windowMs, maxAttempts) => {
  const fresh = !existing || now - existing.last > windowMs;
  const count = fresh ? 0 : existing.count;
  const last = fresh ? now : existing.last;

  if (count >= maxAttempts) {
    return {
      limited: true,
      count,
      last,
      remainingTime: Math.max(1, Math.ceil((last + windowMs - now) / 1000))
    };
  }

  return {
    limited: false,
    count: count + 1,
    last: now,
    remainingAttempts: maxAttempts - (count + 1)
  };
};

const createMemoryStore = () => {
  const rows = new Map();
  return {
    async read(key) {
      return rows.get(key) || null;
    },
    async write(key, count, last) {
      rows.set(key, { count, last });
    },
    async remove(key) {
      rows.delete(key);
    }
  };
};

const createTracker = (store, { windowMs = 30 * 1000, maxAttempts = 5 } = {}) => {
  return {
    async hit(rawKey) {
      const key = storageKey(rawKey);
      const decision = nextAttempt(await store.read(key), Date.now(), windowMs, maxAttempts);
      if (!decision.limited) {
        await store.write(key, decision.count, decision.last);
      }
      return decision;
    },
    async clear(rawKey) {
      await store.remove(storageKey(rawKey));
    }
  };
};

// One transaction holds the row so cluster workers share a single counter.
const createMysqlTracker = ({ windowMs = 30 * 1000, maxAttempts = 5 } = {}) => {
  return {
    async hit(rawKey) {
      const key = storageKey(rawKey);
      return transaction(async (conn) => {
        const now = Date.now();
        // Insert first so two workers lock the same row before either one counts.
        await conn.execute(
          `INSERT INTO login_attempts (attempt_key, attempt_count, last_attempt_at) VALUES (?, 0, ?)
           ON DUPLICATE KEY UPDATE attempt_key = attempt_key`,
          [key, now]
        );
        const [rows] = await conn.execute(
          'SELECT attempt_count, last_attempt_at FROM login_attempts WHERE attempt_key = ? FOR UPDATE',
          [key]
        );
        const existing = {
          count: Number(rows[0].attempt_count),
          last: Number(rows[0].last_attempt_at)
        };
        const decision = nextAttempt(existing, now, windowMs, maxAttempts);
        if (!decision.limited) {
          await conn.execute(
            'UPDATE login_attempts SET attempt_count = ?, last_attempt_at = ? WHERE attempt_key = ?',
            [decision.count, decision.last, key]
          );
        }
        return decision;
      });
    },
    async clear(rawKey) {
      await db('DELETE FROM login_attempts WHERE attempt_key = ?', [storageKey(rawKey)]);
    }
  };
};

let sharedTracker = null;

const getLoginTracker = () => {
  if (!sharedTracker) {
    sharedTracker = sharesSessions()
      ? createMysqlTracker()
      : createTracker(createMemoryStore());
  }
  return sharedTracker;
};

export {
  createMemoryStore,
  createMysqlTracker,
  createTracker,
  getLoginTracker,
  nextAttempt
};
