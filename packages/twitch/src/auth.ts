export const bossBattleTwitchScopes = [
  'channel:manage:redemptions',
  'channel:read:redemptions',
  'channel:read:subscriptions',
  'moderator:read:followers',
] as const;

export type TwitchToken = Readonly<{
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  scopes: readonly string[];
}>;

export type TwitchUser = Readonly<{
  id: string;
  login: string;
  displayName: string;
  profileImageUrl: string;
}>;

export type TwitchAuthClientOptions = Readonly<{
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  fetch?: typeof globalThis.fetch;
}>;

export class TwitchAuthClient {
  private readonly fetchImplementation: typeof globalThis.fetch;

  public constructor(private readonly options: TwitchAuthClientOptions) {
    this.fetchImplementation = options.fetch ?? globalThis.fetch;
  }

  public createAuthorizationUrl(state: string): string {
    const url = new URL('https://id.twitch.tv/oauth2/authorize');
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUri,
      scope: bossBattleTwitchScopes.join(' '),
      state,
    }).toString();
    return url.toString();
  }

  public async exchangeCode(code: string): Promise<TwitchToken> {
    return this.requestToken({
      client_id: this.options.clientId,
      client_secret: this.options.clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: this.options.redirectUri,
    });
  }

  public async refreshToken(refreshToken: string): Promise<TwitchToken> {
    return this.requestToken({
      client_id: this.options.clientId,
      client_secret: this.options.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
  }

  public async getCurrentUser(accessToken: string): Promise<TwitchUser> {
    const response = await this.fetchImplementation(
      'https://api.twitch.tv/helix/users',
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Client-Id': this.options.clientId,
        },
      },
    );
    const body = await readJson(response);
    if (!response.ok) throw twitchError('user lookup', response.status, body);
    const candidate =
      isObject(body) && Array.isArray(body.data) ? body.data[0] : undefined;
    if (!isObject(candidate))
      throw new Error('Twitch returned no current user.');
    return {
      id: requireString(candidate, 'id'),
      login: requireString(candidate, 'login'),
      displayName: requireString(candidate, 'display_name'),
      profileImageUrl: requireString(candidate, 'profile_image_url'),
    };
  }

  private async requestToken(
    parameters: Record<string, string>,
  ): Promise<TwitchToken> {
    const response = await this.fetchImplementation(
      'https://id.twitch.tv/oauth2/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(parameters),
      },
    );
    const body = await readJson(response);
    if (!response.ok)
      throw twitchError('token exchange', response.status, body);
    if (!isObject(body) || !Array.isArray(body.scope)) {
      throw new Error('Twitch returned an invalid token response.');
    }
    const expiresInSeconds = body.expires_in;
    if (
      typeof expiresInSeconds !== 'number' ||
      !Number.isInteger(expiresInSeconds)
    ) {
      throw new Error('Twitch returned an invalid token expiry.');
    }
    return {
      accessToken: requireString(body, 'access_token'),
      refreshToken: requireString(body, 'refresh_token'),
      expiresInSeconds,
      scopes: body.scope.map((scope) => {
        if (typeof scope !== 'string')
          throw new Error('Twitch returned an invalid scope.');
        return scope;
      }),
    };
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function twitchError(action: string, status: number, body: unknown): Error {
  const message =
    isObject(body) && typeof body.message === 'string'
      ? body.message
      : 'Unknown Twitch error';
  return new TwitchApiError(action, status, message);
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
import { TwitchApiError } from './eventsub-client.js';
