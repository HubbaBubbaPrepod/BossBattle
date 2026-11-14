import { createHash } from 'node:crypto';
import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ExternalIdentityProfile,
  IdentityProvider,
} from '@boss-battle/database';
import { TokenCipher, TwitchAuthClient } from '@boss-battle/twitch';

export type ProviderCallbackInput = Readonly<{
  code: string;
  codeVerifier?: string;
  deviceId?: string;
}>;

export type ProviderResult = Readonly<{
  profile: ExternalIdentityProfile;
  twitch?: Readonly<{
    accessToken: string;
    refreshToken: string;
    scopes: readonly string[];
    expiresInSeconds: number;
    cipher: TokenCipher;
  }>;
}>;

export function createAuthorization(input: {
  provider: IdentityProvider;
  state: string;
  codeVerifier?: string;
}): string {
  if (input.provider === 'twitch') {
    return twitchIntegration().client.createAuthorizationUrl(input.state);
  }
  if (input.provider === 'google') {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: requiredEnvironment('GOOGLE_CLIENT_ID'),
      redirect_uri: requiredEnvironment('GOOGLE_REDIRECT_URI'),
      response_type: 'code',
      scope: 'openid email profile',
      state: input.state,
      include_granted_scopes: 'true',
    }).toString();
    return url.toString();
  }

  if (input.codeVerifier === undefined) {
    throw new Error('VK authorization requires a PKCE verifier.');
  }
  const url = new URL('https://id.vk.ru/authorize');
  url.search = new URLSearchParams({
    client_id: requiredEnvironment('VK_CLIENT_ID'),
    redirect_uri: requiredEnvironment('VK_REDIRECT_URI'),
    response_type: 'code',
    scope: 'email',
    state: input.state,
    code_challenge: codeChallenge(input.codeVerifier),
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

export async function exchangeProviderCode(
  provider: IdentityProvider,
  input: ProviderCallbackInput,
): Promise<ProviderResult> {
  if (provider === 'twitch') return exchangeTwitch(input.code);
  if (provider === 'google') return exchangeGoogle(input.code);
  return exchangeVk(input);
}

export function isProviderConfigured(provider: IdentityProvider): boolean {
  if (provider === 'twitch') {
    return configured(
      'TWITCH_CLIENT_ID',
      'TWITCH_CLIENT_SECRET',
      'TWITCH_REDIRECT_URI',
    );
  }
  if (provider === 'google') {
    return configured(
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
      'GOOGLE_REDIRECT_URI',
    );
  }
  return configured('VK_CLIENT_ID', 'VK_REDIRECT_URI');
}

async function exchangeTwitch(code: string): Promise<ProviderResult> {
  const integration = twitchIntegration();
  const token = await integration.client.exchangeCode(code);
  const user = await integration.client.getCurrentUser(token.accessToken);
  return {
    profile: {
      provider: 'twitch',
      subject: user.id,
      login: user.login,
      displayName: user.displayName,
      avatarUrl: user.profileImageUrl,
    },
    twitch: { ...token, cipher: integration.cipher },
  };
}

async function exchangeGoogle(code: string): Promise<ProviderResult> {
  const token = await postForm('https://oauth2.googleapis.com/token', {
    code,
    client_id: requiredEnvironment('GOOGLE_CLIENT_ID'),
    client_secret: requiredEnvironment('GOOGLE_CLIENT_SECRET'),
    redirect_uri: requiredEnvironment('GOOGLE_REDIRECT_URI'),
    grant_type: 'authorization_code',
  });
  const accessToken = requiredString(token, 'access_token');
  const response = await fetch(
    'https://openidconnect.googleapis.com/v1/userinfo',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  const user = await readProviderResponse(response);
  return {
    profile: {
      provider: 'google',
      subject: requiredString(user, 'sub'),
      displayName: requiredString(user, 'name'),
      email: optionalString(user, 'email'),
      avatarUrl: optionalString(user, 'picture'),
    },
  };
}

async function exchangeVk(
  input: ProviderCallbackInput,
): Promise<ProviderResult> {
  if (input.codeVerifier === undefined || input.deviceId === undefined) {
    throw providerFailure('VK callback is missing PKCE or device binding.');
  }
  const tokenUrl = new URL('https://id.vk.ru/oauth2/auth');
  tokenUrl.search = new URLSearchParams({
    grant_type: 'authorization_code',
    redirect_uri: requiredEnvironment('VK_REDIRECT_URI'),
    client_id: requiredEnvironment('VK_CLIENT_ID'),
    code_verifier: input.codeVerifier,
    device_id: input.deviceId,
  }).toString();
  const token = await postForm(tokenUrl.toString(), { code: input.code });
  const accessToken = requiredString(token, 'access_token');
  const infoUrl = new URL('https://id.vk.ru/oauth2/user_info');
  infoUrl.searchParams.set('client_id', requiredEnvironment('VK_CLIENT_ID'));
  const info = await postForm(infoUrl.toString(), {
    access_token: accessToken,
  });
  const user = recordValue(info, 'user');
  const firstName = optionalString(user, 'first_name') ?? '';
  const lastName = optionalString(user, 'last_name') ?? '';
  const displayName = `${firstName} ${lastName}`.trim() || 'VK User';
  return {
    profile: {
      provider: 'vk',
      subject: requiredSubject(user.user_id ?? token.user_id),
      displayName,
      email: optionalString(user, 'email') ?? optionalString(token, 'email'),
      avatarUrl: optionalString(user, 'avatar'),
    },
  };
}

function twitchIntegration() {
  const client = new TwitchAuthClient({
    clientId: requiredEnvironment('TWITCH_CLIENT_ID'),
    clientSecret: requiredEnvironment('TWITCH_CLIENT_SECRET'),
    redirectUri: requiredEnvironment('TWITCH_REDIRECT_URI'),
  });
  const cipher = TokenCipher.fromBase64(
    process.env.TOKEN_ENCRYPTION_KEY_ID ?? 'primary',
    requiredEnvironment('TOKEN_ENCRYPTION_KEY'),
  );
  return { client, cipher };
}

async function postForm(url: string, body: Record<string, string>) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  return readProviderResponse(response);
}

async function readProviderResponse(
  response: Response,
): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => undefined)) as unknown;
  if (!response.ok || !isRecord(body)) {
    throw providerFailure(
      `Identity provider returned HTTP ${response.status}.`,
    );
  }
  return body;
}

function codeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    throw new ServiceUnavailableException({
      statusCode: 503,
      code: 'integration_not_configured',
      message: `${name} is not configured.`,
    });
  }
  return value;
}

function configured(...names: string[]): boolean {
  return names.every((name) => Boolean(process.env[name]));
}

function requiredString(value: Record<string, unknown>, key: string): string {
  const result = value[key];
  if (typeof result !== 'string' || result.length === 0) {
    throw providerFailure(`Identity provider response is missing ${key}.`);
  }
  return result;
}

function optionalString(
  value: Record<string, unknown>,
  key: string,
): string | undefined {
  const result = value[key];
  return typeof result === 'string' && result.length > 0 ? result : undefined;
}

function requiredSubject(value: unknown): string {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value))
    return String(value);
  throw providerFailure('Identity provider response is missing user_id.');
}

function recordValue(
  value: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  const result = value[key];
  if (!isRecord(result))
    throw providerFailure(`Identity provider response is missing ${key}.`);
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function providerFailure(message: string): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    code: 'identity_provider_failed',
    message,
  });
}
