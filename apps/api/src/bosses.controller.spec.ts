import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BossVersionConflictError,
  type DashboardSession,
} from '@boss-battle/database';
import { BattlesService } from './battles.service.js';
import { BossesController } from './bosses.controller.js';
import { DatabaseService } from './database.service.js';

describe('BossesController queue', () => {
  const bossStore = {
    updateQueue: vi.fn(),
    getBoss: vi.fn(),
    updateBoss: vi.fn(),
    createBoss: vi.fn(),
  };
  const battleStore = { getActiveBattleView: vi.fn() };
  const moderationStore = { getOrCreate: vi.fn() };
  const database = {
    bossStore,
    battleStore,
    moderationStore,
  } as unknown as DatabaseService;
  const startBattle = vi.fn();
  const battles = { startBattle } as unknown as BattlesService;
  const session = {
    streamerId: '10000000-0000-4000-8000-000000000001',
  } as DashboardSession;
  const bossId = '10000000-0000-4000-8000-000000000002';
  let controller: BossesController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new BossesController(database, battles);
    bossStore.updateQueue.mockResolvedValue([
      {
        id: bossId,
        name: 'Test boss',
        status: 'enabled',
        baseMaximumHp: 100n,
        currentLevel: 1,
        defeatedCount: 0,
        bossBarTemplateId: null,
        damageProfileId: '10000000-0000-4000-8000-000000000003',
        version: 2n,
      },
    ]);
  });

  it('returns the updated queue and forwards the optimistic version', async () => {
    const result = await controller.updateQueue(session, bossId, {
      action: 'move_up',
      expectedVersion: '1',
    });

    expect(bossStore.updateQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: session.streamerId,
        bossTemplateId: bossId,
        expectedVersion: 1n,
        action: 'move_up',
      }),
    );
    expect(result.items[0]).toMatchObject({
      id: bossId,
      baseMaximumHp: '100',
      version: '2',
    });
  });

  it('rejects an unlabelled personal import before writing a boss when content restrictions are enabled', async () => {
    moderationStore.getOrCreate.mockResolvedValue({
      document: {
        contentPolicy: {
          enabled: true,
          maximumRating: 'T',
          blockedTopics: [],
          requireTwitchSafe: false,
          requireCopyrightSafe: false,
        },
      },
    });
    await expect(
      controller.create(session, {
        name: 'Imported boss',
        baseMaximumHp: '100',
        progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(bossStore.createBoss).not.toHaveBeenCalled();
    expect(startBattle).not.toHaveBeenCalled();
  });

  it('starts an enabled boss when no battle is open', async () => {
    battleStore.getActiveBattleView.mockResolvedValue(undefined);
    await controller.updateQueue(session, bossId, {
      action: 'enable',
      expectedVersion: '1',
    });

    expect(startBattle).toHaveBeenCalledWith(session.streamerId, bossId);
  });

  it('rejects invalid actions and stale versions', async () => {
    await expect(
      controller.updateQueue(session, bossId, {
        action: 'delete',
        expectedVersion: '1',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(bossStore.updateQueue).not.toHaveBeenCalled();

    bossStore.updateQueue.mockRejectedValue(new BossVersionConflictError(3n));
    await expect(
      controller.updateQueue(session, bossId, {
        action: 'disable',
        expectedVersion: '1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('loads and edits only the session streamers boss with a version check', async () => {
    const detail = {
      id: bossId,
      name: 'Edited boss',
      description: '',
      status: 'enabled',
      baseMaximumHp: 200n,
      currentLevel: 1,
      defeatedCount: 0,
      bossBarTemplateId: null,
      damageProfileId: '10000000-0000-4000-8000-000000000003',
      progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
      version: 2n,
    };
    bossStore.getBoss.mockResolvedValue(detail);
    bossStore.updateBoss.mockResolvedValue(detail);
    expect(await controller.get(session, bossId)).toMatchObject({
      name: 'Edited boss',
      baseMaximumHp: '200',
      version: '2',
    });
    expect(bossStore.getBoss).toHaveBeenCalledWith(session.streamerId, bossId);

    await controller.update(session, bossId, {
      name: 'Edited boss',
      description: '',
      baseMaximumHp: '200',
      progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
      expectedVersion: '1',
    });
    expect(bossStore.updateBoss).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: session.streamerId,
        bossTemplateId: bossId,
        expectedVersion: 1n,
        description: '',
        baseMaximumHp: 200n,
      }),
    );
    bossStore.getBoss.mockResolvedValue(undefined);
    await expect(controller.get(session, bossId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
