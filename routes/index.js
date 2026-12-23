// routes/index.js

import express from 'express';
import { wantsJson } from '#utils/negotiate';

const router = express.Router();

const loginErrors = {
  unauthorized: 'Sign in to continue.',
  invalid: 'Incorrect email or password.',
  tooManyAttempts: 'Too many login attempts. Try again shortly.'
};

const loginErrorMessage = (query) => {
  const code = typeof query.error === 'string' ? query.error : '';
  const base = loginErrors[code] || '';
  if (!base) return '';

  if (code === 'invalid' && /^\d+$/.test(String(query.remainingAttempts || ''))) {
    return `${base} ${query.remainingAttempts} attempts left.`;
  }
  if (code === 'tooManyAttempts' && /^\d+$/.test(String(query.remainingTime || ''))) {
    return `${base} Wait ${query.remainingTime} seconds.`;
  }
  return base;
};

/* GET '/' */
router.get('/', (req, res) => {
  res.render('index', { title: 'Home' });
});

/* GET '/login' */
router.get('/login', (req, res) => {
  if (req.isAuthenticated()) {
    if (wantsJson(req)) {
      return res.error('You are already logged in', 400);
    }
    return res.redirect('/');
  }

  res.set('Cache-Control', 'no-store');
  if (wantsJson(req)) {
    return res.success('Login page', { csrfToken: res.locals.csrfToken });
  }

  return res.render('login', {
    title: 'Log in',
    registered: req.query.registered === '1',
    errorMessage: loginErrorMessage(req.query)
  });
});

/* GET '/register' */
router.get('/register', (req, res) => {
  if (req.isAuthenticated()) {
    if (wantsJson(req)) {
      return res.error('You are already logged in', 400);
    }
    return res.redirect('/');
  }

  res.set('Cache-Control', 'no-store');
  if (wantsJson(req)) {
    return res.success('Register page', { csrfToken: res.locals.csrfToken });
  }

  return res.render('register', { title: 'Register' });
});

export default router;