import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CommunityBossStateError,
  CommunityBossVersionConflictError,
  CommunityBossNotFoundError,
  type DashboardSession,
} from '@boss-battle/database';
import {
  CommunityBossesController,
  CommunityBossModerationController,
} from './community-bosses.controller.js';
import { DatabaseService } from './database.service.js';

describe('CommunityBossesController', () => {
  const communityBossStore = {
    listCatalog: vi.fn(),
    listOwned: vi.fn(),
    getVisible: vi.fn(),
    listPending: vi.fn(),
    createDraft: vi.fn(),
    updateDraft: vi.fn(),
    submit: vi.fn(),
    moderate: vi.fn(),
  };
  const getServiceStaffRole = vi.fn().mockResolvedValue(undefined);
  const database = {
    communityBossStore,
    accountAccessStore: { getServiceStaffRole },
  } as unknown as DatabaseService;
  let controller: CommunityBossesController;

  beforeEach(() => {
    vi.clearAllMocks();
    getServiceStaffRole.mockResolvedValue(undefined);
    controller = new CommunityBossesController(database);
  });

  it('serializes catalog values and emits an opaque continuation cursor', async () => {
    communityBossStore.listCatalog.mockResolvedValue({
      items: [
        boss({ status: 'approved', publishedAt: '2026-09-24 08:00:00+00' }),
      ],
      nextCursor: {
        publishedAt: '2026-09-24 08:00:00+00',
        id: '10000000-0000-4000-8000-000000000010',
      },
    });

    const result = await controller.list(' tyrant ', '12');

    expect(communityBossStore.listCatalog).toHaveBeenCalledWith({
      search: ' tyrant ',
      limit: 12,
    });
    expect(result).toMatchObject({
      items: [
        {
          baseMaximumHp: '5000',
          progressionPolicy: {
            kind: 'linear',
            growthBasisPoints: 2500,
          },
          version: '1',
        },
      ],
      page: { hasMore: true },
    });
    expect(result.page.nextCursor).toEqual(expect.any(String));
  });

  it('creates an account-owned draft without requiring streamer access', async () => {
    communityBossStore.createDraft.mockResolvedValue(boss());
    await controller.create(session('member'), input());
    expect(communityBossStore.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        authorStreamerId: '10000000-0000-4000-8000-000000000001',
        name: 'Ash Tyrant',
        baseMaximumHp: 5_000n,
      }),
    );
  });

  it('returns a visible boss with caller-specific permissions', async () => {
    communityBossStore.getVisible.mockResolvedValue(
      boss({ status: 'rejected', moderationNote: 'Уточните описание.' }),
    );

    const result = await controller.get(
      session('member'),
      '10000000-0000-4000-8000-000000000010',
    );

    expect(communityBossStore.getVisible).toHaveBeenCalledWith({
      id: '10000000-0000-4000-8000-000000000010',
      requesterStreamerId: '10000000-0000-4000-8000-000000000001',
      canModerate: false,
    });
    expect(result.permissions).toEqual({
      canEdit: true,
      canModerate: false,
      canImport: false,
    });
  });

  it('maps an invisible private boss to not found', async () => {
    communityBossStore.getVisible.mockRejectedValue(
      new CommunityBossNotFoundError(),
    );

    await expect(
      controller.get(session('member'), '10000000-0000-4000-8000-000000000010'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'community_boss_not_found' }),
    });
  });

  it('maps stale and illegal transitions to explicit conflicts', async () => {
    communityBossStore.submit.mockRejectedValueOnce(
      new CommunityBossVersionConflictError(3n),
    );
    await expect(
      controller.submit(
        session('member'),
        '10000000-0000-4000-8000-000000000010',
        { expectedVersion: '1' },
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'community_boss_version_conflict',
        currentVersion: '3',
      }),
    });

    communityBossStore.submit.mockRejectedValueOnce(
      new CommunityBossStateError('pending'),
    );
    await expect(
      controller.submit(
        session('member'),
        '10000000-0000-4000-8000-000000000010',
        { expectedVersion: '3' },
      ),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'community_boss_state_conflict',
        currentStatus: 'pending',
      }),
    });
  });

  it('passes operator identity into moderation', async () => {
    communityBossStore.moderate.mockResolvedValue(
      boss({ status: 'approved', version: 3n }),
    );
    const moderation = new CommunityBossModerationController(database);
    await moderation.moderate(
      session('operator'),
      '10000000-0000-4000-8000-000000000010',
      { decision: 'approve', expectedVersion: '2' },
    );
    expect(communityBossStore.moderate).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewerStreamerId: '10000000-0000-4000-8000-000000000001',
        decision: 'approve',
        expectedVersion: 2n,
      }),
    );
  });

  it('serializes the operator queue with its own continuation cursor', async () => {
    communityBossStore.listPending.mockResolvedValue({
      items: [
        boss({
          status: 'pending',
          submittedAt: '2026-09-24T09:00:00.000Z',
        }),
      ],
      nextCursor: {
        submittedAt: '2026-09-24T09:00:00.000Z',
        id: '10000000-0000-4000-8000-000000000010',
      },
    });
    const moderation = new CommunityBossModerationController(database);

    const result = await moderation.list('10');

    expect(communityBossStore.listPending).toHaveBeenCalledWith({ limit: 10 });
    expect(result.items[0]).toMatchObject({
      status: 'pending',
      baseMaximumHp: '5000',
      version: '1',
    });
    expect(result.page).toEqual({
      hasMore: true,
      nextCursor: expect.any(String),
    });
  });
});

function session(accessRole: DashboardSession['accessRole']): DashboardSession {
  return {
    streamerId: '10000000-0000-4000-8000-000000000001',
    displayName: 'Archive User',
    twitchBroadcasterId: null,
    twitchLogin: null,
    twitchDisplayName: null,
    publicSlug: 'archive-user',
    accessRole,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}

function input() {
  return {
    name: 'Ash Tyrant',
    description: 'Community boss.',
    baseMaximumHp: '5000',
    progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
  };
}

function boss(overrides: Record<string, unknown> = {}) {
  return {
    id: '10000000-0000-4000-8000-000000000010',
    authorStreamerId: '10000000-0000-4000-8000-000000000001',
    authorDisplayName: 'Archive User',
    name: 'Ash Tyrant',
    description: 'Community boss.',
    baseMaximumHp: 5_000n,
    progressionPolicy: { kind: 'linear' as const, growthBasisPoints: 2_500 },
    status: 'draft' as const,
    moderationNote: null,
    submittedAt: null,
    reviewedAt: null,
    publishedAt: null,
    version: 1n,
    createdAt: '2026-09-24 08:00:00+00',
    updatedAt: '2026-09-24 08:00:00+00',
    ...overrides,
  };
}
