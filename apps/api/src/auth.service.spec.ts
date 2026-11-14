import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bossBattleTwitchScopes } from '@boss-battle/twitch';
import { AuthService } from './auth.service.js';
import { DatabaseService } from './database.service.js';
import { AccountInactiveError } from '@boss-battle/database';

describe('AuthService', () => {
  const authStore = {
    createOAuthState: vi.fn(),
    consumeOAuthState: vi.fn(),
    saveTwitchConnection: vi.fn(),
    createSession: vi.fn(),
    getSession: vi.fn(),
    deleteSession: vi.fn(),
  };
  const accountAccessStore = { ensureMember: vi.fn() };
  const accountIdentityStore = { resolveLogin: vi.fn(), link: vi.fn() };
  let service: AuthService;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubEnv('TWITCH_CLIENT_ID', 'client-id');
    vi.stubEnv('TWITCH_CLIENT_SECRET', 'client-secret');
    vi.stubEnv(
      'TWITCH_REDIRECT_URI',
      'https://bossbattle.example/auth/twitch/callback',
    );
    vi.stubEnv('TOKEN_ENCRYPTION_KEY_ID', 'test-key');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));

    const module = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: DatabaseService,
          useValue: { authStore, accountAccessStore, accountIdentityStore },
        },
      ],
    }).compile();
    service = module.get(AuthService);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('creates a server-side state bound to a browser nonce', async () => {
    authStore.createOAuthState.mockResolvedValue(undefined);
    const result = await service.start({
      provider: 'twitch',
      returnTo: '/dashboard/bosses',
    });
    const authorizationUrl = new URL(result.authorizationUrl);

    expect(authorizationUrl.searchParams.get('response_type')).toBe('code');
    expect(authorizationUrl.searchParams.get('scope')?.split(' ')).toEqual(
      bossBattleTwitchScopes,
    );
    expect(authStore.createOAuthState).toHaveBeenCalledWith(
      expect.objectContaining({
        state: authorizationUrl.searchParams.get('state'),
        browserNonce: result.browserNonce,
        returnTo: '/dashboard/bosses',
      }),
    );
  });

  it.each([
    ['/\\external.example', '/dashboard'],
    ['//external.example', '/dashboard'],
    ['/\t/external.example', '/dashboard'],
    ['https://external.example', '/dashboard'],
    ['/account', '/account'],
    ['/dashboard/bosses?tab=hp#preview', '/dashboard/bosses?tab=hp#preview'],
  ])(
    'persists a safe return path for OAuth input %j',
    async (returnTo, expected) => {
      await service.start({ provider: 'twitch', returnTo });
      expect(authStore.createOAuthState).toHaveBeenCalledWith(
        expect.objectContaining({ returnTo: expected }),
      );
    },
  );

  it.each([false, true])(
    'handles OAuth session issuance with inactive account = %s',
    async (inactive) => {
      authStore.consumeOAuthState.mockResolvedValue({
        returnTo: '/dashboard',
        provider: 'twitch',
        action: 'login',
        streamerId: null,
        codeVerifier: null,
      });
      authStore.saveTwitchConnection.mockResolvedValue(undefined);
      authStore.createSession.mockResolvedValue(undefined);
      accountIdentityStore.resolveLogin.mockResolvedValue(
        '10000000-0000-4000-8000-000000000001',
      );
      accountAccessStore.ensureMember.mockResolvedValue(undefined);
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          jsonResponse({
            access_token: 'plain-access-token',
            refresh_token: 'plain-refresh-token',
            expires_in: 14_400,
            scope: [...bossBattleTwitchScopes],
            token_type: 'bearer',
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            data: [
              {
                id: '12345',
                login: 'streamer',
                display_name: 'Streamer',
                profile_image_url: 'https://example.test/avatar.png',
              },
            ],
          }),
        );
      vi.stubGlobal('fetch', fetchMock);

      if (inactive) {
        authStore.createSession.mockRejectedValueOnce(
          new AccountInactiveError(),
        );
        await expect(
          service.callback('twitch', {
            code: 'authorization-code',
            state: 'state',
            browserNonce: 'browser-nonce',
          }),
        ).rejects.toMatchObject({
          status: 403,
          response: { code: 'account_inactive' },
        });
        return;
      }
      const result = await service.callback('twitch', {
        code: 'authorization-code',
        state: 'state',
        browserNonce: 'browser-nonce',
      });

      expect(result.returnTo).toBe('/dashboard');
      expect(result.sessionToken.length).toBeGreaterThan(30);
      expect(accountIdentityStore.resolveLogin).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'twitch',
          subject: '12345',
          login: 'streamer',
        }),
        expect.any(String),
      );
      expect(accountAccessStore.ensureMember).toHaveBeenCalledWith(
        '10000000-0000-4000-8000-000000000001',
        expect.any(String),
      );
      const savedConnection = authStore.saveTwitchConnection.mock.calls[0]?.[0];
      expect(savedConnection.accessTokenEncrypted).not.toContain(
        'plain-access-token',
      );
      expect(savedConnection.refreshTokenEncrypted).not.toContain(
        'plain-refresh-token',
      );
      expect(savedConnection.scopes).toEqual(bossBattleTwitchScopes);
      expect(authStore.createSession).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionToken: result.sessionToken,
          streamerId: '10000000-0000-4000-8000-000000000001',
        }),
      );
    },
  );
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
