import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { transaction } from '#utils/db';

const RESET_WINDOW_MS = 60 * 60 * 1000;

const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

const assessReset = (row, now = Date.now()) => {
  if (!row || row.usedAt || Number(row.expiresAt) < now) {
    return false;
  }
  return true;
};

const createResetToken = async (userId) => {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + RESET_WINDOW_MS;

  await transaction(async (conn) => {
    await conn.execute('DELETE FROM password_resets WHERE user_id = ?', [userId]);
    await conn.execute(
      'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
      [userId, tokenHash(token), expiresAt]
    );
  });

  return token;
};

const consumeResetToken = async (token, password) => {
  const hashedPassword = await bcrypt.hash(password, 10);

  return transaction(async (conn) => {
    const [rows] = await conn.execute(
      'SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ? FOR UPDATE',
      [tokenHash(token)]
    );
    const row = rows[0];
    const usable = assessReset(row && {
      usedAt: row.used_at,
      expiresAt: row.expires_at
    });

    if (!usable) {
      const error = new Error('Reset link is invalid or expired');
      error.status = 400;
      throw error;
    }

    await conn.execute(
      'UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?',
      [hashedPassword, row.user_id]
    );
    await conn.execute(
      'UPDATE password_resets SET used_at = ? WHERE id = ?',
      [Date.now(), row.id]
    );
  });
};

export { assessReset, consumeResetToken, createResetToken, tokenHash };
