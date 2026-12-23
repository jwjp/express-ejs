import { logger } from '#utils/logger';

const toBoolean = (value, defaultValue = false) => {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }

  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const parseList = (value, defaultValue = []) => {
  if (!value) {
    return defaultValue;
  }

  return String(value)
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
};

const requiredInProduction = (name) => {
  if (process.env.NODE_ENV === 'production' && !process.env[name]) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
};

const validateCoreEnv = () => {
  requiredInProduction('SESSION_SECRET');
  requiredInProduction('DB_HOST');
  requiredInProduction('DB_USER');
  requiredInProduction('DB_DATABASE');

  if (!process.env.SESSION_SECRET) {
    logger.warn('SESSION_SECRET is not set. Using an insecure development-only fallback.');
  }

  if (process.env.NODE_ENV === 'production' && process.env.SESSION_STORE !== 'mysql') {
    logger.warn('Production is using the file session store. Set SESSION_STORE=mysql so cluster workers share sessions.');
  }
};

const getSessionSecret = () => {
  return process.env.SESSION_SECRET || 'development-session-secret-change-me';
};

// Opt-in only, and never in production. Replaces the old NODE_ENV=development bypass.
const authBypassEnabled = () => {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }
  return toBoolean(process.env.AUTH_BYPASS, false);
};

const registrationOpen = () => toBoolean(process.env.ALLOW_REGISTRATION, true);

const registrationAllowed = (user) => registrationOpen() || user?.role === 'admin';

export {
  authBypassEnabled,
  getSessionSecret,
  parseList,
  registrationAllowed,
  registrationOpen,
  requiredInProduction,
  toBoolean,
  validateCoreEnv
};
