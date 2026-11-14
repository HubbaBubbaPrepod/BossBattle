import { describe, expect, it, vi } from 'vitest';
import { bossBattleTwitchScopes, TwitchAuthClient } from './auth.js';

describe('TwitchAuthClient', () => {
  it('builds the server authorization-code URL with required scopes and state', () => {
    const client = new TwitchAuthClient({
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://bossbattle.example/auth/twitch/callback',
    });
    const url = new URL(client.createAuthorizationUrl('unpredictable-state'));
    expect(url.origin + url.pathname).toBe(
      'https://id.twitch.tv/oauth2/authorize',
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBe('unpredictable-state');
    expect(url.searchParams.get('scope')?.split(' ')).toEqual(
      bossBattleTwitchScopes,
    );
  });

  it('exchanges a code without exposing the client secret in the URL', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'access',
          refresh_token: 'refresh',
          expires_in: 14_400,
          scope: [...bossBattleTwitchScopes],
          token_type: 'bearer',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const client = new TwitchAuthClient({
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://bossbattle.example/auth/twitch/callback',
      fetch: fetchMock,
    });

    await expect(client.exchangeCode('code')).resolves.toMatchObject({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresInSeconds: 14_400,
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    if (typeof url !== 'string' || !(init?.body instanceof URLSearchParams)) {
      throw new TypeError('Unexpected fetch arguments.');
    }
    expect(url).not.toContain('client-secret');
    expect(init.body.toString()).toContain('client_secret=client-secret');
  });
});
