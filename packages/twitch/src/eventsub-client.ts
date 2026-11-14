import type {
  DesiredEventSubSubscription,
  ObservedEventSubSubscription,
} from './eventsub-subscriptions.js';

export type TwitchEventSubClientOptions = Readonly<{
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  webhookSecret: string;
  fetch?: typeof globalThis.fetch;
}>;

export type TwitchAppAccessToken = Readonly<{
  accessToken: string;
  expiresInSeconds: number;
}>;

export class TwitchApiError extends Error {
  public constructor(
    public readonly action: string,
    public readonly status: number,
    public readonly detail: string,
  ) {
    super(`Twitch ${action} failed (${status}): ${detail}.`);
    this.name = 'TwitchApiError';
  }
}

export class TwitchEventSubClient {
  private readonly fetchImplementation: typeof globalThis.fetch;

  public constructor(private readonly options: TwitchEventSubClientOptions) {
    this.fetchImplementation = options.fetch ?? globalThis.fetch;
  }

  public async createAppAccessToken(): Promise<TwitchAppAccessToken> {
    const response = await this.fetchImplementation(
      'https://id.twitch.tv/oauth2/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.options.clientId,
          client_secret: this.options.clientSecret,
          grant_type: 'client_credentials',
        }),
      },
    );
    const body = await readJson(response);
    if (!response.ok) throw twitchApiError('app token', response.status, body);
    if (!isObject(body))
      throw new Error('Twitch returned an invalid app token.');
    const expiresInSeconds = body.expires_in;
    if (
      typeof expiresInSeconds !== 'number' ||
      !Number.isInteger(expiresInSeconds) ||
      expiresInSeconds <= 0
    ) {
      throw new Error('Twitch returned an invalid app token expiry.');
    }
    return {
      accessToken: requireString(body, 'access_token'),
      expiresInSeconds,
    };
  }

  public async listSubscriptions(
    appAccessToken: string,
  ): Promise<readonly ObservedEventSubSubscription[]> {
    const result: ObservedEventSubSubscription[] = [];
    let cursor: string | undefined;
    do {
      const url = new URL('https://api.twitch.tv/helix/eventsub/subscriptions');
      if (cursor !== undefined) url.searchParams.set('after', cursor);
      const response = await this.fetchImplementation(url, {
        headers: this.authorizationHeaders(appAccessToken),
      });
      const body = await readJson(response);
      if (!response.ok)
        throw twitchApiError('subscription list', response.status, body);
      if (!isObject(body) || !Array.isArray(body.data)) {
        throw new Error('Twitch returned an invalid subscription list.');
      }
      result.push(...body.data.map(parseSubscription));
      cursor = parseCursor(body.pagination);
    } while (cursor !== undefined);
    return result;
  }

  public async createSubscription(
    appAccessToken: string,
    subscription: DesiredEventSubSubscription,
  ): Promise<ObservedEventSubSubscription> {
    const response = await this.fetchImplementation(
      'https://api.twitch.tv/helix/eventsub/subscriptions',
      {
        method: 'POST',
        headers: {
          ...this.authorizationHeaders(appAccessToken),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...subscription,
          transport: {
            method: 'webhook',
            callback: this.options.callbackUrl,
            secret: this.options.webhookSecret,
          },
        }),
      },
    );
    const body = await readJson(response);
    if (!response.ok)
      throw twitchApiError('subscription create', response.status, body);
    const candidate =
      isObject(body) && Array.isArray(body.data) ? body.data[0] : undefined;
    return parseSubscription(candidate);
  }

  public async deleteSubscription(
    appAccessToken: string,
    subscriptionId: string,
  ): Promise<void> {
    const url = new URL('https://api.twitch.tv/helix/eventsub/subscriptions');
    url.searchParams.set('id', subscriptionId);
    const response = await this.fetchImplementation(url, {
      method: 'DELETE',
      headers: this.authorizationHeaders(appAccessToken),
    });
    if (!response.ok) {
      throw twitchApiError(
        'subscription delete',
        response.status,
        await readJson(response),
      );
    }
  }

  private authorizationHeaders(accessToken: string): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      'Client-Id': this.options.clientId,
    };
  }
}

function parseSubscription(value: unknown): ObservedEventSubSubscription {
  if (!isObject(value))
    throw new Error('Twitch returned an invalid subscription.');
  const condition = requireStringRecord(value, 'condition');
  const transportValue = value.transport;
  if (!isObject(transportValue))
    throw new Error('Twitch returned an invalid subscription transport.');
  const callback = transportValue.callback;
  return {
    id: requireString(value, 'id'),
    type: requireString(value, 'type'),
    version: requireString(value, 'version'),
    status: requireString(value, 'status'),
    condition,
    transport: {
      method: requireString(transportValue, 'method'),
      ...(typeof callback === 'string' && callback.length > 0
        ? { callback }
        : {}),
    },
  };
}

function parseCursor(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) throw new Error('Twitch returned invalid pagination.');
  const cursor = value.cursor;
  if (cursor === undefined || cursor === '') return undefined;
  if (typeof cursor !== 'string')
    throw new Error('Twitch returned an invalid pagination cursor.');
  return cursor;
}

function requireStringRecord(
  input: Record<string, unknown>,
  key: string,
): Readonly<Record<string, string>> {
  const value = input[key];
  if (!isObject(value))
    throw new Error(`Twitch response field ${key} is invalid.`);
  return Object.fromEntries(
    Object.entries(value).map(([entryKey, entryValue]) => {
      if (typeof entryValue !== 'string')
        throw new Error(`Twitch response field ${key} is invalid.`);
      return [entryKey, entryValue];
    }),
  );
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function twitchApiError(
  action: string,
  status: number,
  body: unknown,
): TwitchApiError {
  const detail =
    isObject(body) && typeof body.message === 'string'
      ? body.message
      : 'Unknown Twitch error';
  return new TwitchApiError(action, status, detail);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Twitch response field ${key} is invalid.`);
  }
  return value;
}
