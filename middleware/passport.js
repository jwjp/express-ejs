// middleware/passport.js

import passport from 'passport';
import passportLocal from 'passport-local';
const LocalStrategy = passportLocal.Strategy;
import User from '#models/user';
import { logger } from '#utils/logger';
import { getLoginTracker } from '#utils/loginAttempts';

/**
 * Configure local strategy for use by Passport
 */
const configureLocalStrategy = () => {
  return new LocalStrategy(
    {
      usernameField: 'email',
      passwordField: 'password',
      passReqToCallback: true,
    },
    async (req, email, password, done) => {
      try {
        const ip = req.ip ||
          req.headers['x-forwarded-for'] ||
          req.headers['x-real-ip'] ||
          req.connection.remoteAddress ||
          req.socket.remoteAddress;

        const attemptsKey = `${ip}-${String(email).toLowerCase()}`;
        const outcome = await getLoginTracker().hit(attemptsKey);

        if (outcome.limited) {
          const err = new Error('Too many login attempts. Please try again later.');
          err.status = 429;
          err.remainingTime = outcome.remainingTime;
          return done(err);
        }

        // Find user by email
        const user = await User.findUserByEmail(email);

        // If user not found
        if (!user) {
          const err = new Error('Incorrect email or password');
          err.status = 401;
          err.remainingAttempts = outcome.remainingAttempts;
          return done(err);
        }

        // Verify password
        const isValid = await User.verifyPassword(password, user.password);

        // If password is invalid
        if (!isValid) {
          const err = new Error('Incorrect email or password');
          err.status = 401;
          err.remainingAttempts = outcome.remainingAttempts;
          return done(err);
        }

        await getLoginTracker().clear(attemptsKey);

        // Update last login time
        await User.updateUserLastLogin(user.id);

        // Return user without password
        const {password: _, ...userWithoutPassword} = user;
        return done(null, userWithoutPassword);
      } catch (error) {
        logger.error('Error during authentication:', error);
        return done(error);
      }
    }
  );
};

/**
 * Configure Passport.js local authentication strategy
 */
const configurePassport = () => {
  // Configure local strategy for use by Passport
  passport.use(configureLocalStrategy());

  // Serialize user to the session
  passport.serializeUser((user, done) => {
    done(null, user.id);
  });

  // Deserialize user from the session
  passport.deserializeUser(async (id, done) => {
    try {
      const user = await User.findUserById(id);
      if (!user) {
        return done(null, false);
      }
      done(null, user);
    } catch (error) {
      logger.error('Error deserializing user:', error);
      done(error);
    }
  });

  return (app) => {
    app.use(passport.initialize());
    app.use(passport.session());
    logger.info('Passport authentication configured successfully');
    return app;
  };

};

export default configurePassport;
