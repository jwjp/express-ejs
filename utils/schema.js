import fs from 'fs';
import { db } from '#utils/db';

// Applies sql/schema.sql. CREATE TABLE IF NOT EXISTS keeps an existing database intact.
const ensureSchema = async () => {
  const source = fs.readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8');
  const statements = source
    .split(/;\s*(?:\r?\n|$)/)
    .map(statement => statement.replace(/--.*$/gm, '').trim())
    .filter(Boolean);

  for (const statement of statements) {
    await db(statement);
  }
};

export { ensureSchema };
