import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CommunityBossStore,
  CommunityBossVersionConflictError,
  ServiceCommunityBossAccessError,
} from './community-boss-store.js';
import { createDatabase } from './client.js';
import {
  accountAccess,
  communityBosses,
  serviceCommunityBossAudit,
  streamers,
} from './schema.js';

const url =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
if (!new URL(url).pathname.endsWith('_test'))
  throw new Error('Disposable *_test database required.');
const { db, client } = createDatabase(url);
const store = new CommunityBossStore(db);
async function account(role: string | null) {
  const id = randomUUID();
  await db
    .insert(streamers)
    .values({ id, publicSlug: id, displayName: 'Author' });
  await db
    .insert(accountAccess)
    .values({ streamerId: id, role: 'member', serviceStaffRole: role });
  return id;
}
describe('persisted service community queue', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table service_community_boss_audit, streamers cascade`,
    );
  });
  afterAll(async () => {
    await client.end();
  });
  async function pending(authorId: string) {
    const draft = await store.createDraft({
      authorStreamerId: authorId,
      name: 'Reviewed boss',
      baseMaximumHp: 9007199254740993n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
      now: '2026-10-19T00:00:00.000Z',
    });
    return store.submit({
      id: draft.id,
      authorStreamerId: authorId,
      expectedVersion: draft.version,
      now: '2026-10-19T00:01:00.000Z',
    });
  }

  it('rolls publication back if its audit record cannot be saved', async () => {
    const actorAccountId = await account('content');
    const boss = await pending(await account(null));
    await db.execute(
      sql`alter table service_community_boss_audit add constraint simulated_audit_failure check (decision <> 'approve')`,
    );
    try {
      await expect(
        store.moderate({
          id: boss.id,
          reviewerStreamerId: actorAccountId,
          decision: 'approve',
          expectedVersion: boss.version,
          now: '2026-10-19T00:02:00.000Z',
        }),
      ).rejects.toMatchObject({
        cause: { constraint_name: 'simulated_audit_failure' },
      });
      const [unchanged] = await db
        .select()
        .from(communityBosses)
        .where(eq(communityBosses.id, boss.id));
      expect(unchanged).toMatchObject({
        status: 'pending',
        version: 2n,
        reviewedAt: null,
        publishedAt: null,
      });
      expect(await db.select().from(serviceCommunityBossAudit)).toHaveLength(0);
    } finally {
      await db.execute(
        sql`alter table service_community_boss_audit drop constraint simulated_audit_failure`,
      );
    }
  });

  it('records one concurrent decision and retains the snapshot after account deletion', async () => {
    const actorAccountId = await account('content');
    const ownerId = await account('owner');
    const authorId = await account(null);
    const boss = await pending(authorId);
    const results = await Promise.allSettled(
      (['approve', 'reject'] as const).map((decision) =>
        store.moderate({
          id: boss.id,
          reviewerStreamerId: actorAccountId,
          decision,
          note: 'Reviewed',
          expectedVersion: boss.version,
          now: '2026-10-19T00:02:00.000Z',
        }),
      ),
    );
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const failed = results.find((result) => result.status === 'rejected');
    expect(
      failed?.status === 'rejected' ? failed.reason : undefined,
    ).toBeInstanceOf(CommunityBossVersionConflictError);
    const history = await store.listServiceDecisionHistory({
      actorAccountId,
      bossId: boss.id,
    });
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({
      actorAccountId,
      authorAccountId: authorId,
      previousVersion: 2n,
      nextVersion: 3n,
      submission: {
        name: 'Reviewed boss',
        baseMaximumHp: '9007199254740993',
        progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
      },
    });
    await db.delete(streamers).where(eq(streamers.id, authorId));
    await db.delete(streamers).where(eq(streamers.id, actorAccountId));
    const retained = await store.listServiceDecisionHistory({
      actorAccountId: ownerId,
      bossId: boss.id,
    });
    expect(retained.items).toEqual(history.items);
  });

  it('pages history by exact revision and scopes reads to the chosen boss and current grant', async () => {
    const actorAccountId = await account('content');
    const authorId = await account(null);
    const bossId = randomUUID();
    const submission = {
      name: 'Audited',
      description: '',
      baseMaximumHp: '1',
      progressionPolicy: { kind: 'linear' as const, growthBasisPoints: 0 },
      appearance: { accentColor: '#ff3b20', images: {}, sounds: {} },
      submittedAt: null,
    };
    await db.insert(serviceCommunityBossAudit).values(
      Array.from({ length: 27 }, (_, index) => ({
        id: randomUUID(),
        bossId,
        actorAccountId,
        authorAccountId: authorId,
        decision: 'approve' as const,
        previousVersion: BigInt(index * 2 + 1),
        nextVersion: BigInt(index * 2 + 2),
        submission,
        createdAt: '2026-10-19T00:00:00.123456Z',
      })),
    );
    await db.insert(serviceCommunityBossAudit).values({
      id: randomUUID(),
      bossId: randomUUID(),
      actorAccountId,
      authorAccountId: authorId,
      decision: 'approve',
      previousVersion: 100n,
      nextVersion: 101n,
      submission,
    });
    const first = await store.listServiceDecisionHistory({
      actorAccountId,
      bossId,
    });
    expect(first.items).toHaveLength(25);
    expect(first.items[0]?.previousVersion).toBe(53n);
    expect(first.nextCursor).toBe(5n);
    const last = await store.listServiceDecisionHistory({
      actorAccountId,
      bossId,
      beforeVersion: first.nextCursor!,
    });
    expect(last.items.map((item) => item.previousVersion)).toEqual([3n, 1n]);
    expect(last.nextCursor).toBeNull();
    await expect(
      store.listServiceDecisionHistory({ actorAccountId: authorId, bossId }),
    ).rejects.toBeInstanceOf(ServiceCommunityBossAccessError);
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, actorAccountId));
    await expect(
      store.listServiceDecisionHistory({ actorAccountId, bossId }),
    ).rejects.toBeInstanceOf(ServiceCommunityBossAccessError);
  });
  it('paginates tied microsecond timestamps, excludes non-pending and projects minimal data', async () => {
    const actorAccountId = await account('content');
    const ids = Array.from({ length: 27 }, () => randomUUID())
      .sort()
      .reverse();
    for (const id of ids)
      await db.insert(communityBosses).values({
        id,
        authorStreamerId: actorAccountId,
        name: 'Boss',
        description: 'Description',
        baseMaximumHp: 9007199254740993n,
        progressionPolicy: { kind: 'linear', growthBasisPoints: 0 },
        status: 'pending',
        submittedAt: '2026-10-11T00:00:00.123456Z',
      });
    await db.insert(communityBosses).values({
      id: randomUUID(),
      authorStreamerId: actorAccountId,
      name: 'Draft',
      baseMaximumHp: 100n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 0 },
      status: 'draft',
    });
    const first = await store.listServicePending({ actorAccountId });
    expect(first.items.map((row) => row.id)).toEqual(ids.slice(0, 25));
    expect(first.nextCursor?.submittedAt).toContain('123456');
    expect(first.items[0]!.baseMaximumHp).toBe(9007199254740993n);
    expect(Object.keys(first.items[0]!).sort()).toEqual(
      [
        'id',
        'authorStreamerId',
        'authorDisplayName',
        'name',
        'description',
        'baseMaximumHp',
        'version',
        'submittedAt',
      ].sort(),
    );
    const last = await store.listServicePending({
      actorAccountId,
      before: first.nextCursor!,
    });
    expect(last.items.map((row) => row.id)).toEqual(ids.slice(25));
    expect(last.nextCursor).toBeNull();
  });
  it.each(['owner', 'content'])(
    'permits active %s but rejects suspended and revoked grants',
    async (role) => {
      const actorAccountId = await account(role);
      expect(
        (await store.listServicePending({ actorAccountId })).items,
      ).toEqual([]);
      await db
        .update(streamers)
        .set({ accountStatus: 'suspended' })
        .where(eq(streamers.id, actorAccountId));
      await expect(
        store.listServicePending({ actorAccountId }),
      ).rejects.toBeInstanceOf(ServiceCommunityBossAccessError);
      await db
        .update(streamers)
        .set({ accountStatus: 'active' })
        .where(eq(streamers.id, actorAccountId));
      await db
        .update(accountAccess)
        .set({ serviceStaffRole: null })
        .where(eq(accountAccess.streamerId, actorAccountId));
      await expect(
        store.listServicePending({ actorAccountId }),
      ).rejects.toBeInstanceOf(ServiceCommunityBossAccessError);
    },
  );
  it.each([null, 'support', 'analyst'])(
    'rejects persisted %s grants',
    async (role) => {
      await expect(
        store.listServicePending({ actorAccountId: await account(role) }),
      ).rejects.toBeInstanceOf(ServiceCommunityBossAccessError);
    },
  );
});
