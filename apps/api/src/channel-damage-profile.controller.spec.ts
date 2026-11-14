import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ChannelDamageProfileVersionConflictError,
  type DashboardSession,
} from '@boss-battle/database';
import { ChannelDamageProfileController } from './channel-damage-profile.controller.js';
import { DatabaseService } from './database.service.js';

describe('ChannelDamageProfileController', () => {
  const channelDamageProfileStore = {
    get: vi.fn(),
    save: vi.fn(),
  };
  const database = { channelDamageProfileStore } as unknown as DatabaseService;
  const session = {
    streamerId: '10000000-0000-4000-8000-000000000001',
  } as DashboardSession;
  let controller: ChannelDamageProfileController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new ChannelDamageProfileController(database);
  });

  it('returns null when the channel does not have a damage profile yet', async () => {
    channelDamageProfileStore.get.mockResolvedValue(undefined);
    await expect(controller.get(session)).resolves.toEqual({ profile: null });
  });

  it('parses and serializes the shared channel profile', async () => {
    channelDamageProfileStore.save.mockImplementation(async (input) => ({
      ...input.profile,
      version: 1n,
      updatedAt: input.now,
    }));

    const result = await controller.save(session, input());

    expect(channelDamageProfileStore.save).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: session.streamerId,
        expectedVersion: null,
        profile: expect.objectContaining({ followDamage: 200n }),
      }),
    );
    expect(result).toMatchObject({
      followDamage: '200',
      version: '1',
      donationBands: [{ minimumAmountMinor: '10000', damage: '500' }],
    });
  });

  it('maps an optimistic-lock conflict to HTTP 409', async () => {
    channelDamageProfileStore.save.mockRejectedValue(
      new ChannelDamageProfileVersionConflictError(3n),
    );

    await expect(controller.save(session, input())).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('rejects malformed decimal values before writing', async () => {
    await expect(
      controller.save(session, { ...input(), followDamage: 12 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(channelDamageProfileStore.save).not.toHaveBeenCalled();
  });
});

function input() {
  const tiers = { tier1: '100', tier2: '200', tier3: '300' };
  return {
    expectedVersion: null,
    name: 'Основной профиль',
    defaultCurrency: 'RUB',
    followDamage: '200',
    donationBands: [
      {
        currency: 'RUB',
        minimumAmountMinor: '10000',
        damage: '500',
      },
    ],
    channelPointTiers: [
      { cost: '500', damage: '100', managedTitle: 'Удар по боссу' },
    ],
    subscriptionDamageByTier: tiers,
    resubscriptionDamageByTier: tiers,
    giftSubscriptionDamageByTier: tiers,
  };
}
