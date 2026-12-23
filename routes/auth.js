// routes/auth.js

import express from 'express';
import passport from 'passport';
import { body } from 'express-validator';
import validate from '#utils/validator';
import User from '#models/user';
import { logger } from '#utils/logger';
import safeLocalPath from '#utils/safeRedirect';
import { wantsJson } from '#utils/negotiate';
import { registrationAllowed } from '#utils/env';
import { sendPasswordReset } from '#utils/mail';
import { consumeResetToken, createResetToken } from '#models/passwordReset';

const router = express.Router();

// Login validation rules
const loginValidation = [
  body('email')
    .isEmail()
    .withMessage('Please enter a valid email address')
    .normalizeEmail()
    .trim(),

  body('password')
    .notEmpty()
    .withMessage('Password is required')
];

// Registration validation rules
const registerValidation = [
  body('name')
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Name must be between 2 and 50 characters'),

  body('email')
    .isEmail()
    .withMessage('Please enter a valid email address')
    .normalizeEmail()
    .trim(),

  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*#?&])[A-Za-z\d@$!%*#?&]+$/)
    .withMessage('Password must contain letters, numbers, and special characters')
];

// Password confirmation validation rule
const confirmPasswordValidation = [
  body('confirmPassword')
    .custom((value, { req }) => {
      if (value !== req.body.password) {
        throw new Error('Passwords do not match');
      }
      return true;
    })
];

/**
 * POST /auth/login - Process login form
 */
router.post('/login', validate(loginValidation), (req, res, next) => {
  const rememberMe = req.body?.rememberMe === 'true';

  if (req.isAuthenticated()) {
    if (!wantsJson(req)) {
      return res.redirect('/');
    }
    return res.error('You are already logged in', 400);
  }

  passport.authenticate('local', (err, user) => {
    if (err) {
      // Exceeded login attempt limit
      if (err.status === 429) {
        if (wantsJson(req)) {
          return res.error(err.message, err.status, {
            remainingTime: err.remainingTime
          });
        }
        return res.redirect(`/login?error=tooManyAttempts&remainingTime=${err.remainingTime}`);
      }

      // Authentication failed
      if (err.status === 401) {
        if (wantsJson(req)) {
          return res.error(err.message, err.status, {
            remainingAttempts: err.remainingAttempts
          });
        }
        return res.redirect(`/login?error=invalid&remainingAttempts=${err.remainingAttempts}`);
      }

      // Other errors
      logger.error('Login error:', err);
      return next(err);
    }

    // Replace the anonymous session before attaching the user.
    const returnTo = safeLocalPath(req.session.returnTo);
    req.session.regenerate((regenErr) => {
      if (regenErr) {
        return next(regenErr);
      }

      req.logIn(user, (loginErr) => {
        if (loginErr) {
          logger.error('Error logging in user:', loginErr);
          return next(loginErr);
        }

        if (rememberMe) {
          req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days
        }

        if (wantsJson(req)) {
          return res.success('Login successful', { user });
        }

        return res.redirect(returnTo);
      });
    });
  })(req, res, next);
});

/**
 * POST /auth/register - Process registration form
 */
router.post('/register', validate([...registerValidation, ...confirmPasswordValidation]), async (req, res, next) => {
  try {
    if (!registrationAllowed(req.user)) {
      if (!wantsJson(req)) {
        req.session.flash = { message: 'Registration is closed.' };
        return res.redirect('/register');
      }
      return res.error('Registration is closed', 403);
    }

    const { name, email, password } = req.body;

    // Check if email already exists
    const existingUser = await User.findUserByEmail(email);
    if (existingUser) {
      if (!wantsJson(req)) {
        req.session.flash = { message: 'Email already in use' };
        return res.redirect('/register');
      }
      return res.error('Email already in use', 400);
    }

    // Create the user
    const userId = await User.createUser({
      name,
      email,
      password,
      role: 'user'
    });

    if (!wantsJson(req)) {
      return res.redirect('/login?registered=1');
    }

    res.success('Registration successful', { userId });
  } catch (error) {
    // Check for duplicate email error
    if (error.code === 'ER_DUP_ENTRY') {
      if (!wantsJson(req)) {
        req.session.flash = { message: 'Email already in use' };
        return res.redirect('/register');
      }
      return res.error('Email already in use', 400);
    }

    logger.error('Error registering user:', error);
    next(error);
  }
});

const forgotValidation = [
  body('email')
    .isEmail()
    .withMessage('Please enter a valid email address')
    .normalizeEmail()
    .trim()
];

const resetValidation = [
  body('token')
    .trim()
    .notEmpty()
    .withMessage('Reset link is invalid or expired'),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*#?&])[A-Za-z\d@$!%*#?&]+$/)
    .withMessage('Password must contain letters, numbers, and special characters'),
  ...confirmPasswordValidation
];

const appBaseUrl = (req) => {
  if (process.env.APP_BASE_URL) {
    return String(process.env.APP_BASE_URL).replace(/\/$/, '');
  }
  return `${req.protocol}://${req.get('host')}`;
};

/**
 * POST /auth/forgot - Send a password reset link. The response does not reveal whether the email exists.
 */
router.post('/forgot', validate(forgotValidation), async (req, res, next) => {
  try {
    const email = req.body.email;
    const user = await User.findUserByEmail(email);
    if (user) {
      const token = await createResetToken(user.id);
      await sendPasswordReset({
        to: user.email,
        resetUrl: `${appBaseUrl(req)}/reset?token=${token}`
      });
    }

    if (!wantsJson(req)) {
      return res.redirect('/forgot?sent=1');
    }
    return res.success('If that email is registered, a reset link is on its way.');
  } catch (error) {
    logger.error('Error creating password reset:', error);
    next(error);
  }
});

/**
 * POST /auth/reset - Set a new password from a reset link
 */
router.post('/reset', validate(resetValidation), async (req, res, next) => {
  try {
    await consumeResetToken(req.body.token, req.body.password);
    if (!wantsJson(req)) {
      return res.redirect('/login?reset=1');
    }
    return res.success('Password updated');
  } catch (error) {
    if (error.status === 400) {
      if (!wantsJson(req)) {
        req.session.flash = { message: error.message };
        return res.redirect('/reset');
      }
      return res.error(error.message, 400);
    }
    logger.error('Error resetting password:', error);
    next(error);
  }
});

/**
 * GET /auth/csrf - Issue the session CSRF token for JSON clients
 */
router.get('/csrf', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.success('CSRF token', { csrfToken: res.locals.csrfToken });
});

/**
 * GET /auth/logout - Confirm logout. The session ends on POST so a cross-site GET cannot log the user out.
 */
router.get('/logout', (req, res) => {
  if (wantsJson(req)) {
    return res.success('Submit a POST request to log out');
  }
  if (!req.isAuthenticated()) {
    return res.redirect('/');
  }
  res.set('Cache-Control', 'no-store');
  return res.render('logout', { title: 'Log out' });
});

/**
 * POST /auth/logout - Log out the user
 */
router.post('/logout', (req, res, next) => {
  if (!req.isAuthenticated()) {
    if (wantsJson(req)) {
      return res.success('Logged out');
    }
    return res.redirect('/');
  }

  req.logout((err) => {
    if (err) {
      logger.error('Error logging out:', err);
      return next(err);
    }

    req.session.destroy((destroyErr) => {
      if (destroyErr) {
        return next(destroyErr);
      }
      res.clearCookie('connect.sid', { path: '/' });
      if (wantsJson(req)) {
        return res.json({ success: true, message: 'Logged out' });
      }
      return res.redirect('/login');
    });
  });
});

export default router;