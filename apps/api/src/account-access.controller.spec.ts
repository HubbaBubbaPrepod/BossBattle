import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardSession } from '@boss-battle/database';
import { AccountAccessController } from './account-access.controller.js';
import { DatabaseService } from './database.service.js';

describe('AccountAccessController', () => {
  const accountAccessStore = { redeemStreamerInvite: vi.fn() };
  let controller: AccountAccessController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AccountAccessController({
      accountAccessStore,
    } as unknown as DatabaseService);
  });

  it('returns the role embedded in the authenticated session', () => {
    expect(controller.get(session('member'))).toEqual({ role: 'member' });
  });

  it('redeems a normalized invitation for the current account', async () => {
    accountAccessStore.redeemStreamerInvite.mockResolvedValue({
      status: 'redeemed',
      role: 'streamer',
    });

    await expect(
      controller.redeem(session('member'), { code: '  BB-12345678  ' }),
    ).resolves.toEqual({ status: 'redeemed', role: 'streamer' });
    expect(accountAccessStore.redeemStreamerInvite).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: '10000000-0000-4000-8000-000000000001',
        code: 'BB-12345678',
      }),
    );
  });

  it('does not reveal why an invitation cannot be redeemed', async () => {
    accountAccessStore.redeemStreamerInvite.mockResolvedValue({
      status: 'invalid',
    });
    await expect(
      controller.redeem(session('member'), { code: 'BB-INVALID' }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'invalid_streamer_invite' }),
    });
  });
});

function session(accessRole: DashboardSession['accessRole']): DashboardSession {
  return {
    streamerId: '10000000-0000-4000-8000-000000000001',
    displayName: 'Streamer',
    twitchBroadcasterId: '12345',
    twitchLogin: 'streamer',
    twitchDisplayName: 'Streamer',
    publicSlug: 'streamer',
    accessRole,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
}
