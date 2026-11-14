import { randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  OnApplicationShutdown,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { DonationAlertsConnectionConflictError } from '@boss-battle/database';
import { TokenCipher } from '@boss-battle/twitch';
import { DatabaseService } from './database.service.js';
import { DonationAlertsQuotaService } from './donation-alerts-quota.service.js';
import { DonationAlertsLeaseService } from './donation-alerts-lease.service.js';
import { DonationAlertsSocket } from './donation-alerts-socket.js';
import {
  DonationAlertsClient,
  DonationAlertsProviderError,
} from './donation-alerts-client.js';

@Injectable()
export class DonationAlertsService implements OnApplicationShutdown {
  private readonly sessions = new Set<DonationAlertsSocket>();
  private stopped = false;
  public constructor(
    private readonly database: DatabaseService,
    private readonly quota: DonationAlertsQuotaService,
    private readonly leases: DonationAlertsLeaseService,
  ) {}

  public onApplicationShutdown() {
    this.stopped = true;
    for (const session of this.sessions) session.stop();
  }

  public get configured() {
    return [
      'DONATION_ALERTS_CLIENT_ID',
      'DONATION_ALERTS_CLIENT_SECRET',
      'DONATION_ALERTS_REDIRECT_URI',
      'TOKEN_ENCRYPTION_KEY',
    ].every((key) => Boolean(process.env[key]?.trim()));
  }

  public async status(streamerId: string) {
    const row = await this.database.donationAlertsStore.status(streamerId);
    let receiving = false;
    if (
      this.configured &&
      row?.accountId &&
      (await this.leases.receiving(streamerId, row.accountId, row.version))
    ) {
      // Redis may answer after the owner disconnected/replaced its grant.
      const current =
        await this.database.donationAlertsStore.status(streamerId);
      receiving =
        current?.accountId === row.accountId && current.version === row.version;
    }
    return {
      configured: this.configured,
      connected: row?.accountId != null,
      accountId: row?.accountId ?? null,
      displayName: row?.displayName ?? null,
      accessTokenExpiresAt: row?.accessTokenExpiresAt ?? null,
      receivingDonations: receiving,
    };
  }

  public async start(streamerId: string) {
    const { client } = integration(() => this.quota.acquire());
    const state = randomBytes(32).toString('base64url');
    const browserNonce = randomBytes(32).toString('base64url');
    await this.database.donationAlertsStore.begin({
      streamerId,
      state,
      browserNonce,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
    return {
      authorizationUrl: client.createAuthorizationUrl(state),
      browserNonce,
    };
  }

  public async callback(
    streamerId: string,
    input: { state: string; browserNonce: string; code: string },
  ) {
    const { client, cipher } = integration(() => this.quota.acquire());
    const now = new Date();
    const request = await this.database.donationAlertsStore.consume({
      streamerId,
      state: input.state,
      browserNonce: input.browserNonce,
      now: now.toISOString(),
    });
    if (!request)
      throw new UnauthorizedException({
        code: 'invalid_oauth_state',
        message: 'Invalid or expired DonationAlerts authorization.',
      });
    try {
      const token = await client.exchangeCode(input.code);
      const profile = await client.getCurrentUser(token.accessToken);
      await this.database.donationAlertsStore.saveGrant({
        streamerId,
        version: request.version,
        accountId: profile.id,
        displayName: profile.displayName,
        accessTokenEncrypted: cipher.encrypt(token.accessToken),
        refreshTokenEncrypted: cipher.encrypt(token.refreshToken),
        accessTokenExpiresAt: new Date(
          now.getTime() + token.expiresInSeconds * 1000,
        ).toISOString(),
        now: now.toISOString(),
      });
    } catch (error) {
      if (error instanceof DonationAlertsProviderError)
        throw new UnauthorizedException({
          code: 'donation_alerts_authorization_failed',
          message: 'DonationAlerts authorization failed. Start again.',
        });
      if (
        error instanceof DonationAlertsConnectionConflictError ||
        isAccountConflict(error)
      )
        throw new ConflictException({
          code: 'donation_alerts_connection_conflict',
          message:
            'Connection changed or DonationAlerts account is already linked.',
        });
      throw error;
    }
  }

  public async disconnect(streamerId: string) {
    await this.database.donationAlertsStore.disconnect(
      streamerId,
      new Date().toISOString(),
    );
  }

  // Internal transport credential, never expose through a controller/status DTO.
  public async accessGrant(streamerId: string) {
    const { client, cipher } = integration(() => this.quota.acquire());
    try {
      const grant = await this.database.donationAlertsStore.withGrant(
        streamerId,
        async (current) => {
          if (Date.parse(current.accessTokenExpiresAt) > Date.now() + 60_000)
            return undefined;
          const token = await client.refreshToken(
            cipher.decrypt(current.refreshTokenEncrypted),
          );
          return {
            accessTokenEncrypted: cipher.encrypt(token.accessToken),
            refreshTokenEncrypted: cipher.encrypt(token.refreshToken),
            accessTokenExpiresAt: new Date(
              Date.now() + token.expiresInSeconds * 1000,
            ).toISOString(),
          };
        },
      );
      if (!grant) return undefined;
      return {
        accountId: grant.accountId,
        connectionVersion: grant.connectionVersion,
        accessToken: cipher.decrypt(grant.accessTokenEncrypted),
      };
    } catch {
      // Keep grants on transient failures, but never return expired credentials
      // or leak crypto/provider error details to callers or logs.
      throw new ServiceUnavailableException({
        code: 'donation_alerts_credentials_unavailable',
        message: 'DonationAlerts credentials could not be refreshed.',
      });
    }
  }

  // Both helpers are server-only. Socket tokens must never enter public DTOs.
  public async prepareSocket(streamerId: string) {
    const { client } = integration(() => this.quota.acquire());
    const grant = await this.accessGrant(streamerId);
    if (!grant) return undefined;
    try {
      const profile = await client.getCurrentUser(grant.accessToken);
      if (profile.id !== grant.accountId)
        throw new DonationAlertsProviderError();
      return {
        accountId: grant.accountId,
        connectionVersion: grant.connectionVersion,
        socketConnectionToken: profile.socketConnectionToken,
      };
    } catch {
      throw socketUnavailable();
    }
  }

  public async authorizeSocket(
    streamerId: string,
    accountId: string,
    socketClientId: string,
    connectionVersion?: bigint,
  ) {
    const { client } = integration(() => this.quota.acquire());
    const grant = await this.accessGrant(streamerId);
    if (
      !grant ||
      grant.accountId !== accountId ||
      (connectionVersion !== undefined &&
        grant.connectionVersion !== connectionVersion)
    )
      return undefined;
    try {
      return await client.subscribeToDonations(
        grant.accessToken,
        grant.accountId,
        socketClientId,
      );
    } catch {
      throw socketUnavailable();
    }
  }

  public async openSocket(
    streamerId: string,
    handlers: Pick<
      ConstructorParameters<typeof DonationAlertsSocket>[0],
      'ready' | 'failed' | 'createSocket'
    >,
    expected?: { accountId: string; version: bigint },
  ) {
    if (this.stopped) return undefined;
    let session: DonationAlertsSocket | undefined;
    const lease = await this.leases.acquire(streamerId, () => {
      session?.stop();
    });
    if (!lease) return undefined;
    try {
      const prepared = await this.prepareSocket(streamerId);
      if (
        !prepared ||
        (expected &&
          (prepared.accountId !== expected.accountId ||
            prepared.connectionVersion !== expected.version)) ||
        !(await lease.confirm()) ||
        this.stopped
      ) {
        await lease.release();
        return undefined;
      }
      session = new DonationAlertsSocket({
        accountId: prepared.accountId,
        connectionToken: prepared.socketConnectionToken,
        authorize: async (clientId) => {
          if (!(await lease.confirm())) return undefined;
          return this.authorizeSocket(
            streamerId,
            prepared.accountId,
            clientId,
            prepared.connectionVersion,
          );
        },
        receive: async (resource) => {
          if (!(await lease.confirm()))
            throw new Error('Transport lease lost.');
          const result =
            await this.database.donationAlertsStore.receiveDonation({
              streamerId,
              accountId: prepared.accountId,
              connectionVersion: prepared.connectionVersion,
              resource,
              receivedAt: new Date().toISOString(),
            });
          if (result.outcome === 'connection_changed')
            throw new DonationAlertsConnectionConflictError();
        },
        ready: () => {
          if (!lease.active) {
            session?.stop();
            return;
          }
          void lease
            .markReady(prepared.accountId, prepared.connectionVersion)
            .then((ready) => {
              if (ready && session?.receiving && lease.active)
                handlers.ready?.();
              else session?.stop();
            })
            .catch(() => session?.stop());
        },
        stopped: () => {
          if (session) this.sessions.delete(session);
          void lease.release();
        },
        failed: handlers.failed,
        createSocket: handlers.createSocket,
      });
      this.sessions.add(session);
      return session;
    } catch (error) {
      await lease.release();
      throw error;
    }
  }

  /** Internal history read scoped to one connection generation; no damage/cursor mutation. */
  public async historyPage(
    streamerId: string,
    connectionVersion: bigint,
    page = 1,
  ) {
    const { client } = integration(() => this.quota.acquire());
    const grant = await this.accessGrant(streamerId);
    if (!grant || grant.connectionVersion !== connectionVersion)
      return undefined;
    try {
      const result = await client.getDonationsPage(grant.accessToken, page);
      const current =
        await this.database.donationAlertsStore.status(streamerId);
      // Ignore a response that finished after disconnect or account replacement.
      if (
        current?.version !== connectionVersion ||
        current.accountId !== grant.accountId
      )
        return undefined;
      return { accountId: grant.accountId, connectionVersion, ...result };
    } catch {
      throw new ServiceUnavailableException({
        code: 'donation_alerts_history_unavailable',
        message: 'DonationAlerts history could not be read.',
      });
    }
  }
}

function socketUnavailable() {
  return new ServiceUnavailableException({
    code: 'donation_alerts_socket_unavailable',
    message: 'DonationAlerts socket authorization failed.',
  });
}

function integration(beforeRequest: () => Promise<void>) {
  try {
    return {
      client: new DonationAlertsClient({
        beforeRequest,
        clientId: required('DONATION_ALERTS_CLIENT_ID'),
        clientSecret: required('DONATION_ALERTS_CLIENT_SECRET'),
        redirectUri: required('DONATION_ALERTS_REDIRECT_URI'),
      }),
      cipher: TokenCipher.fromBase64(
        process.env.TOKEN_ENCRYPTION_KEY_ID ?? 'primary',
        required('TOKEN_ENCRYPTION_KEY'),
      ),
    };
  } catch {
    throw new ServiceUnavailableException({
      code: 'integration_not_configured',
      message:
        'DonationAlerts OAuth credentials or token encryption key are missing or invalid.',
    });
  }
}
function required(name: string) {
  const value = process.env[name];
  if (!value?.trim()) throw new Error('Missing configuration.');
  return value;
}
function isAccountConflict(error: unknown): boolean {
  for (
    let depth = 0;
    depth < 3 && error && typeof error === 'object';
    depth++
  ) {
    const candidate = error as Record<string, unknown>;
    if (
      candidate.code === '23505' &&
      candidate.constraint_name ===
        'donation_alerts_connections_account_id_unique'
    )
      return true;
    error = candidate.cause;
  }
  return false;
}
