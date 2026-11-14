import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDatabase } from './client.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle';

const { client, db } = createDatabase(databaseUrl);

try {
  await migrate(db, { migrationsFolder: './migrations' });
} finally {
  await client.end();
}
