// modules/validator.js

import { validationResult } from 'express-validator';
import { wantsJson } from '#utils/negotiate';
import safeLocalPath from '#utils/safeRedirect';

const formRedirect = (req) => {
  const fullPath = `${req.baseUrl}${req.path}`;
  if (fullPath === '/auth/register') return '/register';
  if (fullPath === '/auth/login') return '/login';
  if (fullPath === '/auth/forgot') return '/forgot';
  if (fullPath === '/auth/reset') {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    if (/^[a-f0-9]{64}$/.test(token)) {
      return `/reset?token=${token}`;
    }
    return '/reset';
  }

  const referer = req.get('referer');
  if (!referer) return '/';

  try {
    return safeLocalPath(new URL(referer).pathname, '/');
  } catch {
    return '/';
  }
};

// Validation result handling middleware
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return next();
  }

  const details = errors.array().map(err => ({
    field: err.path,
    message: err.msg
  }));

  if (!wantsJson(req)) {
    req.session.flash = {
      message: 'Validation failed',
      errors: details
    };
    return res.redirect(formRedirect(req));
  }

  return res.error('Validation failed', 400, details);
};

/**
 * Utility function that combines validation rules and error handler
 * @param {Array} rules - express-validator validation rules array
 * @returns {Array} - middleware array
 */
const validate = (rules) => {
  return [
    ...rules,
    handleValidationErrors
  ];
};

export default validate;