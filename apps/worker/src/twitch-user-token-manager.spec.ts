import { describe, expect, it, vi } from 'vitest';
import { TokenCipher, TwitchAuthClient } from '@boss-battle/twitch';
import {
  TwitchTokenRefreshBusyError,
  TwitchUserTokenManager,
} from './twitch-user-token-manager.js';

describe('TwitchUserTokenManager', () => {
  it('decrypts a token that is not near expiry', async () => {
    const cipher = new TokenCipher('test', Buffer.alloc(32, 7));
    const store = storeMock({
      accessTokenEncrypted: cipher.encrypt('current-access'),
      refreshTokenEncrypted: cipher.encrypt('current-refresh'),
      accessTokenExpiresAt: '2026-09-20T05:00:00.000Z',
    });
    const manager = new TwitchUserTokenManager(
      store as never,
      authClient(vi.fn()),
      cipher,
      'worker-a',
    );

    await expect(
      manager.getAccessToken(
        'streamer-1',
        new Date('2026-09-20T04:00:00.000Z'),
      ),
    ).resolves.toBe('current-access');
    expect(store.claimTokenRefresh).not.toHaveBeenCalled();
  });

  it('leases and persists a rotated refresh token', async () => {
    const cipher = new TokenCipher('test', Buffer.alloc(32, 8));
    const connection = {
      streamerId: 'streamer-1',
      accessTokenEncrypted: cipher.encrypt('expired-access'),
      refreshTokenEncrypted: cipher.encrypt('refresh-me'),
      scopes: ['channel:manage:redemptions'],
      accessTokenExpiresAt: '2026-09-20T03:00:00.000Z',
      status: 'connected',
      version: 1n,
    };
    const store = storeMock(connection);
    store.claimTokenRefresh.mockResolvedValue(connection);
    store.completeTokenRefresh.mockResolvedValue(true);
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'new-access',
          refresh_token: 'new-refresh',
          expires_in: 3600,
          scope: ['channel:manage:redemptions'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const manager = new TwitchUserTokenManager(
      store as never,
      authClient(fetch),
      cipher,
      'worker-a',
    );

    await expect(
      manager.getAccessToken(
        'streamer-1',
        new Date('2026-09-20T04:00:00.000Z'),
      ),
    ).resolves.toBe('new-access');
    const saved = store.completeTokenRefresh.mock.calls[0]?.[0];
    expect(cipher.decrypt(saved.accessTokenEncrypted)).toBe('new-access');
    expect(cipher.decrypt(saved.refreshTokenEncrypted)).toBe('new-refresh');
  });

  it('backs off when another replica owns the refresh lease', async () => {
    const cipher = new TokenCipher('test', Buffer.alloc(32, 9));
    const store = storeMock({
      accessTokenEncrypted: cipher.encrypt('expired-access'),
      refreshTokenEncrypted: cipher.encrypt('refresh-me'),
      accessTokenExpiresAt: '2026-09-20T03:00:00.000Z',
    });
    store.claimTokenRefresh.mockResolvedValue(undefined);
    const manager = new TwitchUserTokenManager(
      store as never,
      authClient(vi.fn()),
      cipher,
      'worker-b',
    );

    await expect(
      manager.getAccessToken(
        'streamer-1',
        new Date('2026-09-20T04:00:00.000Z'),
      ),
    ).rejects.toBeInstanceOf(TwitchTokenRefreshBusyError);
  });
});

function authClient(fetch: typeof globalThis.fetch): TwitchAuthClient {
  return new TwitchAuthClient({
    clientId: 'client-id',
    clientSecret: 'client-secret',
    redirectUri: 'https://boss.example/auth/twitch/callback',
    fetch,
  });
}

function storeMock(overrides: Record<string, unknown>) {
  return {
    getTwitchConnectionForWorker: vi.fn().mockResolvedValue({
      streamerId: 'streamer-1',
      scopes: ['channel:manage:redemptions'],
      status: 'connected',
      version: 1n,
      ...overrides,
    }),
    claimTokenRefresh: vi.fn(),
    completeTokenRefresh: vi.fn(),
    releaseTokenRefresh: vi.fn(),
  };
}
