export const donationAlertsScopes = [
  'oauth-user-show',
  'oauth-donation-subscribe',
  'oauth-donation-index',
] as const;

export type DonationAlertsToken = Readonly<{
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}>;

export class DonationAlertsProviderError extends Error {
  public constructor(public readonly status?: number) {
    // Never copy provider response bodies or network exceptions into logs/errors.
    super(
      status === undefined
        ? 'DonationAlerts request failed.'
        : `DonationAlerts returned HTTP ${status}.`,
    );
  }
}

export class DonationAlertsClient {
  private readonly request: typeof fetch;
  public constructor(
    private readonly options: Readonly<{
      clientId: string;
      clientSecret: string;
      redirectUri: string;
      fetch?: typeof fetch;
      beforeRequest?: () => Promise<void>;
    }>,
  ) {
    const redirect = new URL(options.redirectUri);
    if (
      !/^[1-9]\d*$/.test(options.clientId) ||
      !options.clientSecret.trim() ||
      redirect.username ||
      redirect.password ||
      redirect.hash ||
      (redirect.protocol !== 'https:' &&
        !(
          redirect.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname)
        ))
    ) {
      throw new Error('Invalid DonationAlerts OAuth configuration.');
    }
    this.request = options.fetch ?? globalThis.fetch;
  }

  public createAuthorizationUrl(state: string): string {
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(state))
      throw new Error('Invalid OAuth state.');
    const url = new URL('https://www.donationalerts.com/oauth/authorize');
    url.search = new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUri,
      response_type: 'code',
      scope: donationAlertsScopes.join(' '),
      state,
    }).toString();
    return url.toString();
  }

  public async exchangeCode(code: string): Promise<DonationAlertsToken> {
    if (!code.trim()) throw new Error('Missing OAuth code.');
    return this.token({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.options.redirectUri,
    });
  }

  public async refreshToken(
    refreshToken: string,
  ): Promise<DonationAlertsToken> {
    if (!refreshToken.trim()) throw new Error('Missing refresh token.');
    return this.token(
      {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        scope: donationAlertsScopes.join(' '),
      },
      refreshToken,
    );
  }

  public async getCurrentUser(accessToken: string) {
    if (!accessToken.trim()) throw new Error('Missing access token.');
    const body = await this.json(
      'https://www.donationalerts.com/api/v1/user/oauth',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    const data = record(body.data);
    if (
      !data ||
      typeof data.id !== 'number' ||
      !Number.isSafeInteger(data.id) ||
      data.id <= 0
    )
      throw new DonationAlertsProviderError();
    return {
      id: String(data.id),
      login: requiredString(data.code),
      displayName: requiredString(data.name),
      socketConnectionToken: requiredString(data.socket_connection_token),
    };
    // Email is intentionally not retained. Socket token is private server data.
  }

  public async subscribeToDonations(
    accessToken: string,
    accountId: string,
    socketClientId: string,
  ) {
    // The owner ID comes from the saved OAuth grant, never a browser channel.
    if (
      !accessToken.trim() ||
      !/^[1-9]\d{0,19}$/.test(accountId) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        socketClientId,
      )
    )
      throw new DonationAlertsProviderError();
    const channel = `$alerts:donation_${accountId}`;
    const body = await this.json(
      'https://www.donationalerts.com/api/v1/centrifuge/subscribe',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ channels: [channel], client: socketClientId }),
      },
    );
    if (!Array.isArray(body.channels) || body.channels.length !== 1)
      throw new DonationAlertsProviderError();
    const subscription = record(body.channels[0]);
    if (subscription?.channel !== channel)
      throw new DonationAlertsProviderError();
    return { channel, token: requiredString(subscription.token) };
  }

  /** Reads one authenticated history page. Never follows provider-supplied URLs
   * and never turns history into damage or advances a processing cursor here.
   */
  public async getDonationsPage(accessToken: string, page = 1) {
    if (!accessToken.trim() || !Number.isSafeInteger(page) || page < 1)
      throw new DonationAlertsProviderError();
    const url = new URL(
      'https://www.donationalerts.com/api/v1/alerts/donations',
    );
    url.searchParams.set('page', String(page));
    const body = await this.json(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const meta = record(body.meta);
    if (
      !meta ||
      meta.current_page !== page ||
      typeof meta.last_page !== 'number' ||
      !Number.isSafeInteger(meta.last_page) ||
      meta.last_page < page ||
      typeof meta.per_page !== 'number' ||
      !Number.isSafeInteger(meta.per_page) ||
      meta.per_page < 1 ||
      meta.per_page > 1000 ||
      !Array.isArray(body.data) ||
      body.data.length > meta.per_page ||
      body.data.some(
        (resource: unknown) => !readDonationAlertsResource(resource),
      )
    )
      throw new DonationAlertsProviderError();
    return {
      resources: body.data as unknown[],
      nextPage: page < meta.last_page ? page + 1 : null,
    };
  }

  private async token(
    parameters: Record<string, string>,
    previousRefresh?: string,
  ): Promise<DonationAlertsToken> {
    const body = await this.json('https://www.donationalerts.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        ...parameters,
        client_id: this.options.clientId,
        client_secret: this.options.clientSecret,
      }),
    });
    if (
      body.token_type !== 'Bearer' ||
      typeof body.expires_in !== 'number' ||
      !Number.isSafeInteger(body.expires_in) ||
      body.expires_in <= 0
    )
      throw new DonationAlertsProviderError();
    return {
      accessToken: requiredString(body.access_token),
      refreshToken: requiredString(
        body.refresh_token === undefined ? previousRefresh : body.refresh_token,
      ),
      expiresInSeconds: body.expires_in,
    };
  }

  private async json(
    url: string,
    init: RequestInit,
  ): Promise<Record<string, unknown>> {
    // Keep safe infrastructure errors separate from provider authorization errors.
    await this.options.beforeRequest?.();
    try {
      const response = await this.request(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        cache: 'no-store',
      });
      if (!response.ok) throw new DonationAlertsProviderError(response.status);
      const body = record(await response.json());
      if (!body) throw new DonationAlertsProviderError();
      return body;
    } catch (error) {
      if (error instanceof DonationAlertsProviderError) throw error;
      throw new DonationAlertsProviderError();
    }
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function requiredString(value: unknown): string {
  if (typeof value !== 'string' || !value.trim())
    throw new DonationAlertsProviderError();
  return value;
}
import { readDonationAlertsResource } from '@boss-battle/domain';
