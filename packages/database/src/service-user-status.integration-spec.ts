import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AccountAccessStore,
  ServiceUserAccessError,
} from './account-access-store.js';
import { AuthStore } from './auth-store.js';
import { createDatabase } from './client.js';
import {
  accountAccess,
  dashboardSessions,
  serviceUserStatusAudit,
  streamers,
} from './schema.js';
const url =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
if (!new URL(url).pathname.endsWith('_test'))
  throw new Error('Disposable *_test database required.');
const { db, client } = createDatabase(url);
const store = new AccountAccessStore(db);
const auth = new AuthStore(db);
const now = '2026-10-10T00:00:00Z';
const expiresAt = '2026-11-10T00:00:00Z';
async function account(role: string | null = null, status = 'active') {
  const id = randomUUID();
  await db
    .insert(streamers)
    .values({ id, publicSlug: id, accountStatus: status });
  await db
    .insert(accountAccess)
    .values({ streamerId: id, serviceStaffRole: role });
  return id;
}
function change(
  actorAccountId: string,
  targetAccountId: string,
  status: 'active' | 'suspended' = 'suspended',
  expectedVersion = 0n,
) {
  return store.changeServiceUserStatus({
    actorAccountId,
    targetAccountId,
    status,
    expectedVersion,
    reason: '  Verified abuse report  ',
  });
}
describe('audited service account status', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table streamers, service_user_status_audit, service_staff_audit cascade`,
    );
  });
  afterAll(async () => {
    await client.end();
  });
  it('pages status decisions with stable timestamp ties, target filters and minimal durable rows', async () => {
    const owner = await account('owner'),
      target = await account(),
      other = await account();
    await change(owner, target);
    await change(owner, target, 'active', 1n);
    await change(owner, other);
    await db.update(serviceUserStatusAudit).set({ createdAt: now });
    const first = await store.listServiceUserStatusAudit({
      actorAccountId: owner,
      limit: 2,
    });
    const last = await store.listServiceUserStatusAudit({
      actorAccountId: owner,
      limit: 2,
      before: first.nextCursor!,
    });
    expect(first.items).toHaveLength(2);
    expect(last.items).toHaveLength(1);
    expect(last.nextCursor).toBeNull();
    expect(
      new Set([...first.items, ...last.items].map((row) => row.id)).size,
    ).toBe(3);
    expect(Object.keys(first.items[0]!).sort()).toEqual(
      [
        'id',
        'actorAccountId',
        'targetAccountId',
        'previousStatus',
        'nextStatus',
        'previousVersion',
        'nextVersion',
        'reason',
        'createdAt',
      ].sort(),
    );
    const filtered = await store.listServiceUserStatusAudit({
      actorAccountId: owner,
      limit: 1,
      targetAccountId: target,
    });
    const next = await store.listServiceUserStatusAudit({
      actorAccountId: owner,
      limit: 1,
      targetAccountId: target,
      before: filtered.nextCursor!,
    });
    expect(filtered.items[0]!.targetAccountId).toBe(target);
    expect(next.items[0]!.targetAccountId).toBe(target);
    expect(next.nextCursor).toBeNull();
    const otherRow = [...first.items, ...last.items].find(
      (row) => row.targetAccountId === other,
    )!;
    await expect(
      store.listServiceUserStatusAudit({
        actorAccountId: owner,
        limit: 25,
        targetAccountId: target,
        before: otherRow.id,
      }),
    ).rejects.toThrow('Invalid audit cursor');
    await expect(
      store.listServiceUserStatusAudit({
        actorAccountId: owner,
        limit: 25,
        before: randomUUID(),
      }),
    ).rejects.toThrow('Invalid audit cursor');
    expect(
      (
        await store.listServiceUserStatusAudit({
          actorAccountId: owner,
          limit: 25,
          targetAccountId: randomUUID(),
        })
      ).items,
    ).toEqual([]);
    await db.delete(streamers).where(eq(streamers.id, target));
    expect(
      (
        await store.listServiceUserStatusAudit({
          actorAccountId: owner,
          limit: 25,
          targetAccountId: target,
        })
      ).items,
    ).toHaveLength(2);
  });
  it.each([null, 'support', 'content', 'analyst'])(
    'denies internal status audit to %s',
    async (role) => {
      await expect(
        store.listServiceUserStatusAudit({
          actorAccountId: await account(role),
          limit: 25,
        }),
      ).rejects.toThrow('user_owner_required');
    },
  );
  it('rechecks revoked and inactive audit actors', async () => {
    const owner = await account('owner');
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, owner));
    await expect(
      store.listServiceUserStatusAudit({ actorAccountId: owner, limit: 25 }),
    ).rejects.toThrow('user_owner_required');
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'owner' })
      .where(eq(accountAccess.streamerId, owner));
    await db
      .update(streamers)
      .set({ accountStatus: 'suspended' })
      .where(eq(streamers.id, owner));
    await expect(
      store.listServiceUserStatusAudit({ actorAccountId: owner, limit: 25 }),
    ).rejects.toThrow('user_owner_required');
  });
  it.each([0, 101, 1.5])('rejects invalid audit limit %s', async (limit) => {
    await expect(
      store.listServiceUserStatusAudit({ actorAccountId: randomUUID(), limit }),
    ).rejects.toBeInstanceOf(RangeError);
  });
  it.each(['owner', 'support'])(
    'reads a minimal inactive account snapshot for %s',
    async (role) => {
      const actorAccountId = await account(role),
        targetAccountId = await account(null, 'suspended');
      const snapshot = await store.getServiceUserStatus({
        actorAccountId,
        targetAccountId,
      });
      expect(snapshot).toEqual({
        accountId: targetAccountId,
        displayName: '',
        publicSlug: targetAccountId,
        accountStatus: 'suspended',
        version: 0n,
      });
      expect(
        await store.getServiceUserStatus({
          actorAccountId,
          targetAccountId: randomUUID(),
        }),
      ).toBeUndefined();
    },
  );
  it.each([null, 'content', 'analyst'])(
    'denies status snapshot access for %s',
    async (role) => {
      const actorAccountId = await account(role),
        targetAccountId = await account();
      await expect(
        store.getServiceUserStatus({ actorAccountId, targetAccountId }),
      ).rejects.toBeInstanceOf(ServiceUserAccessError);
    },
  );
  it('rechecks inactive and revoked status-read actors', async () => {
    const actorAccountId = await account('support', 'suspended'),
      targetAccountId = await account();
    await expect(
      store.getServiceUserStatus({ actorAccountId, targetAccountId }),
    ).rejects.toBeInstanceOf(ServiceUserAccessError);
    await db
      .update(streamers)
      .set({ accountStatus: 'active' })
      .where(eq(streamers.id, actorAccountId));
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, actorAccountId));
    await expect(
      store.getServiceUserStatus({ actorAccountId, targetAccountId }),
    ).rejects.toBeInstanceOf(ServiceUserAccessError);
  });
  it('suspends and restores atomically, preserving grants but deleting sessions permanently', async () => {
    const owner = await account('owner');
    const target = await account('support');
    await auth.createSession({
      streamerId: target,
      sessionToken: 'old',
      now,
      expiresAt,
    });
    expect(await change(owner, target)).toEqual({
      status: 'suspended',
      version: 1n,
      changed: true,
    });
    expect(await auth.getSession('old', now)).toBeUndefined();
    expect(await db.select().from(dashboardSessions)).toHaveLength(0);
    expect(await store.getServiceStaffRole(target)).toBeUndefined();
    expect(await change(owner, target, 'active', 1n)).toEqual({
      status: 'active',
      version: 2n,
      changed: true,
    });
    expect(await auth.getSession('old', now)).toBeUndefined();
    expect(await store.getServiceStaffRole(target)).toBe('support');
    const rows = await db
      .select()
      .from(serviceUserStatusAudit)
      .orderBy(serviceUserStatusAudit.previousVersion);
    expect(
      rows.map((row) => [
        row.previousStatus,
        row.nextStatus,
        row.previousVersion,
        row.nextVersion,
      ]),
    ).toEqual([
      ['active', 'suspended', 0n, 1n],
      ['suspended', 'active', 1n, 2n],
    ]);
    expect(
      rows.every(
        (row) =>
          row.reason === 'Verified abuse report' &&
          row.actorAccountId === owner &&
          row.targetAccountId === target,
      ),
    ).toBe(true);
  });
  it.each([null, 'support', 'content', 'analyst'])(
    'denies status mutation by %s',
    async (role) => {
      const actor = await account(role),
        target = await account();
      await expect(change(actor, target)).rejects.toMatchObject({
        code: 'user_owner_required',
      });
      expect(await db.select().from(serviceUserStatusAudit)).toHaveLength(0);
    },
  );
  it('rejects a suspended or revoked owner', async () => {
    const actor = await account('owner', 'suspended'),
      target = await account();
    await expect(change(actor, target)).rejects.toMatchObject({
      code: 'user_owner_required',
    });
    await db
      .update(streamers)
      .set({ accountStatus: 'active' })
      .where(eq(streamers.id, actor));
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, actor));
    await expect(change(actor, target)).rejects.toMatchObject({
      code: 'user_owner_required',
    });
  });
  it('protects the last active owner and prohibits self-status changes even with another owner', async () => {
    const actor = await account('owner');
    await expect(change(actor, actor)).rejects.toMatchObject({
      code: 'user_last_owner',
    });
    await account('owner');
    await expect(change(actor, actor)).rejects.toMatchObject({
      code: 'user_self_status_change',
    });
  });
  it('does not reopen a closed account or mutate a missing one', async () => {
    const actor = await account('owner'),
      target = await account(null, 'closed');
    await expect(change(actor, target, 'active')).rejects.toMatchObject({
      code: 'user_target_closed',
    });
    await expect(change(actor, randomUUID())).rejects.toMatchObject({
      code: 'user_target_not_found',
    });
  });
  it('leaves matching-status requests unchanged and unaudited', async () => {
    const actor = await account('owner'),
      target = await account();
    expect(await change(actor, target, 'active')).toEqual({
      status: 'active',
      version: 0n,
      changed: false,
    });
    expect(await db.select().from(serviceUserStatusAudit)).toHaveLength(0);
  });
  it('rejects stale versions including ABA without deleting sessions or changing the target', async () => {
    const actor = await account('owner'),
      target = await account();
    await change(actor, target);
    await change(actor, target, 'active', 1n);
    await auth.createSession({
      streamerId: target,
      sessionToken: 'new',
      now,
      expiresAt,
    });
    await expect(change(actor, target)).rejects.toMatchObject({
      code: 'user_status_version_conflict',
    });
    expect((await auth.getSession('new', now))?.streamerId).toBe(target);
    expect(await db.select().from(serviceUserStatusAudit)).toHaveLength(2);
  });
  it('serializes competing expected-version changes across transactions', async () => {
    const actor = await account('owner'),
      target = await account();
    const results = await Promise.allSettled([
      change(actor, target),
      change(actor, target),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { code: 'user_status_version_conflict' } });
    expect(await db.select().from(serviceUserStatusAudit)).toHaveLength(1);
  });
  it('leaves no usable token when session issuance races suspension', async () => {
    const actor = await account('owner'),
      target = await account();
    const results = await Promise.allSettled([
      auth.createSession({
        streamerId: target,
        sessionToken: 'racing',
        now,
        expiresAt,
      }),
      change(actor, target),
    ]);
    expect(results[1].status).toBe('fulfilled');
    expect(await auth.getSession('racing', now)).toBeUndefined();
    expect(await db.select().from(dashboardSessions)).toHaveLength(0);
  });
  it('preserves the active-owner invariant when owners suspend each other concurrently', async () => {
    const first = await account('owner'),
      second = await account('owner');
    const results = await Promise.allSettled([
      change(first, second),
      change(second, first),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { code: 'user_owner_required' } });
  });
  it('rejects empty reasons before any write', async () => {
    const actor = await account('owner'),
      target = await account();
    await expect(
      store.changeServiceUserStatus({
        actorAccountId: actor,
        targetAccountId: target,
        status: 'suspended',
        expectedVersion: 0n,
        reason: ' ',
      }),
    ).rejects.toBeInstanceOf(RangeError);
    expect(await db.select().from(serviceUserStatusAudit)).toHaveLength(0);
  });
  it('rolls back the status and session deletion if the audit insert fails', async () => {
    const actor = await account('owner'),
      target = await account();
    await auth.createSession({
      streamerId: target,
      sessionToken: 'rollback',
      now,
      expiresAt,
    });
    // Disposable test DB only. Force failure after the status update and token deletion.
    await db.execute(
      sql`alter table service_user_status_audit add constraint test_reject_audit check (reason <> 'Verified abuse report')`,
    );
    try {
      await expect(change(actor, target)).rejects.toThrow();
      const [row] = await db
        .select()
        .from(streamers)
        .where(eq(streamers.id, target));
      expect(row?.accountStatus).toBe('active');
      expect(row?.accountStatusVersion).toBe(0n);
      expect((await auth.getSession('rollback', now))?.streamerId).toBe(target);
      expect(await db.select().from(serviceUserStatusAudit)).toHaveLength(0);
    } finally {
      await db.execute(
        sql`alter table service_user_status_audit drop constraint test_reject_audit`,
      );
    }
  });
});
