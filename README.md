# Express EJS 🚀

## Introduction
A robust Express.js 5 + EJS 3 boilerplate with secure defaults, structured middleware, dynamic router loading, file uploads, and production-ready logging. The stack uses modern ESM (type: module) and path aliases defined in package.json.

## Features

### Template Engine
- EJS 3.1.10 integration
- Layout-friendly partials
- Dynamic page rendering

### File Upload System
- Multer-based uploads stored on local disk (`public/uploads`)
- MIME type and extension must agree, with a size limit per preset

### Security & Sessions
- Helmet security headers
- CORS enabled
- Rate limiting + Slowdown (express-rate-limit, express-slow-down)
- Session management via express-session. The default store is session-file-store. `SESSION_STORE=mysql` shares sessions and login limits across PM2 workers
- Session CSRF token on every unsafe request (`_csrf` field or `x-csrf-token` header)
- Cookie `Secure` follows the request protocol. Set `TRUST_PROXY=true` behind a TLS proxy
- Compression (gzip)

### Authentication & Access Control
- Passport.js (Local strategy) with login-attempt throttling. The MySQL session store locks that counter across workers
- Login, register, logout, and password-reset pages
- HTML pages for posts and users. JSON clients keep the existing API
- `ALLOW_REGISTRATION=false` closes public signup. A logged-in admin can still register someone, and `npm run seed:admin` creates the first admin
- Password reset emails go out through SMTP. Without `SMTP_HOST`, development logs the link and production does not return it
- Gatekeeper middleware restricts non-public routes unless the request is authenticated
- `AUTH_BYPASS=true` skips that check on a trusted machine. Production ignores the flag

### Advanced Logging
- Winston with daily rotation (winston-daily-rotate-file)
- Morgan HTTP access logging (custom tokens: real-ip, user-id)
- Per-environment logs under logs/

## Project Structure
```
express-ejs/
├── bin/
│   └── www                    # Application entry point
├── ecosystem.config.cjs       # PM2 process configuration (dev/prod)
├── middleware/                # Middleware
│   ├── accessLogger.js        # Access logging via morgan → winston
│   ├── gatekeeper.js          # Auth gate for protected routes (prod)
│   ├── passport.js            # Passport local strategy + session wiring
│   ├── responseHandler.js     # res.success / res.error helpers
│   └── routerLoader.js        # Dynamic router auto-mounting
├── models/                    # Database models
├── scripts/
│   └── seed-admin.js          # Creates the first admin user
├── public/                    # Static files served by Express
│   └── uploads/               # Uploaded files (local storage)
├── routes/                    # Route modules (auto-loaded)
├── sessions/                  # Session storage (FileStore)
├── utils/                     # Reusable utilities
│   ├── authorizer.js          # Role/permission guards
│   ├── csrf.js                # Session CSRF token
│   ├── db.js                  # MySQL pool + transaction helpers
│   ├── env.js                 # Environment parsing and production checks
│   ├── ids.js                 # Id comparison across MySQL types
│   ├── logger.js              # Winston logger factory
│   ├── loginAttempts.js       # Shared login-attempt counter
│   ├── mail.js                # Password-reset delivery
│   ├── negotiate.js           # HTML vs JSON content negotiation
│   ├── schema.js              # Applies sql/schema.sql
│   ├── sessionStore.js        # File or MySQL session store
│   ├── throttler.js           # Rate/slow-down combinator
│   ├── uploader.js            # Multer local storage
│   └── validator.js           # express-validator integration
├── sql/
│   └── schema.sql             # users, posts, sessions, login attempts, password resets
├── test/                      # node:test
├── .github/workflows/         # Runs npm test on push and pull request
├── views/                     # EJS templates (home, login, register, posts, users, reset, error)
├── app.js                     # Main Express app (middleware pipeline)
├── package.json               # ESM + path aliases (imports)
└── .env(.example)             # Environment configuration
```

## Prerequisites
- Node.js >= 20.11 (the app uses `import.meta.dirname`)
- npm >= 9.x
- PM2 (optional) for process management

## Installation
```shell
# Clone repository
git clone https://github.com/jwjp/express-ejs.git
cd express-ejs

# Install dependencies
npm install

# Copy environment configuration
cp .env.example .env
# On Windows (PowerShell): Copy-Item .env.example .env
```

## Running the Application

- NPM script (local):
```shell
npm start
```
The server reads PORT from the environment (defaults to 3000). See bin/www.

```shell
npm test
```

- PM2 (development):
```shell
pm2 start ecosystem.config.cjs --only express-ejs/development
```

