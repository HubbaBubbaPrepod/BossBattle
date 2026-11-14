import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AccountAccessStore,
  ServiceUserAccessError,
} from './account-access-store.js';
import { createDatabase } from './client.js';
import { accountAccess, streamers } from './schema.js';

const url =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
if (!new URL(url).pathname.endsWith('_test'))
  throw new Error('Disposable *_test database required.');
const { db, client } = createDatabase(url);
const store = new AccountAccessStore(db);
async function account(name: string, staff: string | null = null) {
  const id = randomUUID();
  await db.insert(streamers).values({ id, publicSlug: id, displayName: name });
  await db
    .insert(accountAccess)
    .values({ streamerId: id, role: 'member', serviceStaffRole: staff });
  return id;
}
describe('minimal service user search', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table streamers, service_staff_audit cascade`,
    );
  });
  afterAll(async () => {
    await client.end();
  });
  it('paginates literal case-insensitive prefixes with no secret or staff fields', async () => {
    const actorAccountId = await account('operator', 'support');
    const ids = [];
    for (let i = 0; i < 27; i++) ids.push(await account(`Demo person ${i}`));
    ids.sort();
    await account('not a match');
    const first = await store.searchServiceUsers({ actorAccountId, q: 'dEMo' });
    expect(first.items.map((row) => row.accountId)).toEqual(ids.slice(0, 25));
    expect(first.nextCursor).toBe(ids[24]);
    const last = await store.searchServiceUsers({
      actorAccountId,
      q: 'demo',
      after: first.nextCursor!,
    });
    expect(last.items.map((row) => row.accountId)).toEqual(ids.slice(25));
    expect(last.nextCursor).toBeNull();
    expect(Object.keys(first.items[0]!).sort()).toEqual(
      [
        'accountId',
        'displayName',
        'publicSlug',
        'twitchLogin',
        'accountStatus',
        'accessRole',
      ].sort(),
    );
  });
  it('escapes percent, underscore and backslash and accepts exact UUIDs', async () => {
    const actorAccountId = await account('operator', 'owner');
    const literal = await account('abc%_\\literal');
    await account('abcXXanything');
    expect(
      (
        await store.searchServiceUsers({ actorAccountId, q: 'abc%_\\' })
      ).items.map((row) => row.accountId),
    ).toEqual([literal]);
    expect(
      (
        await store.searchServiceUsers({
          actorAccountId,
          q: literal.toUpperCase(),
        })
      ).items[0]?.accountId,
    ).toBe(literal);
  });
  it('searches slugs and Twitch logins and retains inactive accounts for support', async () => {
    const actorAccountId = await account('operator', 'support');
    const a = await account('other');
    const b = await account('another');
    await db
      .update(streamers)
      .set({ publicSlug: 'lookup-slug', accountStatus: 'suspended' })
      .where(eq(streamers.id, a));
    await db
      .update(streamers)
      .set({ twitchLogin: 'lookup-twitch' })
      .where(eq(streamers.id, b));
    expect(
      (await store.searchServiceUsers({ actorAccountId, q: 'LOOKUP' })).items
        .map((row) => row.accountId)
        .sort(),
    ).toEqual([a, b].sort());
  });
  it.each([null, 'analyst', 'content'])(
    'denies insufficient roles %s',
    async (staff) => {
      const actorAccountId = await account('operator', staff);
      await expect(
        store.searchServiceUsers({ actorAccountId, q: 'demo' }),
      ).rejects.toBeInstanceOf(ServiceUserAccessError);
    },
  );
  it('rechecks revoked and suspended actors', async () => {
    const actorAccountId = await account('operator', 'owner');
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, actorAccountId));
    await expect(
      store.searchServiceUsers({ actorAccountId, q: 'demo' }),
    ).rejects.toBeInstanceOf(ServiceUserAccessError);
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'owner' })
      .where(eq(accountAccess.streamerId, actorAccountId));
    await db
      .update(streamers)
      .set({ accountStatus: 'suspended' })
      .where(eq(streamers.id, actorAccountId));
    await expect(
      store.searchServiceUsers({ actorAccountId, q: 'demo' }),
    ).rejects.toBeInstanceOf(ServiceUserAccessError);
  });
});
