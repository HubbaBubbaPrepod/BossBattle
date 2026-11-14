import { randomBytes } from 'node:crypto';
import { AccountAccessStore } from './account-access-store.js';
import { createDatabase } from './client.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle';
const lifetimeDays = readLifetimeDays(process.argv[2]);
const now = new Date();
const expiresAt = new Date(
  now.getTime() + lifetimeDays * 24 * 60 * 60 * 1_000,
).toISOString();
const code = formatCode(randomBytes(12).toString('hex').toUpperCase());
const connection = createDatabase(databaseUrl);

try {
  const store = new AccountAccessStore(connection.db);
  await store.createStreamerInvite({
    code,
    expiresAt,
    now: now.toISOString(),
  });
  process.stdout.write(`${code}\nexpires: ${expiresAt}\n`);
} finally {
  await connection.client.end();
}

function readLifetimeDays(value: string | undefined): number {
  if (value === undefined) return 7;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
    throw new Error('Invite lifetime must be an integer from 1 to 365 days.');
  }
  return parsed;
}

function formatCode(value: string): string {
  return `BB-${value.match(/.{1,6}/g)?.join('-') ?? value}`;
}
