import createError from 'http-errors';
import express from 'express';
import path from 'path';
import cookieParser from 'cookie-parser';
import session from 'express-session';
import { createSessionStore } from '#utils/sessionStore';
import { ensureSchema } from '#utils/schema';
import configurePassport from '#middleware/passport';
import gatekeeper from '#middleware/gatekeeper';
import helmet from 'helmet';
import cors from 'cors';
import accessLogger from '#middleware/accessLogger';
import { logger } from '#utils/logger';
import routerLoader from '#middleware/routerLoader';
import responseHandler from '#middleware/responseHandler';
import compression from 'compression';
import throttler from '#utils/throttler';
import { csrfProtection } from '#utils/csrf';
import { wantsJson } from '#utils/negotiate';
import { getSessionSecret, parseList, sharesSessions, toBoolean, validateCoreEnv } from '#utils/env';
import dotenv from 'dotenv';
dotenv.config();

const app = express();
const isProduction = process.env.NODE_ENV === 'production';

validateCoreEnv();

if (sharesSessions()) {
  await ensureSchema();
}

// 0. view engine setup
app.set('views', path.join(import.meta.dirname, 'views'));
app.set('view engine', 'ejs');
app.set('json escape', true);

// Defaults so an error page can render before later middleware fills these in.
app.use((req, res, next) => {
  res.locals.user = null;
  res.locals.flash = null;
  res.locals.csrfToken = '';
  next();
});

if (toBoolean(process.env.TRUST_PROXY, isProduction)) {
  app.set('trust proxy', 1);
}

// Health check for load balancers. It comes first so it opens no session and is never throttled.
app.get('/health', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ success: true, data: { status: 'ok' } });
});

// 1. Compression
app.use(compression());

// 2. Security
app.use(helmet());
const corsCredentials = toBoolean(process.env.CORS_CREDENTIALS, false);
if (corsCredentials && parseList(process.env.CORS_ORIGINS, ['*']).includes('*')) {
  logger.warn('CORS_ORIGINS=* is ignored while CORS_CREDENTIALS is on. List the allowed origins explicitly.');
}
app.use(cors({
  origin: (origin, callback) => {
    const allowedOrigins = parseList(process.env.CORS_ORIGINS, ['*']);
    // The cors package reflects the request origin, so a wildcard with
    // credentials would let every site make authenticated requests.
    const allowAnyOrigin = !corsCredentials && allowedOrigins.includes('*');
    if (!origin || allowAnyOrigin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(createError(403, 'Origin is not allowed by CORS'));
  },
  credentials: corsCredentials
}));

// 3. Parsing
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());

// 4. Session
app.use(session({
  store: createSessionStore(session),
  secret: getSessionSecret(),
  resave: false,
  saveUninitialized: false,
  cookie: {
    // Follows the request protocol. Set TRUST_PROXY=true behind a TLS terminator.
    secure: 'auto',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 1000 * 12, // 12 hours
  }
}));

// 5. Passport & Gatekeeper
configurePassport()(app);
app.use(gatekeeper);

// 6. Logger
app.use(accessLogger);

// 7. Response Handler
app.use(responseHandler());

// 8. Throttler
app.use(throttler());

// 9. View locals and CSRF. Flash is copied off the session before routes set a new one.
app.use((req, res, next) => {
  res.locals.user = req.user || null;
  res.locals.csrfToken = '';
  if (req.session && Object.prototype.hasOwnProperty.call(req.session, 'flash')) {
    res.locals.flash = req.session.flash;
    delete req.session.flash;
  } else {
    res.locals.flash = null;
  }
  next();
});
app.use(csrfProtection);
app.use((req, res, next) => {
  res.vary('Accept');
  next();
});

// 10. Static
app.use(express.static(path.join(import.meta.dirname, 'public'), { extensions: ['html'] }));

// 11. Router
await routerLoader(path.join(import.meta.dirname, 'routes'))(app);

// 12. 404 Error
app.use((req, res, next) => {
  next(createError(404));
});

// 13. Error
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) {
    logger.error(err?.stack || err.message);
  } else {
    logger.warn(`${status} ${req.method} ${req.originalUrl}`);
  }

  const message = status >= 500 && isProduction
    ? 'Internal Server Error'
    : err.message || 'Internal Server Error';

  if (wantsJson(req)) {
    return res.status(status).json({
      success: false,
      message
    });
  }

  res.status(status);
  res.render('error', {
    title: message,
    success: false,
    message,
    error: isProduction ? {} : err
  });
});

export default app;
