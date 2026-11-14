import { describe, expect, it, vi } from 'vitest';
import { bossBattleTwitchScopes } from '@boss-battle/twitch';
import { TwitchIntegrationsController } from './twitch-integrations.controller.js';

describe('TwitchIntegrationsController', () => {
  it('reports missing scopes and degraded EventSub without exposing tokens', async () => {
    const getForStreamer = vi.fn().mockResolvedValue({
      connection: {
        status: 'scope_missing',
        scopes: ['channel:manage:redemptions'],
        accessTokenExpiresAt: '2026-09-24T00:00:00.000Z',
        grantedAt: '2026-09-23T00:00:00.000Z',
        lastValidatedAt: null,
        lastError: null,
        updatedAt: '2026-09-23T00:00:00.000Z',
      },
      subscriptions: [
        {
          type: 'channel.follow',
          version: '2',
          desired: true,
          status: 'authorization_required',
          remoteStatus: null,
          lastError: 'scope missing',
          lastReconciledAt: null,
        },
      ],
      rewards: [],
    });
    const controller = new TwitchIntegrationsController({
      twitchIntegrationStore: { getForStreamer },
    } as never);

    const result = await controller.get({ streamerId: 'streamer-1' } as never);

    expect(getForStreamer).toHaveBeenCalledWith('streamer-1');
    expect(result.healthy).toBe(false);
    expect(result.requiredScopes).toEqual(bossBattleTwitchScopes);
    expect(result.missingScopes).toContain('moderator:read:followers');
    expect(result.eventSub.healthy).toBe(false);
    expect(JSON.stringify(result)).not.toContain('accessTokenEncrypted');
    expect(JSON.stringify(result)).not.toContain('refreshTokenEncrypted');
  });

  it('reports a fully reconciled connection as healthy', async () => {
    const controller = new TwitchIntegrationsController({
      twitchIntegrationStore: {
        getForStreamer: vi.fn().mockResolvedValue({
          connection: {
            status: 'connected',
            scopes: [...bossBattleTwitchScopes],
            accessTokenExpiresAt: '2026-09-24T00:00:00.000Z',
            grantedAt: '2026-09-23T00:00:00.000Z',
            lastValidatedAt: '2026-09-23T01:00:00.000Z',
            lastError: null,
            updatedAt: '2026-09-23T01:00:00.000Z',
          },
          subscriptions: [
            {
              type: 'channel.follow',
              version: '2',
              desired: true,
              status: 'enabled',
              remoteStatus: 'enabled',
              lastError: null,
              lastReconciledAt: '2026-09-23T01:00:00.000Z',
            },
          ],
          rewards: [
            {
              slot: 0,
              twitchRewardId: 'reward-1',
              title: 'Hit the boss',
              cost: 500n,
              enabled: true,
              status: 'synchronized',
              lastError: null,
              lastSynchronizedAt: '2026-09-23T01:00:00.000Z',
            },
          ],
        }),
      },
    } as never);

    const result = await controller.get({ streamerId: 'streamer-1' } as never);

    expect(result.healthy).toBe(true);
    expect(result.missingScopes).toEqual([]);
    expect(result.channelPoints.items[0]?.cost).toBe('500');
  });
});
