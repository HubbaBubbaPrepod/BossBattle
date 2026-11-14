import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAuthorization, exchangeProviderCode } from './auth-providers.js';

describe('identity providers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('builds a Google OpenID authorization request and reads userinfo', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'google-client');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-secret');
    vi.stubEnv('GOOGLE_REDIRECT_URI', 'https://boss.test/auth/google/callback');
    const authorization = new URL(
      createAuthorization({ provider: 'google', state: 'state' }),
    );
    expect(authorization.origin).toBe('https://accounts.google.com');
    expect(authorization.searchParams.get('scope')).toBe(
      'openid email profile',
    );

    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(json({ access_token: 'google-token' }))
        .mockResolvedValueOnce(
          json({
            sub: 'google-subject',
            name: 'Google User',
            email: 'user@example.test',
            picture: 'https://example.test/google.png',
          }),
        ),
    );
    await expect(
      exchangeProviderCode('google', { code: 'google-code' }),
    ).resolves.toMatchObject({
      profile: {
        provider: 'google',
        subject: 'google-subject',
        displayName: 'Google User',
      },
    });
  });

  it('uses PKCE and device binding for VK ID', async () => {
    vi.stubEnv('VK_CLIENT_ID', '123456');
    vi.stubEnv('VK_REDIRECT_URI', 'https://boss.test/auth/vk/callback');
    const authorization = new URL(
      createAuthorization({
        provider: 'vk',
        state: 'state',
        codeVerifier: 'verifier-with-enough-entropy',
      }),
    );
    expect(authorization.origin).toBe('https://id.vk.ru');
    expect(authorization.searchParams.get('code_challenge_method')).toBe(
      'S256',
    );

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ access_token: 'vk-token', user_id: 42 }))
      .mockResolvedValueOnce(
        json({ user: { user_id: 42, first_name: 'VK', last_name: 'User' } }),
      );
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      exchangeProviderCode('vk', {
        code: 'vk-code',
        codeVerifier: 'verifier-with-enough-entropy',
        deviceId: 'device-id',
      }),
    ).resolves.toMatchObject({
      profile: { provider: 'vk', subject: '42', displayName: 'VK User' },
    });
    const firstRequest = fetchMock.mock.calls[0]?.[0];
    const firstUrl =
      typeof firstRequest === 'string'
        ? firstRequest
        : firstRequest instanceof URL
          ? firstRequest.toString()
          : firstRequest?.url;
    expect(firstUrl).toContain('device_id=device-id');
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
