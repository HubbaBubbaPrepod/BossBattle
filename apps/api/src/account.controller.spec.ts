import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardSession } from '@boss-battle/database';
import { AccountController } from './account.controller.js';
import { DatabaseService } from './database.service.js';

describe('AccountController', () => {
  const accountIdentityStore = {
    list: vi.fn(),
    updateDisplayName: vi.fn(),
  };
  let controller: AccountController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AccountController({
      accountIdentityStore,
    } as unknown as DatabaseService);
  });

  it('returns one explicit connection state for every supported provider', async () => {
    accountIdentityStore.list.mockResolvedValue([
      {
        provider: 'twitch',
        providerLogin: 'streamer',
        providerDisplayName: 'Streamer',
        email: null,
        avatarUrl: null,
        lastAuthenticatedAt: '2026-09-24T00:00:00.000Z',
      },
    ]);
    const result = await controller.get(session());
    expect(
      result.providers.map((item) => [item.provider, item.connected]),
    ).toEqual([
      ['twitch', true],
      ['google', false],
      ['vk', false],
    ]);
  });

  it('normalizes and persists the user-facing display name', async () => {
    accountIdentityStore.updateDisplayName.mockResolvedValue(undefined);
    await expect(
      controller.updateDisplayName(session(), {
        displayName: '  Raid Master  ',
      }),
    ).resolves.toEqual({ displayName: 'Raid Master' });
    expect(accountIdentityStore.updateDisplayName).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: 'Raid Master' }),
    );
  });
});

function session(): DashboardSession {
  return {
    streamerId: '10000000-0000-4000-8000-000000000001',
    displayName: 'Streamer',
    twitchBroadcasterId: '12345',
    twitchLogin: 'streamer',
    twitchDisplayName: 'Streamer',
    publicSlug: 'streamer',
    accessRole: 'streamer',
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}
