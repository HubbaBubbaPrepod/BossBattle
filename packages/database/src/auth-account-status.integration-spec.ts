import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthStore, AccountInactiveError } from './auth-store.js';
import { createDatabase } from './client.js';
import { streamers, accountAccess, dashboardSessions } from './schema.js';

const url =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
if (!new URL(url).pathname.endsWith('_test'))
  throw new Error('Disposable *_test database required.');
const { db, client } = createDatabase(url);
const store = new AuthStore(db);
const now = '2026-10-10T00:00:00Z';
const expiresAt = '2026-11-10T00:00:00Z';
describe('account status gates dashboard sessions', () => {
  beforeEach(async () => {
    await db.execute(sql`truncate table streamers cascade`);
  });
  afterAll(async () => {
    await client.end();
  });
  async function account(status = 'active') {
    const id = randomUUID();
    await db
      .insert(streamers)
      .values({ id, publicSlug: id, accountStatus: status });
    await db.insert(accountAccess).values({ streamerId: id, role: 'streamer' });
    return id;
  }
  it('issues and reads sessions only for active accounts', async () => {
    const streamerId = await account();
    await store.createSession({
      streamerId,
      sessionToken: 'active',
      now,
      expiresAt,
    });
    expect((await store.getSession('active', now))?.streamerId).toBe(
      streamerId,
    );
    expect(await store.getSession('active', expiresAt)).toBeUndefined();
  });
  it.each(['restricted', 'suspended', 'closed'])(
    'rejects new sessions for %s without inserting a token',
    async (status) => {
      const streamerId = await account(status);
      await expect(
        store.createSession({
          streamerId,
          sessionToken: 'denied',
          now,
          expiresAt,
        }),
      ).rejects.toBeInstanceOf(AccountInactiveError);
      expect(await db.select().from(dashboardSessions)).toHaveLength(0);
    },
  );
  it.each(['restricted', 'suspended', 'closed'])(
    'immediately stops accepting an existing session after %s',
    async (status) => {
      const streamerId = await account();
      await store.createSession({
        streamerId,
        sessionToken: 'existing',
        now,
        expiresAt,
      });
      await db
        .update(streamers)
        .set({ accountStatus: status })
        .where(eq(streamers.id, streamerId));
      expect(await store.getSession('existing', now)).toBeUndefined();
    },
  );
  it('does not create a session for a deleted or unknown account', async () => {
    await expect(
      store.createSession({
        streamerId: randomUUID(),
        sessionToken: 'missing',
        now,
        expiresAt,
      }),
    ).rejects.toBeInstanceOf(AccountInactiveError);
  });
});
