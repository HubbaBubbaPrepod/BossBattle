import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CommunityBossStateError,
  CommunityBossStore,
  CommunityBossNotFoundError,
  CommunityBossVersionConflictError,
  ServiceCommunityBossAccessError,
} from './community-boss-store.js';
import { createDatabase } from './client.js';
import { accountAccess, streamers } from './schema.js';
import type { StoredBossBarDocument } from './schema.js';

const inlineHpBar: StoredBossBarDocument = {
  mode: 'advanced',
  canvas: { aspectRatio: '16:9', safeArea: 0.05 },
  layers: [{ id: 'fill', type: 'fill', color: '#35d998', opacity: 0.7 }],
  animations: { hit: {}, criticalHit: {}, heal: {}, death: {} },
  accessibility: { highContrast: false, reducedMotionFallback: true },
};

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new CommunityBossStore(db);

describe('CommunityBossStore', () => {
  beforeEach(async () => {
    await db.execute(sql`truncate table community_bosses, streamers cascade`);
  });

  afterAll(async () => {
    await client.end();
  });

  it('rejects publication without a current service content grant inside the transaction', async () => {
    const authorId = await seedAccount('Author');
    const reviewerId = await seedAccount('Other');
    const draft = await createDraft(authorId);
    const pending = await store.submit({
      id: draft.id,
      authorStreamerId: authorId,
      expectedVersion: draft.version,
      now: '2026-10-19T00:00:00.000Z',
    });
    await expect(
      store.moderate({
        id: draft.id,
        reviewerStreamerId: reviewerId,
        decision: 'approve',
        expectedVersion: pending.version,
        now: '2026-10-19T00:01:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ServiceCommunityBossAccessError);
    expect(
      await store.getVisible({
        id: draft.id,
        requesterStreamerId: authorId,
        canModerate: false,
      }),
    ).toMatchObject({ status: 'pending', version: pending.version });
  });

  it('keeps drafts private until an operator approves the submission', async () => {
    const authorId = await seedAccount('Author');
    const operatorId = await seedAccount('Operator');
    const draft = await store.createDraft({
      authorStreamerId: authorId,
      name: 'Ash Tyrant',
      description: 'Born in the community archive.',
      baseMaximumHp: 5_000n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 2_500 },
      appearance: {
        accentColor: '#55aaee',
        hpBar: inlineHpBar,
        spriteLayers: [{ id: 'main', kind: 'boss', width: 70, rotation: 15 }],
        images: {
          idle: '/api/v1/public/media/10000000-0000-4000-8000-000000000001.png',
        },
        sounds: {},
      },
      now: '2026-09-24T06:00:00.000Z',
    });

    expect(draft).toMatchObject({ status: 'draft', version: 1n });
    await expect(store.listCatalog({ limit: 24 })).resolves.toMatchObject({
      items: [],
      nextCursor: null,
    });

    const pending = await store.submit({
      id: draft.id,
      authorStreamerId: authorId,
      expectedVersion: draft.version,
      now: '2026-09-24T06:01:00.000Z',
    });
    expect(pending).toMatchObject({ status: 'pending', version: 2n });
    await expect(store.listCatalog({ limit: 24 })).resolves.toMatchObject({
      items: [],
    });

    const approved = await store.moderate({
      id: draft.id,
      reviewerStreamerId: operatorId,
      decision: 'approve',
      expectedVersion: pending.version,
      now: '2026-09-24T06:02:00.000Z',
    });
    expect(approved).toMatchObject({
      status: 'approved',
      version: 3n,
    });
    expect(new Date(approved.publishedAt!).toISOString()).toBe(
      '2026-09-24T06:02:00.000Z',
    );
    const catalog = await store.listCatalog({ search: 'ash', limit: 24 });
    expect(catalog.items).toHaveLength(1);
    expect(catalog.items[0]?.appearance.hpBar).toEqual(inlineHpBar);
    expect(catalog.items[0]?.appearance.spriteLayers).toEqual([
      { id: 'main', kind: 'boss', width: 70, rotation: 15 },
    ]);
    expect(catalog.items[0]).toMatchObject({
      id: draft.id,
      authorDisplayName: 'Author',
      baseMaximumHp: 5_000n,
      appearance: {
        accentColor: '#55aaee',
        images: {
          idle: '/api/v1/public/media/10000000-0000-4000-8000-000000000001.png',
        },
      },
    });
  });

  it('allows rejected work to be edited and submitted again', async () => {
    const authorId = await seedAccount('Author');
    const operatorId = await seedAccount('Operator');
    const draft = await createDraft(authorId);
    const pending = await store.submit({
      id: draft.id,
      authorStreamerId: authorId,
      expectedVersion: draft.version,
      now: '2026-09-24T07:01:00.000Z',
    });
    const rejected = await store.moderate({
      id: draft.id,
      reviewerStreamerId: operatorId,
      decision: 'reject',
      note: 'Add a more specific description.',
      expectedVersion: pending.version,
      now: '2026-09-24T07:02:00.000Z',
    });

    const revised = await store.updateDraft({
      id: draft.id,
      authorStreamerId: authorId,
      name: 'Reforged Tyrant',
      description: 'A complete description for the archive.',
      baseMaximumHp: 7_500n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 3_000 },
      expectedVersion: rejected.version,
      now: '2026-09-24T07:03:00.000Z',
    });
    expect(revised).toMatchObject({
      status: 'draft',
      moderationNote: null,
      submittedAt: null,
      reviewedAt: null,
      version: 4n,
    });
    await expect(
      store.submit({
        id: draft.id,
        authorStreamerId: authorId,
        expectedVersion: revised.version,
        now: '2026-09-24T07:04:00.000Z',
      }),
    ).resolves.toMatchObject({ status: 'pending', version: 5n });
  });

  it('protects transitions with state and optimistic version checks', async () => {
    const authorId = await seedAccount('Author');
    const draft = await createDraft(authorId);
    const pending = await store.submit({
      id: draft.id,
      authorStreamerId: authorId,
      expectedVersion: draft.version,
      now: '2026-09-24T08:01:00.000Z',
    });

    await expect(
      store.submit({
        id: draft.id,
        authorStreamerId: authorId,
        expectedVersion: draft.version,
        now: '2026-09-24T08:02:00.000Z',
      }),
    ).rejects.toEqual(expect.any(CommunityBossVersionConflictError));
    await expect(
      store.updateDraft({
        id: draft.id,
        authorStreamerId: authorId,
        name: 'Cannot edit pending',
        baseMaximumHp: 100n,
        progressionPolicy: { kind: 'linear', growthBasisPoints: 1_000 },
        expectedVersion: pending.version,
        now: '2026-09-24T08:03:00.000Z',
      }),
    ).rejects.toEqual(expect.any(CommunityBossStateError));
  });

  it('keeps private dossiers visible only to the author and operators', async () => {
    const authorId = await seedAccount('Author');
    const otherId = await seedAccount('Other');
    const operatorId = await seedAccount('Operator');
    const draft = await createDraft(authorId);

    await expect(
      store.getVisible({
        id: draft.id,
        requesterStreamerId: authorId,
        canModerate: false,
      }),
    ).resolves.toMatchObject({ id: draft.id, status: 'draft' });
    await expect(
      store.getVisible({
        id: draft.id,
        requesterStreamerId: operatorId,
        canModerate: true,
      }),
    ).resolves.toMatchObject({ id: draft.id, status: 'draft' });
    await expect(
      store.getVisible({
        id: draft.id,
        requesterStreamerId: otherId,
        canModerate: false,
      }),
    ).rejects.toEqual(expect.any(CommunityBossNotFoundError));
  });

  it('pages only pending dossiers in submission order', async () => {
    const authorId = await seedAccount('Author');
    const reviewerId = await seedAccount('Reviewer');
    const olderDraft = await createDraft(authorId);
    const older = await store.submit({
      id: olderDraft.id,
      authorStreamerId: authorId,
      expectedVersion: olderDraft.version,
      now: '2026-09-24T09:00:00.000Z',
    });
    const newerDraft = await store.createDraft({
      authorStreamerId: authorId,
      name: 'Newer Tyrant',
      baseMaximumHp: 8_000n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 2_000 },
      now: '2026-09-24T09:30:00.000Z',
    });
    const newer = await store.submit({
      id: newerDraft.id,
      authorStreamerId: authorId,
      expectedVersion: newerDraft.version,
      now: '2026-09-24T10:00:00.000Z',
    });
    const approvedDraft = await store.createDraft({
      authorStreamerId: authorId,
      name: 'Approved Tyrant',
      baseMaximumHp: 9_000n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 1_500 },
      now: '2026-09-24T10:30:00.000Z',
    });
    const approvedPending = await store.submit({
      id: approvedDraft.id,
      authorStreamerId: authorId,
      expectedVersion: approvedDraft.version,
      now: '2026-09-24T11:00:00.000Z',
    });
    await store.moderate({
      id: approvedDraft.id,
      reviewerStreamerId: reviewerId,
      decision: 'approve',
      expectedVersion: approvedPending.version,
      now: '2026-09-24T11:01:00.000Z',
    });

    const firstPage = await store.listPending({ limit: 1 });
    expect(firstPage.items.map((item) => item.id)).toEqual([newer.id]);
    expect(firstPage.nextCursor).toEqual({
      submittedAt: expect.any(String),
      id: newer.id,
    });
    const secondPage = await store.listPending({
      limit: 1,
      before: firstPage.nextCursor!,
    });
    expect(secondPage.items.map((item) => item.id)).toEqual([older.id]);
    expect(secondPage.nextCursor).toBeNull();
  });
});

async function seedAccount(displayName: string): Promise<string> {
  const id = randomUUID();
  await db.insert(streamers).values({
    id,
    displayName,
    publicSlug: `${displayName.toLowerCase()}-${id}`,
  });
  if (displayName === 'Operator' || displayName === 'Reviewer')
    await db
      .insert(accountAccess)
      .values({ streamerId: id, role: 'member', serviceStaffRole: 'content' });
  return id;
}

async function createDraft(authorStreamerId: string) {
  return store.createDraft({
    authorStreamerId,
    name: 'Draft Tyrant',
    baseMaximumHp: 5_000n,
    progressionPolicy: { kind: 'linear', growthBasisPoints: 2_500 },
    now: '2026-09-24T07:00:00.000Z',
  });
}
