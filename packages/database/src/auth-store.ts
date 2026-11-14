import { createHash } from 'node:crypto';
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import type { IdentityProvider } from './account-identity-store.js';
import {
  dashboardSessions,
  accountAccess,
  oauthStates,
  streamers,
  twitchConnections,
} from './schema.js';

export type TwitchConnectionInput = Readonly<{
  streamerId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string;
  scopes: readonly string[];
  accessTokenExpiresAt: string;
  grantedAt: string;
}>;

export type AccountRole = 'member' | 'streamer' | 'operator';

export class AccountInactiveError extends Error {
  public constructor() {
    super('account_inactive');
  }
}

export type DashboardSession = Readonly<{
  streamerId: string;
  displayName: string;
  twitchBroadcasterId: string | null;
  twitchLogin: string | null;
  twitchDisplayName: string | null;
  publicSlug: string;
  accessRole: AccountRole;
  expiresAt: string;
}>;

export type WorkerTwitchConnection = Readonly<{
  streamerId: string;
  accessTokenEncrypted: string;
  refreshTokenEncrypted: string;
  scopes: readonly string[];
  accessTokenExpiresAt: string;
  status: string;
  version: bigint;
}>;

export class AuthStore {
  public constructor(private readonly db: Database) {}

  public async createOAuthState(input: {
    state: string;
    browserNonce: string;
    returnTo: string;
    provider?: IdentityProvider;
    action?: 'login' | 'link';
    streamerId?: string;
    codeVerifier?: string;
    expiresAt: string;
  }): Promise<void> {
    await this.db.insert(oauthStates).values({
      stateHash: hashSecret(input.state),
      browserNonceHash: hashSecret(input.browserNonce),
      returnTo: input.returnTo,
      provider: input.provider ?? 'twitch',
      action: input.action ?? 'login',
      streamerId: input.streamerId,
      codeVerifier: input.codeVerifier,
      expiresAt: input.expiresAt,
    });
  }

  public async consumeOAuthState(input: {
    state: string;
    browserNonce: string;
    now: string;
  }): Promise<
    | {
        returnTo: string;
        provider: string;
        action: string;
        streamerId: string | null;
        codeVerifier: string | null;
      }
    | undefined
  > {
    const [state] = await this.db
      .delete(oauthStates)
      .where(
        and(
          eq(oauthStates.stateHash, hashSecret(input.state)),
          eq(oauthStates.browserNonceHash, hashSecret(input.browserNonce)),
          gt(oauthStates.expiresAt, input.now),
        ),
      )
      .returning({
        returnTo: oauthStates.returnTo,
        provider: oauthStates.provider,
        action: oauthStates.action,
        streamerId: oauthStates.streamerId,
        codeVerifier: oauthStates.codeVerifier,
      });
    return state;
  }

  public async saveTwitchConnection(
    input: TwitchConnectionInput,
  ): Promise<void> {
    await this.db
      .insert(twitchConnections)
      .values({
        ...input,
        scopes: [...input.scopes],
        status: 'connected',
      })
      .onConflictDoUpdate({
        target: twitchConnections.streamerId,
        set: {
          accessTokenEncrypted: input.accessTokenEncrypted,
          refreshTokenEncrypted: input.refreshTokenEncrypted,
          scopes: [...input.scopes],
          accessTokenExpiresAt: input.accessTokenExpiresAt,
          status: 'connected',
          grantedAt: input.grantedAt,
          version: sql`${twitchConnections.version} + 1`,
          updatedAt: input.grantedAt,
        },
      });
  }

  public async getTwitchConnectionForWorker(
    streamerId: string,
  ): Promise<WorkerTwitchConnection | undefined> {
    const [connection] = await this.db
      .select({
        streamerId: twitchConnections.streamerId,
        accessTokenEncrypted: twitchConnections.accessTokenEncrypted,
        refreshTokenEncrypted: twitchConnections.refreshTokenEncrypted,
        scopes: twitchConnections.scopes,
        accessTokenExpiresAt: twitchConnections.accessTokenExpiresAt,
        status: twitchConnections.status,
        version: twitchConnections.version,
      })
      .from(twitchConnections)
      .where(eq(twitchConnections.streamerId, streamerId));
    return connection;
  }

