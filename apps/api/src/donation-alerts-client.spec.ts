import { describe, expect, it, vi } from 'vitest';
import {
  DonationAlertsClient,
  DonationAlertsProviderError,
  donationAlertsScopes,
} from './donation-alerts-client.js';
const options = {
  clientId: '123',
  clientSecret: 'private-client-secret',
  redirectUri: 'http://localhost:3001/integrations/donation-alerts/callback',
};
const token = {
  token_type: 'Bearer',
  access_token: 'private-access',
  refresh_token: 'private-refresh',
  expires_in: 3600,
};
const json = (body: unknown) => new Response(JSON.stringify(body));

describe('DonationAlerts OAuth client', () => {
  it('obtains capacity before every provider request and does not fetch when denied', async () => {
    const beforeRequest = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Safe capacity unavailable.'));
    const request = vi.fn<typeof fetch>().mockResolvedValue(json(token));
    const client = new DonationAlertsClient({
      ...options,
      beforeRequest,
      fetch: request,
    });
    await client.exchangeCode('code');
    expect(beforeRequest.mock.invocationCallOrder[0]).toBeLessThan(
      request.mock.invocationCallOrder[0]!,
    );
    await expect(client.refreshToken('old')).rejects.toThrow(
      'Safe capacity unavailable.',
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
  const donation = {
    id: 11,
    name: 'donation',
    username: 'Donor',
    amount: '1.25',
    currency: 'USD',
    message_type: 'text',
    message: 'Hello',
  };
  const history = {
    data: [donation],
    meta: { current_page: 1, last_page: 2, per_page: 30 },
    links: { next: 'https://malicious.invalid/steal-token' },
  };
  it('reads fixed-endpoint history pages and never follows supplied pagination URLs', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(history))
      .mockResolvedValueOnce(
        json({
          ...history,
          data: [],
          meta: { current_page: 2, last_page: 2, per_page: 30 },
        }),
      );
    const client = new DonationAlertsClient({ ...options, fetch: request });
    expect(await client.getDonationsPage('private-access')).toEqual({
      resources: [donation],
      nextPage: 2,
    });
    expect(await client.getDonationsPage('private-access', 2)).toEqual({
      resources: [],
      nextPage: null,
    });
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      'https://www.donationalerts.com/api/v1/alerts/donations?page=1',
      'https://www.donationalerts.com/api/v1/alerts/donations?page=2',
    ]);
    expect(request.mock.calls[0]![1]).toMatchObject({
      headers: { Authorization: 'Bearer private-access' },
      redirect: 'error',
      cache: 'no-store',
    });
  });
  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid history page %s before networking',
    async (page) => {
      const request = vi.fn<typeof fetch>();
      await expect(
        new DonationAlertsClient({
          ...options,
          fetch: request,
        }).getDonationsPage('access', page),
      ).rejects.toThrow(DonationAlertsProviderError);
      expect(request).not.toHaveBeenCalled();
    },
  );
  it.each([
    { ...history, meta: null },
    { ...history, meta: { current_page: 2, last_page: 2, per_page: 30 } },
    { ...history, meta: { current_page: 1, last_page: 0, per_page: 30 } },
    { ...history, meta: { current_page: 1, last_page: 1.5, per_page: 30 } },
    { ...history, meta: { current_page: 1, last_page: 2, per_page: 1001 } },
    { ...history, data: 'invalid' },
    { ...history, data: [{ ...donation, amount: '1.234' }] },
    { ...history, data: [{ ...donation, name: 'custom' }] },
    {
      ...history,
      data: [donation, donation],
      meta: { current_page: 1, last_page: 2, per_page: 1 },
    },
  ])(
    'rejects malformed history without returning a partial page %j',
    async (body) => {
      const request = vi.fn<typeof fetch>().mockResolvedValue(json(body));
      await expect(
        new DonationAlertsClient({
          ...options,
          fetch: request,
        }).getDonationsPage('access'),
      ).rejects.toThrow(DonationAlertsProviderError);
    },
  );
  const socketClientId = 'd558c046-c679-43e3-a62d-65989ab55f7c';
  it('subscribes only to the saved owner donation channel with a socket client ID', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      json({
        channels: [{ channel: '$alerts:donation_3', token: 'private-channel' }],
      }),
    );
    const client = new DonationAlertsClient({ ...options, fetch: request });
    expect(
      await client.subscribeToDonations('private-access', '3', socketClientId),
    ).toEqual({ channel: '$alerts:donation_3', token: 'private-channel' });
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe(
      'https://www.donationalerts.com/api/v1/centrifuge/subscribe',
    );
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
    });
    expect(init?.headers).toEqual({
      Authorization: 'Bearer private-access',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init!.body as string)).toEqual({
      channels: ['$alerts:donation_3'],
      client: socketClientId,
    });
  });
  it.each([
    { channels: [] },
    { channels: [{ channel: '$alerts:donation_4', token: 'private' }] },
    { channels: [{ channel: '$alerts:donation_3', token: '' }] },
    {
      channels: [
        { channel: '$alerts:donation_3', token: 'private' },
        { channel: '$alerts:donation_4', token: 'private' },
      ],
    },
    { channels: null },
  ])(
    'rejects malformed or different-account subscriptions %j',
    async (body) => {
      const client = new DonationAlertsClient({
        ...options,
        fetch: vi.fn<typeof fetch>().mockResolvedValue(json(body)),
      });
      await expect(
        client.subscribeToDonations('access', '3', socketClientId),
      ).rejects.toThrow(DonationAlertsProviderError);
    },
  );
  it.each([
    ['access', '03', socketClientId],
    ['access', '$alerts:donation_4', socketClientId],
    ['access', '3', 'not-a-client'],
    ['', '3', socketClientId],
  ])(
    'rejects invalid subscription input before the network',
    async (access, account, socketId) => {
      const request = vi.fn<typeof fetch>();
      const client = new DonationAlertsClient({ ...options, fetch: request });
      await expect(
        client.subscribeToDonations(access, account, socketId),
      ).rejects.toThrow(DonationAlertsProviderError);
      expect(request).not.toHaveBeenCalled();
    },
  );
  it('requests read/subscribe scopes, includes state and never puts the secret in the URL', () => {
    const url = new URL(
      new DonationAlertsClient(options).createAuthorizationUrl('a'.repeat(43)),
    );
    expect(url.origin).toBe('https://www.donationalerts.com');
    expect(url.searchParams.get('state')).toBe('a'.repeat(43));
    expect(url.searchParams.get('scope')).toBe(donationAlertsScopes.join(' '));
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.toString()).not.toContain(options.clientSecret);
  });
  it('exchanges an authorization code using a server-side form and rejects redirects', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(json(token));
    const client = new DonationAlertsClient({ ...options, fetch: request });
    expect(await client.exchangeCode('code-1')).toEqual({
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresInSeconds: 3600,
    });
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe('https://www.donationalerts.com/oauth/token');
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const form = init?.body as URLSearchParams;
    expect(form.get('client_secret')).toBe(options.clientSecret);
    expect(form.get('code')).toBe('code-1');
    expect(form.get('redirect_uri')).toBe(options.redirectUri);
  });
  it('keeps the existing refresh token when DA omits rotation, and accepts rotation', async () => {
    const { refresh_token: _, ...withoutRefresh } = token;
    void _;
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(withoutRefresh))
      .mockResolvedValueOnce(json(token));
    const client = new DonationAlertsClient({ ...options, fetch: request });
    expect((await client.refreshToken('old-refresh')).refreshToken).toBe(
      'old-refresh',
    );
    expect((await client.refreshToken('old-refresh')).refreshToken).toBe(
      'private-refresh',
    );
    expect(
      (request.mock.calls[0]![1]!.body as URLSearchParams).get('scope'),
    ).toBe(donationAlertsScopes.join(' '));
  });
  it.each([
    { expires_in: 0 },
    { expires_in: 1.5 },
    { token_type: 'Basic' },
    { access_token: '' },
    { refresh_token: '' },
  ])('rejects invalid token responses %j', async (patch) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json({ ...token, ...patch }));
    await expect(
      new DonationAlertsClient({ ...options, fetch: request }).exchangeCode(
        'code',
      ),
    ).rejects.toThrow(DonationAlertsProviderError);
  });
  it('does not accept an initial exchange without a refresh token', async () => {
    const { refresh_token: _, ...withoutRefresh } = token;
    void _;
    await expect(
      new DonationAlertsClient({
        ...options,
        fetch: vi.fn<typeof fetch>().mockResolvedValue(json(withoutRefresh)),
      }).exchangeCode('code'),
    ).rejects.toThrow(DonationAlertsProviderError);
  });
  it('fetches the immutable profile ID without retaining email', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      json({
        data: {
          id: 3,
          code: 'login',
          name: 'Name',
          email: 'private@example.com',
          socket_connection_token: 'private-socket',
        },
      }),
    );
    expect(
      await new DonationAlertsClient({
        ...options,
        fetch: request,
      }).getCurrentUser('access'),
    ).toEqual({
      id: '3',
      login: 'login',
      displayName: 'Name',
      socketConnectionToken: 'private-socket',
    });
    expect(request.mock.calls[0]![1]?.headers).toEqual({
      Authorization: 'Bearer access',
    });
  });
  it('never exposes provider bodies or network exceptions containing credentials', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('secret=private-access', { status: 401 }),
      )
      .mockRejectedValueOnce(new Error('private-refresh'));
    const client = new DonationAlertsClient({ ...options, fetch: request });
    await expect(client.exchangeCode('code')).rejects.toThrow(
      'DonationAlerts returned HTTP 401.',
    );
    await expect(client.exchangeCode('code')).rejects.toThrow(
      'DonationAlerts request failed.',
    );
  });
  it.each([
    'https://user:password@example.com/cb',
    'http://example.com/cb',
    'javascript:alert(1)',
    'https://example.com/cb#secret',
  ])('rejects unsafe redirect configuration %s', (redirectUri) => {
    expect(
      () => new DonationAlertsClient({ ...options, redirectUri }),
    ).toThrow();
  });
  it('rejects empty state or code before contacting DA', async () => {
    const request = vi.fn<typeof fetch>();
    const client = new DonationAlertsClient({ ...options, fetch: request });
    expect(() => client.createAuthorizationUrl('')).toThrow();
    await expect(client.exchangeCode(' ')).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});
