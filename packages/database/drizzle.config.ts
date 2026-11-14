import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './migrations',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle',
  },
  strict: true,
  verbose: true,
});