  public async claimTokenRefresh(input: {
    streamerId: string;
    workerId: string;
    now: string;
    staleBefore: string;
  }): Promise<WorkerTwitchConnection | undefined> {
    const [connection] = await this.db
      .update(twitchConnections)
      .set({
        refreshLockedAt: input.now,
        refreshLockedBy: input.workerId,
        status: 'refresh_required',
        updatedAt: input.now,
      })
      .where(
        and(
          eq(twitchConnections.streamerId, input.streamerId),
          or(
            isNull(twitchConnections.refreshLockedAt),
            lt(twitchConnections.refreshLockedAt, input.staleBefore),
          ),
        ),
      )
      .returning({
        streamerId: twitchConnections.streamerId,
        accessTokenEncrypted: twitchConnections.accessTokenEncrypted,
        refreshTokenEncrypted: twitchConnections.refreshTokenEncrypted,
        scopes: twitchConnections.scopes,
        accessTokenExpiresAt: twitchConnections.accessTokenExpiresAt,
        status: twitchConnections.status,
        version: twitchConnections.version,
      });
    return connection;
  }

  public async completeTokenRefresh(input: {
    streamerId: string;
    workerId: string;
    accessTokenEncrypted: string;
    refreshTokenEncrypted: string;
    scopes: readonly string[];
    accessTokenExpiresAt: string;
    refreshedAt: string;
  }): Promise<boolean> {
    const rows = await this.db
      .update(twitchConnections)
      .set({
        accessTokenEncrypted: input.accessTokenEncrypted,
        refreshTokenEncrypted: input.refreshTokenEncrypted,
        scopes: [...input.scopes],
        accessTokenExpiresAt: input.accessTokenExpiresAt,
        status: 'connected',
        lastValidatedAt: input.refreshedAt,
        refreshLockedAt: null,
        refreshLockedBy: null,
        lastTokenError: null,
        version: sql`${twitchConnections.version} + 1`,
        updatedAt: input.refreshedAt,
      })
      .where(
        and(
          eq(twitchConnections.streamerId, input.streamerId),
          eq(twitchConnections.refreshLockedBy, input.workerId),
        ),
      )
      .returning({ streamerId: twitchConnections.streamerId });
    return rows.length === 1;
  }

  public async releaseTokenRefresh(input: {
    streamerId: string;
    workerId: string;
    error: string;
    now: string;
    revoked?: boolean;
  }): Promise<void> {
    await this.db
      .update(twitchConnections)
      .set({
        status: input.revoked === true ? 'revoked' : 'refresh_required',
        refreshLockedAt: null,
        refreshLockedBy: null,
        lastTokenError: input.error.slice(0, 2_000),
        updatedAt: input.now,
      })
      .where(
        and(
          eq(twitchConnections.streamerId, input.streamerId),
          eq(twitchConnections.refreshLockedBy, input.workerId),
        ),
      );
  }

  public async createSession(input: {
    sessionToken: string;
    streamerId: string;
    expiresAt: string;
    now: string;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Serialize issuance against account-status updates on any API replica.
      const [account] = await tx
        .select({ status: streamers.accountStatus })
        .from(streamers)
        .where(eq(streamers.id, input.streamerId))
        .for('share');
      if (account?.status !== 'active') throw new AccountInactiveError();
      await tx.insert(dashboardSessions).values({
        sessionHash: hashSecret(input.sessionToken),
        streamerId: input.streamerId,
        expiresAt: input.expiresAt,
        lastSeenAt: input.now,
        createdAt: input.now,
      });
    });
  }

  public async getSession(
    sessionToken: string,
    now: string,
  ): Promise<DashboardSession | undefined> {
    const [session] = await this.db
      .select({
        streamerId: streamers.id,
        displayName: streamers.displayName,
        twitchBroadcasterId: streamers.twitchBroadcasterId,
        twitchLogin: streamers.twitchLogin,
        twitchDisplayName: streamers.twitchDisplayName,
        publicSlug: streamers.publicSlug,
        accessRole: accountAccess.role,
        expiresAt: dashboardSessions.expiresAt,
      })
      .from(dashboardSessions)
      .innerJoin(streamers, eq(streamers.id, dashboardSessions.streamerId))
      .innerJoin(accountAccess, eq(accountAccess.streamerId, streamers.id))
      .where(
        and(
          eq(dashboardSessions.sessionHash, hashSecret(sessionToken)),
          gt(dashboardSessions.expiresAt, now),
          eq(streamers.accountStatus, 'active'),
        ),
      );
    if (session === undefined) return undefined;
    return { ...session, accessRole: readAccountRole(session.accessRole) };
  }

  public async deleteSession(sessionToken: string): Promise<void> {
    await this.db
      .delete(dashboardSessions)
      .where(eq(dashboardSessions.sessionHash, hashSecret(sessionToken)));
  }
}

export function hashSecret(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function readAccountRole(value: string): AccountRole {
  if (value === 'member' || value === 'streamer' || value === 'operator') {
    return value;
  }
  throw new Error(`Unsupported account role: ${value}`);
}
