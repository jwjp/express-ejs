import crypto from 'crypto';
import { wantsJson } from '#utils/negotiate';
import safeLocalPath from '#utils/safeRedirect';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const ensureCsrfToken = (req) => {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
};

const tokensMatch = (provided, expected) => {
  if (typeof provided !== 'string' || typeof expected !== 'string') {
    return false;
  }

  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length || left.length === 0) {
    return false;
  }

  return crypto.timingSafeEqual(left, right);
};

const isAssetPath = (urlPath) => {
  return /\.(?:css|js|map|ico|png|jpe?g|gif|svg|woff2?|ttf|eot)$/i.test(urlPath);
};

const failureRedirect = (req) => {
  if (req.path === '/auth/login') return '/login';
  if (req.path === '/auth/register') return '/register';

  const referer = req.get('referer');
  if (!referer) return '/';

  try {
    return safeLocalPath(new URL(referer).pathname, '/');
  } catch {
    return '/';
  }
};

const providedToken = (req) => {
  const header = req.get('x-csrf-token');
  if (typeof header === 'string' && header) return header;
  const bodyToken = req.body?._csrf;
  return typeof bodyToken === 'string' ? bodyToken : '';
};

// Session-bound token. HTML forms send it as _csrf. JSON clients send x-csrf-token
// after reading GET /auth/csrf. Asset requests skip the check so they do not open a session.
const csrfProtection = (req, res, next) => {
  if (isAssetPath(req.path)) {
    return next();
  }

  if (SAFE_METHODS.has(req.method)) {
    const issueToken = !wantsJson(req)
      || req.path === '/auth/csrf'
      || req.path === '/login'
      || req.path === '/register';
    res.locals.csrfToken = issueToken ? ensureCsrfToken(req) : (req.session.csrfToken || '');
    return next();
  }

  const expected = req.session.csrfToken;
  if (!expected || !tokensMatch(providedToken(req), expected)) {
    if (!wantsJson(req)) {
      req.session.flash = { message: 'The form expired. Submit it again.' };
      return res.redirect(failureRedirect(req));
    }
    return res.error('Invalid CSRF token', 403);
  }

  res.locals.csrfToken = expected;
  return next();
};

export { csrfProtection, ensureCsrfToken, tokensMatch };
