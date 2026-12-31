// routes/users.js

import express from 'express';
import { body } from 'express-validator';
import User from '#models/user';
import validate from '#utils/validator';
import { normalizePermissions, role, permission } from '#utils/authorizer';
import { sameId } from '#utils/ids';
import { logger } from '#utils/logger';
import { wantsJson } from '#utils/negotiate';

const router = express.Router();

/**
 * GET /users - Get all users (admin only)
 */
router.get('/', role('admin'), permission('read:users'), async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
    const offset = (page - 1) * limit;

    const [users, total] = await Promise.all([
      User.getAllUsers({ limit, offset }),
      User.getUserCount()
    ]);

    const payload = {
      users,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    };

    if (!wantsJson(req)) {
      return res.render('users/index', { title: 'Users', ...payload });
    }

    res.success('Users retrieved successfully', payload);
  } catch (error) {
    logger.error('Error retrieving users:', error);
    next(error);
  }
});

/**
 * GET /users/:id - Get user by ID
 */
router.get('/:id', async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!Number.isInteger(userId) || userId < 1) {
      return res.error('Invalid user ID', 400);
    }

    if (!req.user) {
      return res.error('Unauthorized', 401);
    }

    const permissions = normalizePermissions(req.user.permissions);
    const canReadUsers = req.user.role === 'admin' || permissions.includes('read:users');

    // Only allow users to view their own profile unless they have elevated access.
    if (!canReadUsers && !sameId(req.user.id, userId)) {
      return res.error('Forbidden: You do not have permission to view this user', 403);
    }

    const user = await User.findUserById(userId);

    if (!user) {
      return res.error('User not found', 404);
    }

    if (!wantsJson(req)) {
      return res.render('users/show', { title: user.name, profile: user });
    }

    res.success('User retrieved successfully', user);
  } catch (error) {
    logger.error('Error retrieving user:', error);
    next(error);
  }
});

/**
 * POST /users/:id/role - Change the role of another user (admin only)
 */
router.post('/:id/role', role('admin'), validate([
  body('role').isIn(['user', 'admin']).withMessage('Role must be user or admin')
]), async (req, res, next) => {
  const answer = (message, status = 200) => {
    if (wantsJson(req)) {
      return status === 200 ? res.success(message) : res.error(message, status);
    }
    req.session.flash = { message };
    return res.redirect('/users');
  };

  try {
    const userId = Number(req.params.id);
    if (!Number.isSafeInteger(userId) || userId < 1) {
      return answer('Invalid user ID', 400);
    }
    if (sameId(req.user?.id, userId)) {
      return answer('You cannot change your own role', 400);
    }
    if (!await User.setRole(userId, req.body.role)) {
      return answer('User not found', 404);
    }
    logger.info(`User ${req.user?.id} set the role of user ${userId} to ${req.body.role}`);
    return answer('Role updated');
  } catch (error) {
    logger.error('Error changing role:', error);
    next(error);
  }
});

export default router;
