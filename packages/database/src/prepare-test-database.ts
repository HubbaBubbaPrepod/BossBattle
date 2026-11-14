import postgres from 'postgres';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDatabase } from './client.js';

const defaultTestDatabaseUrl =
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? defaultTestDatabaseUrl;

if (
  process.env.DATABASE_URL !== undefined &&
  normalizedUrl(process.env.DATABASE_URL) === normalizedUrl(testDatabaseUrl)
) {
  throw new Error(
    'TEST_DATABASE_URL must not point to the development DATABASE_URL.',
  );
}

const target = new URL(testDatabaseUrl);
const databaseName = decodeURIComponent(target.pathname.slice(1));
if (!/^[a-zA-Z_][a-zA-Z0-9_-]{0,62}$/.test(databaseName)) {
  throw new Error('The test database name is invalid.');
}

const maintenanceUrl = new URL(testDatabaseUrl);
maintenanceUrl.pathname = '/postgres';
maintenanceUrl.search = '';
const maintenance = postgres(maintenanceUrl.toString(), { max: 1 });

try {
  const existing = await maintenance<{ exists: boolean }[]>`
    select exists(select 1 from pg_database where datname = ${databaseName}) as exists
  `;
  if (existing[0]?.exists !== true) {
    await maintenance.unsafe(
      `create database "${databaseName.replaceAll('"', '""')}"`,
    );
  }
} finally {
  await maintenance.end();
}

const { client, db } = createDatabase(testDatabaseUrl);
try {
  await migrate(db, { migrationsFolder: './migrations' });
} finally {
  await client.end();
}

function normalizedUrl(value: string): string {
  const parsed = new URL(value);
  parsed.hash = '';
  return parsed.toString();
}
