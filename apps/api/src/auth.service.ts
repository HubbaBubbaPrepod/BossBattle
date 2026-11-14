import { randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import {
  IdentityAlreadyLinkedError,
  ProviderAlreadyLinkedError,
  AccountInactiveError,
  type IdentityProvider,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  createAuthorization,
  exchangeProviderCode,
  type ProviderCallbackInput,
} from './auth-providers.js';

const oauthLifetimeMs = 10 * 60 * 1_000;
const sessionLifetimeMs = 30 * 24 * 60 * 60 * 1_000;

@Injectable()
export class AuthService {
  public constructor(private readonly database: DatabaseService) {}

  public async start(input: {
    provider: IdentityProvider;
    returnTo: string;
    linkToStreamerId?: string;
  }) {
    const state = randomSecret();
    const browserNonce = randomSecret();
    const codeVerifier = input.provider === 'vk' ? randomSecret() : undefined;
    const now = new Date();
    await this.database.authStore.createOAuthState({
      state,
      browserNonce,
      provider: input.provider,
      action: input.linkToStreamerId === undefined ? 'login' : 'link',
      streamerId: input.linkToStreamerId,
      codeVerifier,
      returnTo: normalizeReturnTo(input.returnTo),
      expiresAt: new Date(now.getTime() + oauthLifetimeMs).toISOString(),
    });
    return {
      authorizationUrl: createAuthorization({
        provider: input.provider,
        state,
        codeVerifier,
      }),
      browserNonce,
    };
  }

  public async callback(
    provider: IdentityProvider,
    input: ProviderCallbackInput & { state: string; browserNonce: string },
  ) {
    const now = new Date();
    const savedState = await this.database.authStore.consumeOAuthState({
      state: input.state,
      browserNonce: input.browserNonce,
      now: now.toISOString(),
    });
    if (savedState === undefined || savedState.provider !== provider) {
      throw unauthorized(
        'invalid_oauth_state',
        'OAuth state is invalid or expired.',
      );
    }

    const result = await exchangeProviderCode(provider, {
      code: input.code,
      deviceId: input.deviceId,
      codeVerifier: savedState.codeVerifier ?? undefined,
    });
    let streamerId: string;
    try {
      if (savedState.action === 'link') {
        if (savedState.streamerId === null) {
          throw unauthorized(
            'invalid_oauth_state',
            'Linked account is missing from OAuth state.',
          );
        }
        streamerId = savedState.streamerId;
        await this.database.accountIdentityStore.link(
          streamerId,
          result.profile,
          now.toISOString(),
        );
      } else {
        streamerId = await this.database.accountIdentityStore.resolveLogin(
          result.profile,
          now.toISOString(),
        );
        await this.database.accountAccessStore.ensureMember(
          streamerId,
          now.toISOString(),
        );
      }
    } catch (error) {
      if (error instanceof IdentityAlreadyLinkedError) {
        throw identityConflict(
          'identity_already_linked',
          'This identity is already linked to another Boss Battle account.',
        );
      }
      if (error instanceof ProviderAlreadyLinkedError) {
        throw identityConflict(
          'provider_already_linked',
          `Another ${provider} identity is already linked to this account.`,
        );
      }
      throw error;
    }

    if (result.twitch !== undefined) {
      await this.database.authStore.saveTwitchConnection({
        streamerId,
        accessTokenEncrypted: result.twitch.cipher.encrypt(
          result.twitch.accessToken,
        ),
        refreshTokenEncrypted: result.twitch.cipher.encrypt(
          result.twitch.refreshToken,
        ),
        scopes: result.twitch.scopes,
        accessTokenExpiresAt: new Date(
          now.getTime() + result.twitch.expiresInSeconds * 1_000,
        ).toISOString(),
        grantedAt: now.toISOString(),
      });
    }

    const sessionToken = randomSecret();
    const sessionExpiresAt = new Date(
      now.getTime() + sessionLifetimeMs,
    ).toISOString();
    try {
      await this.database.authStore.createSession({
        sessionToken,
        streamerId,
        expiresAt: sessionExpiresAt,
        now: now.toISOString(),
      });
    } catch (error) {
      if (error instanceof AccountInactiveError)
        throw new ForbiddenException({
          code: 'account_inactive',
          message: 'This account is not active. Contact support.',
        });
      throw error;
    }
    return { sessionToken, sessionExpiresAt, returnTo: savedState.returnTo };
  }

  public async getSession(sessionToken: string | undefined) {
    if (sessionToken === undefined) throw notAuthenticated();
    const session = await this.database.authStore.getSession(
      sessionToken,
      new Date().toISOString(),
    );
    if (session === undefined) throw notAuthenticated();
    return session;
  }

  public async logout(sessionToken: string | undefined): Promise<void> {
    if (sessionToken !== undefined)
      await this.database.authStore.deleteSession(sessionToken);
  }
}

export function readIdentityProvider(value: string): IdentityProvider {
  if (value === 'google' || value === 'vk' || value === 'twitch') return value;
  throw unauthorized(
    'unsupported_identity_provider',
    'Unsupported login provider.',
  );
}

export function normalizeReturnTo(returnTo: string): string {
  // WHATWG special URLs treat backslashes as slashes and strip control bytes.
  // A startsWith('/') check alone admits external redirects such as /\\host.
  return returnTo.startsWith('/') &&
    !returnTo.startsWith('//') &&
    // eslint-disable-next-line no-control-regex -- Reject bytes stripped by URL parsing.
    !/[\\\u0000-\u001f\u007f]/.test(returnTo)
    ? returnTo
    : '/dashboard';
}

function randomSecret(): string {
  return randomBytes(32).toString('base64url');
}

function identityConflict(code: string, message: string): ConflictException {
  return new ConflictException({ statusCode: 409, code, message });
}

function unauthorized(code: string, message: string): UnauthorizedException {
  return new UnauthorizedException({ statusCode: 401, code, message });
}

function notAuthenticated(): UnauthorizedException {
  return unauthorized('not_authenticated', 'Authentication is required.');
}