- PM2 (production):
```shell
pm2 start ecosystem.config.cjs --only express-ejs/production
```
The PM2 config sets PORT=3009 by default and uses wait_ready so the process signals readiness after listening.

## Configuration
Configure the following in your .env (see .env.example for a starting point):
```
STORAGE_TYPE=local

SESSION_SECRET=your_session_secret
SESSION_STORE=file
TRUST_PROXY=false
AUTH_BYPASS=false
ALLOW_REGISTRATION=true

CORS_ORIGINS=*
CORS_CREDENTIALS=false

PUBLIC_PATHS=/,/login,/register,/forgot,/reset,/auth/login,/auth/logout,/auth/register,/auth/forgot,/auth/reset,/auth/csrf,/stylesheets/,/fonts/,/images/,/javascripts/
ALLOWED_IPS=*

DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_DATABASE=your_database
QUERY_LOG_ENABLED=false
```

Apply `sql/schema.sql` before using users, posts, password reset, or `SESSION_STORE=mysql`. That store and `npm run seed:admin` apply the file on startup. `posts.user_id` is `BIGINT UNSIGNED` and references `users.id`.

The production PM2 app sets `SESSION_STORE=mysql`, `ALLOW_REGISTRATION=false`, and `TRUST_PROXY=true`. Terminate TLS in nginx with `deploy/nginx.conf` and proxy to `127.0.0.1:3009`. Create the first admin with `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`, then run `npm run seed:admin`. The password follows the register rule: at least 8 characters, with a letter, a number, and one of `@$!%*#?&`.

Set `SMTP_HOST` (and `APP_BASE_URL` when the public origin differs from the request host) before relying on password reset in production. GitHub Actions runs `npm test` on Ubuntu with Node 22, and a second job runs `npm run test:mysql` against MySQL 8.

## File Upload Usage
utils/uploader.js exports a default uploader object with presets (profile, product, sample, default). Each preset provides .single(field) and .array(field, maxCount) that return arrays of middleware (multer + storage writer).

```javascript
import express from 'express';
import uploader from '#utils/uploader';

const router = express.Router();

// Single file upload (profile avatar)
router.post(
  '/upload',
  ...uploader.profile.single('avatar'),
  (req, res) => {
    // Send the token from GET /auth/csrf in the x-csrf-token header.
    return res.json({ url: req.file?.location });
  }
);

// Multiple files upload (product photos)
router.post(
  '/upload-multiple',
  ...uploader.product.array('photos', 5),
  (req, res) => {
    const urls = (req.files || []).map(f => f.location);
    return res.json({ urls });
  }
);

export default router;
```

Notes:
- Files are saved under public/uploads and the returned URLs are web-accessible.
- `STORAGE_TYPE` other than `local` responds with 501.

## Middleware Pipeline (app.js)
Order of middleware (simplified):
1. compression
2. helmet, cors
3. parsers (json, urlencoded, cookies)
4. session (file store, or MySQL when `SESSION_STORE=mysql`)
5. passport initialization + session
6. gatekeeper (protect routes in production)
7. accessLogger (morgan → winston)
8. responseHandler (res.success / res.error)
9. throttler (slowDown + rateLimit)
10. CSRF
11. static files (public/)
12. dynamic router loading (routes/**/*)
13. 404 and centralized error handler

Browsers receive HTML. Clients that send `Accept: application/json` (or no HTML preference) receive JSON. Logout is a POST. `GET /auth/logout` only renders a confirmation page.

## Logging
- All logs are written under logs/ with daily rotation
- Access logs via morgan, application/error logs via winston
- Cluster-aware prefixes (master/worker) in log lines

## Contributing
Contributions are always welcome! Feel free to submit a Pull Request.

## License
This project is licensed under The Unlicense (see LICENSE).

## Dependencies
The main runtime dependencies (from package.json):
```json
{
  "bcrypt": "^6.0.0",
  "compression": "^1.8.0",
  "cookie-parser": "~1.4.4",
  "cors": "^2.8.5",
  "dotenv": "^16.5.0",
  "ejs": "3.1.10",
  "express": "5.1.0",
  "express-rate-limit": "^7.5.0",
  "express-session": "^1.19.0",
  "express-slow-down": "^2.1.0",
  "express-validator": "^7.3.2",
  "helmet": "^8.1.0",
  "http-errors": "~1.6.3",
  "morgan": "^1.12.0",
  "multer": "^2.3.0",
  "mysql2": "^3.27.0",
  "nodemailer": "^11.1.0",
  "passport": "^0.7.0",
  "passport-local": "^1.0.0",
  "session-file-store": "^1.5.0",
  "winston": "^3.17.0",
  "winston-daily-rotate-file": "^5.0.0"
}
```
