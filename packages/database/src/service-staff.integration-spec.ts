import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AccountAccessStore,
  ServiceStaffChangeError,
} from './account-access-store.js';
import { createDatabase } from './client.js';
import { accountAccess, streamers, serviceStaffAudit } from './schema.js';

const { client, db } = createDatabase(
  process.env.TEST_DATABASE_URL ??
    'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test',
);
const store = new AccountAccessStore(db);
describe('persisted service staff roles', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table streamers, service_staff_audit cascade`,
    );
  });
  afterAll(async () => {
    await client.end();
  });
  async function account() {
    const id = randomUUID();
    await db
      .insert(streamers)
      .values({ id, twitchBroadcasterId: id, publicSlug: id });
    await store.ensureMember(id, new Date().toISOString());
    return id;
  }
  async function owner() {
    const id = await account();
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'owner' })
      .where(eq(accountAccess.streamerId, id));
    return id;
  }

  it('paginates audit ties without duplicates and filters a target', async () => {
    const actorAccountId = await owner();
    const targetAccountId = await account();
    const other = await account();
    const ids = Array.from({ length: 5 }, () => randomUUID())
      .sort()
      .reverse();
    await db.insert(serviceStaffAudit).values(
      ids.map((id, index) => ({
        id,
        actorAccountId,
        targetAccountId: index === 4 ? other : targetAccountId,
        previousRole: null,
        nextRole: 'support',
        previousVersion: 0n,
        nextVersion: 1n,
        reason: 'page test',
        createdAt: '2026-10-03T09:00:00.123456Z',
      })),
    );
    const first = await store.listServiceStaffAudit({
      actorAccountId,
      limit: 2,
    });
    expect(first.items.map((row) => row.id)).toEqual(ids.slice(0, 2));
    expect(first.nextCursor).toBe(ids[1]);
    // A newer insertion must not shift offsets or duplicate an already read row.
    await db.insert(serviceStaffAudit).values({
      id: randomUUID(),
      actorAccountId,
      targetAccountId,
      previousRole: null,
      nextRole: 'content',
      previousVersion: 0n,
      nextVersion: 1n,
      reason: 'new entry',
      createdAt: '2026-10-03T09:00:01Z',
    });
    const second = await store.listServiceStaffAudit({
      actorAccountId,
      limit: 2,
      before: first.nextCursor!,
    });
    expect(second.items.map((row) => row.id)).toEqual(ids.slice(2, 4));
    const third = await store.listServiceStaffAudit({
      actorAccountId,
      limit: 2,
      before: second.nextCursor!,
    });
    expect(third.items.map((row) => row.id)).toEqual(ids.slice(4));
    expect(third.nextCursor).toBeNull();
    const filtered = await store.listServiceStaffAudit({
      actorAccountId,
      limit: 100,
      targetAccountId: other,
    });
    expect(filtered.items.map((row) => row.id)).toEqual([ids[4]]);
    expect(filtered.nextCursor).toBeNull();
  });

  it('rejects audit reads after owner revocation and invalid cursors/limits', async () => {
    const actorAccountId = await owner();
    await expect(
      store.listServiceStaffAudit({ actorAccountId, limit: 101 }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      store.listServiceStaffAudit({
        actorAccountId,
        limit: 1,
        before: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(RangeError);
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'support' })
      .where(eq(accountAccess.streamerId, actorAccountId));
    await expect(
      store.listServiceStaffAudit({ actorAccountId, limit: 1 }),
    ).rejects.toMatchObject({ code: 'staff_owner_required' });
  });

  it('atomically grants/revokes staff rights with versions and audit', async () => {
    const actorAccountId = await owner();
    const targetAccountId = await account();
    const input = {
      actorAccountId,
      targetAccountId,
      reason: '  Support onboarding  ',
    };
    expect(
      await store.changeServiceStaffRole({
        ...input,
        role: 'support',
        expectedVersion: 0n,
      }),
    ).toEqual({ role: 'support', version: 1n, changed: true });
    expect(await store.getServiceStaffRole(targetAccountId)).toBe('support');
    expect(
      await store.changeServiceStaffRole({
        ...input,
        role: 'support',
        expectedVersion: 1n,
      }),
    ).toEqual({ role: 'support', version: 1n, changed: false });
    expect(
      await store.changeServiceStaffRole({
        ...input,
        role: null,
        expectedVersion: 1n,
      }),
    ).toEqual({ role: null, version: 2n, changed: true });
    const audit = await db
      .select()
      .from(serviceStaffAudit)
      .orderBy(serviceStaffAudit.nextVersion);
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({
      actorAccountId,
      targetAccountId,
      previousRole: null,
      nextRole: 'support',
      previousVersion: 0n,
      nextVersion: 1n,
      reason: 'Support onboarding',
    });
    expect(audit[1]).toMatchObject({
      previousRole: 'support',
      nextRole: null,
      previousVersion: 1n,
      nextVersion: 2n,
    });
  });

  it('rejects stale grants even after the role returns to null', async () => {
    const actorAccountId = await owner();
    const targetAccountId = await account();
    const input = { actorAccountId, targetAccountId, reason: 'change' };
    await store.changeServiceStaffRole({
      ...input,
      role: 'content',
      expectedVersion: 0n,
    });
    await store.changeServiceStaffRole({
      ...input,
      role: null,
      expectedVersion: 1n,
    });
    await expect(
      store.changeServiceStaffRole({
        ...input,
        role: 'owner',
        expectedVersion: 0n,
      }),
    ).rejects.toMatchObject({ code: 'staff_version_conflict' });
    expect(await store.getServiceStaffRole(targetAccountId)).toBeUndefined();
    expect(await db.select().from(serviceStaffAudit)).toHaveLength(2);
  });

  it('protects the last owner under concurrent changes from separate transactions', async () => {
    const a = await owner();
    const b = await owner();
    const results = await Promise.allSettled(
      [a, b].map((id) =>
        store.changeServiceStaffRole({
          actorAccountId: id,
          targetAccountId: id,
          role: null,
          expectedVersion: 0n,
          reason: 'step down',
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(
      (await db.select().from(accountAccess)).filter(
        (row) => row.serviceStaffRole === 'owner',
      ),
    ).toHaveLength(1);
    expect(await db.select().from(serviceStaffAudit)).toHaveLength(1);
  });

  it('rechecks revoked owners inside the mutation transaction', async () => {
    const a = await owner();
    const b = await owner();
    const target = await account();
    await store.changeServiceStaffRole({
      actorAccountId: a,
      targetAccountId: b,
      role: 'support',
      expectedVersion: 0n,
      reason: 'revoked ownership',
    });
    await expect(
      store.changeServiceStaffRole({
        actorAccountId: b,
        targetAccountId: target,
        role: 'owner',
        expectedVersion: 0n,
        reason: 'stale admitted request',
      }),
    ).rejects.toMatchObject({ code: 'staff_owner_required' });
    expect(await store.getServiceStaffRole(target)).toBeUndefined();
    expect(await db.select().from(serviceStaffAudit)).toHaveLength(1);
  });

  it('rolls back role changes when inserting the audit fails', async () => {
    const actorAccountId = await owner();
    const targetAccountId = await account();
    // Test-only check forces an audit write failure after the role update.
    await db.execute(
      sql`alter table service_staff_audit add constraint test_deny_audit check (false) not valid`,
    );
    try {
      await expect(
        store.changeServiceStaffRole({
          actorAccountId,
          targetAccountId,
          role: 'support',
          expectedVersion: 0n,
          reason: 'audit failure',
        }),
      ).rejects.toThrow();
      expect(await store.getServiceStaffAccount(targetAccountId)).toMatchObject(
        { role: null, version: 0n },
      );
      expect(await db.select().from(serviceStaffAudit)).toHaveLength(0);
    } finally {
      await db.execute(
        sql`alter table service_staff_audit drop constraint test_deny_audit`,
      );
    }
  });

  it('denies inactive grant targets and missing targets without audit writes', async () => {
    const actorAccountId = await owner();
    const targetAccountId = await account();
    await db
      .update(streamers)
      .set({ accountStatus: 'suspended' })
      .where(eq(streamers.id, targetAccountId));
    const input = {
      actorAccountId,
      targetAccountId,
      role: 'support' as const,
      expectedVersion: 0n,
      reason: 'change',
    };
    await expect(store.changeServiceStaffRole(input)).rejects.toMatchObject({
      code: 'staff_target_inactive',
    });
    await expect(
      store.changeServiceStaffRole({ ...input, targetAccountId: randomUUID() }),
    ).rejects.toBeInstanceOf(ServiceStaffChangeError);
    expect(await db.select().from(serviceStaffAudit)).toHaveLength(0);
  });
  it('grants no staff role to new members or legacy operators', async () => {
    const id = await account();
    expect(await store.getServiceStaffRole(id)).toBeUndefined();
    await db
      .update(accountAccess)
      .set({ role: 'operator' })
      .where(eq(accountAccess.streamerId, id));
    expect(await store.getServiceStaffRole(id)).toBeUndefined();
  });
  it.each(['owner', 'support', 'content', 'analyst'])(
    'reads explicit %s grants and immediate revocation',
    async (role) => {
      const id = await account();
      await db
        .update(accountAccess)
        .set({ serviceStaffRole: role })
        .where(eq(accountAccess.streamerId, id));
      expect(await store.getServiceStaffRole(id)).toBe(role);
      await db
        .update(accountAccess)
        .set({ serviceStaffRole: null })
        .where(eq(accountAccess.streamerId, id));
      expect(await store.getServiceStaffRole(id)).toBeUndefined();
    },
  );
  it.each(['restricted', 'suspended', 'closed'])(
    'denies %s accounts despite a stored owner grant',
    async (accountStatus) => {
      const id = await account();
      await db
        .update(accountAccess)
        .set({ serviceStaffRole: 'owner' })
        .where(eq(accountAccess.streamerId, id));
      await db
        .update(streamers)
        .set({ accountStatus })
        .where(eq(streamers.id, id));
      expect(await store.getServiceStaffRole(id)).toBeUndefined();
      expect(await store.getServiceStaffRole(randomUUID())).toBeUndefined();
    },
  );
  it('rejects unrecognized staff role values in the database', async () => {
    const id = await account();
    await expect(
      db
        .update(accountAccess)
        .set({ serviceStaffRole: 'superadmin' })
        .where(eq(accountAccess.streamerId, id)),
    ).rejects.toThrow();
  });
});
