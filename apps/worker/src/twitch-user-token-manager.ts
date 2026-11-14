import type { AuthStore } from '@boss-battle/database';
import {
  TokenCipher,
  TwitchApiError,
  TwitchAuthClient,
} from '@boss-battle/twitch';

const refreshLeaseMs = 60_000;
const refreshSkewMs = 5 * 60_000;

export class TwitchTokenRefreshBusyError extends Error {
  public constructor() {
    super('Another worker is refreshing this Twitch token.');
    this.name = 'TwitchTokenRefreshBusyError';
  }
}

export class TwitchAuthorizationUnavailableError extends Error {
  public constructor() {
    super('Twitch authorization is unavailable.');
    this.name = 'TwitchAuthorizationUnavailableError';
  }
}

export class TwitchUserTokenManager {
  public constructor(
    private readonly store: AuthStore,
    private readonly authClient: TwitchAuthClient,
    private readonly cipher: TokenCipher,
    private readonly workerId: string,
  ) {}

  public async getAccessToken(
    streamerId: string,
    now = new Date(),
    forceRefresh = false,
  ): Promise<string> {
    const connection =
      await this.store.getTwitchConnectionForWorker(streamerId);
    if (connection === undefined || connection.status === 'revoked') {
      throw new TwitchAuthorizationUnavailableError();
    }
    if (
      !forceRefresh &&
      Date.parse(connection.accessTokenExpiresAt) >
        now.getTime() + refreshSkewMs
    ) {
      return this.cipher.decrypt(connection.accessTokenEncrypted);
    }

    const claimed = await this.store.claimTokenRefresh({
      streamerId,
      workerId: this.workerId,
      now: now.toISOString(),
      staleBefore: new Date(now.getTime() - refreshLeaseMs).toISOString(),
    });
    if (claimed === undefined) throw new TwitchTokenRefreshBusyError();
    try {
      const token = await this.authClient.refreshToken(
        this.cipher.decrypt(claimed.refreshTokenEncrypted),
      );
      const completed = await this.store.completeTokenRefresh({
        streamerId,
        workerId: this.workerId,
        accessTokenEncrypted: this.cipher.encrypt(token.accessToken),
        refreshTokenEncrypted: this.cipher.encrypt(token.refreshToken),
        scopes: token.scopes,
        accessTokenExpiresAt: new Date(
          now.getTime() + token.expiresInSeconds * 1_000,
        ).toISOString(),
        refreshedAt: now.toISOString(),
      });
      if (!completed) throw new Error('Twitch token refresh lease was lost.');
      return token.accessToken;
    } catch (error) {
      await this.store.releaseTokenRefresh({
        streamerId,
        workerId: this.workerId,
        error: errorMessage(error),
        now: now.toISOString(),
        revoked:
          error instanceof TwitchApiError &&
          (error.status === 400 || error.status === 401),
      });
      throw error;
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
