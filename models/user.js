// models/user.js

import { db, transaction } from '#utils/db';
import bcrypt from 'bcrypt';
import crypto from 'crypto';

// Table definition: sql/schema.sql

const SALT_ROUNDS = 10;

const ADMIN_PERMISSIONS = ['read:users', 'create:posts', 'update:posts', 'delete:posts'];

// Compared when an email is unknown, so the answer takes as long as for a known one.
const unknownUserHash = bcrypt.hash(crypto.randomBytes(16).toString('hex'), SALT_ROUNDS);

// Changes with the password, which ends every session that was opened with the old one.
const sessionStamp = (passwordHash) => crypto.createHash('sha256').update(`session:${passwordHash}`).digest('hex').slice(0, 32);

/**
 * User model class
 */
class User {
  /**
   * Find user by ID
   * @param {number} id - User ID
   * @returns {Promise<Object|null>} User object or null if not found
   */
  static async findUserById(id) {
    const sql = `
        SELECT id, name, email, role, permissions, profile_image, last_login_at, created_at, updated_at
        FROM users
        WHERE id = ?
    `;

    const users = await db(sql, [id]);
    return users.length > 0 ? users[0] : null;
  }

  /**
   * What a session stores about its user
   * @param {number} id - User ID
   * @returns {Promise<{id: number, stamp: string}>}
   */
  static async sessionFor(id) {
    const [row] = await db('SELECT password FROM users WHERE id = ?', [id]);
    if (!row) {
      throw new Error('User not found');
    }
    return { id, stamp: sessionStamp(row.password) };
  }

  /**
   * Find the user of a session
   * @param {{id: number, stamp: string}} saved - Value from sessionFor()
   * @returns {Promise<Object|null>} User object, or null if the user is gone or the password has changed
   */
  static async findUserBySession(saved) {
    if (!saved?.id || !saved.stamp) {
      return null;
    }
    const [row] = await db(`
        SELECT id, name, email, password, role, permissions, profile_image, last_login_at, created_at, updated_at
        FROM users
        WHERE id = ?
    `, [saved.id]);
    if (!row || sessionStamp(row.password) !== saved.stamp) {
      return null;
    }
    const { password: _, ...user } = row;
    return user;
  }

  /**
   * Find user by email
   * @param {string} email - User email
   * @returns {Promise<Object|null>} User object or null if not found
   */
  static async findUserByEmail(email) {
    const sql = `
        SELECT id, name, email, password, role, permissions, profile_image, last_login_at, created_at, updated_at
        FROM users
        WHERE email = ?
    `;

    const users = await db(sql, [email]);
    return users.length > 0 ? users[0] : null;
  }

  /**
   * Get all users with pagination
   * @param {Object} options - Pagination options
   * @param {number} options.limit - Number of users to return
   * @param {number} options.offset - Number of users to skip
   * @returns {Promise<Array>} Array of user objects
   */
  static async getAllUsers({ limit = 10, offset = 0 } = {}) {
    const sql = `
        SELECT id, name, email, role, permissions, profile_image, last_login_at, created_at, updated_at
        FROM users
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
    `;

    return await db(sql, [String(limit), String(offset)]);
  }

  /**
   * Get total count of users
   * @returns {Promise<number>} Total number of users
   */
  static async getUserCount() {
    const sql = `SELECT COUNT(*) as total FROM users`;
    const [result] = await db(sql);
    return result.total;
  }

  /**
   * Create a new user
   * @param {Object} userData - User data
   * @param {string} userData.name - User name
   * @param {string} userData.email - User email
   * @param {string} userData.password - User password (plain text)
   * @param {string} userData.role - User role (default: 'user')
   * @param {Array|null} userData.permissions - User permissions
   * @param {string|null} userData.profile_image - User profile image
   * @returns {Promise<number>} ID of the created user
   */
  static async createUser(userData) {
    const { name, email, password, role = 'user', permissions = null, profile_image = null } = userData;

    // Hash password
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

    const sql = `
        INSERT INTO users (name, email, password, role, permissions, profile_image, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())
    `;

    const result = await db(sql, [
      name,
      email,
      hashedPassword,
      role,
      permissions ? JSON.stringify(permissions) : null,
      profile_image
    ]);

    return result.insertId;
  }

  /**
   * Update user's last login time
   * @param {number} userId - User ID
   * @returns {Promise<Object>} Result of the update operation
   */
  static async updateUserLastLogin(userId) {
    const sql = `UPDATE users SET last_login_at = NOW() WHERE id = ?`;
    return await db(sql, [userId]);
  }

  /**
   * Verify password
   * @param {string} plainPassword - Plain text password
   * @param {string} [hashedPassword] - Hashed password, or nothing for an unknown user
   * @returns {Promise<boolean>} True if password is valid, false otherwise
   */
  static async verifyPassword(plainPassword, hashedPassword) {
    const matches = await bcrypt.compare(plainPassword, hashedPassword ?? await unknownUserHash);
    return matches && hashedPassword !== undefined;
  }

  /**
   * Change a user's role. An admin gets every permission, a user none.
   * @param {number} userId - User ID
   * @param {string} role - 'admin' or 'user'
   * @returns {Promise<boolean>} False if the user does not exist
   */
  static async setRole(userId, role) {
    const permissions = role === 'admin' ? JSON.stringify(ADMIN_PERMISSIONS) : null;
    const result = await db(
      'UPDATE users SET role = ?, permissions = ?, updated_at = NOW() WHERE id = ?',
      [role, permissions, userId]
    );
    return result.affectedRows > 0;
  }

  /**
   * Update user with transaction example
   * @param {number} userId - User ID
   * @param {Object} userData - User data to update
   * @returns {Promise<Object>} Result of the update operation
   */
  static async updateUserWithTransaction(userId, userData) {
    return await transaction(async (conn) => {
      // First check if user exists
      const [userResult] = await conn.execute(
        'SELECT id FROM users WHERE id = ?',
        [userId]
      );

      if (userResult.length === 0) {
        throw new Error('User not found');
      }

      // Update user data
      const { name, email, role, permissions } = userData;

      await conn.execute(
        'UPDATE users SET name = ?, email = ?, role = ?, permissions = ?, updated_at = NOW() WHERE id = ?',
        [name, email, role, permissions ? JSON.stringify(permissions) : null, userId]
      );

      // Get updated user
      const [updatedUser] = await conn.execute(
        'SELECT id, name, email, role, permissions, profile_image, last_login_at, created_at, updated_at FROM users WHERE id = ?',
        [userId]
      );

      return updatedUser[0];
    });
  }
}

export { ADMIN_PERMISSIONS };
export default User;