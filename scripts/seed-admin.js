import 'dotenv/config';
import User from '#models/user';
import { closePool } from '#utils/db';
import { ensureSchema } from '#utils/schema';

const name = process.env.ADMIN_NAME;
const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;

const passwordPattern = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*#?&])[A-Za-z\d@$!%*#?&]+$/;

if (!name || !email || !password) {
  console.error('Set ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD.');
  process.exit(1);
}

if (name.length < 2 || name.length > 50 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('ADMIN_NAME must be 2-50 characters and ADMIN_EMAIL must be an email address.');
  process.exit(1);
}

if (password.length < 8 || !passwordPattern.test(password)) {
  console.error('ADMIN_PASSWORD must be at least 8 characters and include a letter, a number, and one of @$!%*#?&.');
  process.exit(1);
}

try {
  await ensureSchema();
  const existing = await User.findUserByEmail(email);
  if (existing) {
    console.log('That email is already registered.');
    process.exit(0);
  }

  const id = await User.createUser({
    name,
    email,
    password,
    role: 'admin',
    permissions: ['read:users', 'create:posts', 'update:posts', 'delete:posts']
  });
  console.log(`Created admin user ${id}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await closePool();
}
