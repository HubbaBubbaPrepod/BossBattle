import { createHash, randomUUID } from 'node:crypto';
import { readDonationAlertsResource } from '@boss-battle/domain';
import { and, eq, gt, isNotNull, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  donationAlertsConnections as connections,
  donationAlertsOAuthRequests as requests,
  inboundEvents,
} from './schema.js';

export class DonationAlertsConnectionConflictError extends Error {
  public constructor() {
    super('DonationAlerts connection changed. Start authorization again.');
  }
}

export class DonationAlertsStore {
  public constructor(private readonly db: Database) {}

  /** Internal receiver discovery: keyset pagination, no credentials in projection. */
  public async connectedPage(after?: string, limit = 100) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error('Invalid connection page size.');
    return this.db
      .select({
        streamerId: connections.streamerId,
        accountId: connections.accountId,
        version: connections.version,
      })
      .from(connections)
      .where(
        and(
          isNotNull(connections.accountId),
          isNotNull(connections.accessTokenEncrypted),
          isNotNull(connections.refreshTokenEncrypted),
          isNotNull(connections.accessTokenExpiresAt),
          after ? gt(connections.streamerId, after) : undefined,
        ),
      )
      .orderBy(connections.streamerId)
      .limit(limit);
  }

  public async begin(input: {
    streamerId: string;
    state: string;
    browserNonce: string;
    expiresAt: string;
  }) {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(connections)
        .values({ streamerId: input.streamerId })
        .onConflictDoNothing();
      const [connection] = await tx
        .select({ version: connections.version })
        .from(connections)
        .where(eq(connections.streamerId, input.streamerId))
        .for('update');
      if (!connection) throw new DonationAlertsConnectionConflictError();
      await tx.insert(requests).values({
        stateHash: hash(input.state),
        browserNonceHash: hash(input.browserNonce),
        streamerId: input.streamerId,
        connectionVersion: connection.version,
        expiresAt: input.expiresAt,
      });
    });
  }

  public async consume(input: {
    streamerId: string;
    state: string;
    browserNonce: string;
    now: string;
  }) {
    const [row] = await this.db
      .delete(requests)
      .where(
        and(
          eq(requests.stateHash, hash(input.state)),
          eq(requests.browserNonceHash, hash(input.browserNonce)),
          eq(requests.streamerId, input.streamerId),
          gt(requests.expiresAt, input.now),
        ),
      )
      .returning({ version: requests.connectionVersion });
    return row;
  }

  public async saveGrant(input: {
    streamerId: string;
    version: bigint;
    accountId: string;
    displayName: string;
    accessTokenEncrypted: string;
    refreshTokenEncrypted: string;
    accessTokenExpiresAt: string;
    now: string;
  }) {
    const [row] = await this.db
      .update(connections)
      .set({
        accountId: input.accountId,
        displayName: input.displayName,
        accessTokenEncrypted: input.accessTokenEncrypted,
        refreshTokenEncrypted: input.refreshTokenEncrypted,
        accessTokenExpiresAt: input.accessTokenExpiresAt,
        version: sql`${connections.version} + 1`,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(connections.streamerId, input.streamerId),
          eq(connections.version, input.version),
        ),
      )
      .returning({ streamerId: connections.streamerId });
    if (!row) throw new DonationAlertsConnectionConflictError();
  }

  public async status(streamerId: string) {
    const [row] = await this.db
      .select({
        accountId: connections.accountId,
        displayName: connections.displayName,
        accessTokenExpiresAt: connections.accessTokenExpiresAt,
        version: connections.version,
      })
      .from(connections)
      .where(eq(connections.streamerId, streamerId));
    return row;
  }

  // Server-only: serialize rotating refresh tokens across API/worker instances.
  // The callback must bound its network request; disconnect takes the same lock.
  public async withGrant(
    streamerId: string,
    renew: (grant: {
      accessTokenEncrypted: string;
      refreshTokenEncrypted: string;
      accessTokenExpiresAt: string;
    }) => Promise<
      | {
          accessTokenEncrypted: string;
          refreshTokenEncrypted: string;
          accessTokenExpiresAt: string;
        }
      | undefined
    >,
  ) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(connections)
        .where(eq(connections.streamerId, streamerId))
        .for('update');
      if (
        !row?.accountId ||
        !row.accessTokenEncrypted ||
        !row.refreshTokenEncrypted ||
        !row.accessTokenExpiresAt
      )
        return undefined;
      const current = {
        accessTokenEncrypted: row.accessTokenEncrypted,
        refreshTokenEncrypted: row.refreshTokenEncrypted,
        accessTokenExpiresAt: row.accessTokenExpiresAt,
      };
      const updated = await renew(current);
      if (updated) {
        await tx
          .update(connections)
          .set({ ...updated, updatedAt: new Date().toISOString() })
          .where(eq(connections.streamerId, streamerId));
      }
      return {
        accountId: row.accountId,
        connectionVersion: row.version,
        ...current,
        ...updated,
      };
    });
  }

  /** Authenticated transport only; account/version check and inbox insert are atomic. */
  public async receiveDonation(input: {
    streamerId: string;
    accountId: string;
    connectionVersion: bigint;
    resource: unknown;
    receivedAt: string;
  }) {
    if (
      !/^[1-9]\d{0,19}$/.test(input.accountId) ||
      !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(input.receivedAt) ||
      !Number.isFinite(Date.parse(input.receivedAt))
    )
      throw new TypeError('Invalid DonationAlerts intake context.');
    const donation = readDonationAlertsResource(input.resource);
    if (!donation)
      return { inserted: false, outcome: 'invalid_resource' } as const;
    return this.db.transaction(async (tx) => {
      const [connection] = await tx
        .select({
          accountId: connections.accountId,
          version: connections.version,
          accessTokenEncrypted: connections.accessTokenEncrypted,
        })
        .from(connections)
        .where(eq(connections.streamerId, input.streamerId))
        .for('update');
      if (
        !connection?.accessTokenEncrypted ||
        connection.accountId !== input.accountId ||
        connection.version !== input.connectionVersion
      )
        return { inserted: false, outcome: 'connection_changed' } as const;
      const [event] = await tx
        .insert(inboundEvents)
        .values({
          id: randomUUID(),
          provider: 'donation_alerts',
          providerEventId: `${input.accountId}:${donation.id}`,
          providerEventType: 'donation.received.v1',
          streamerId: input.streamerId,
          occurredAt: input.receivedAt,
          receivedAt: input.receivedAt,
          rawPayload: { accountId: input.accountId, donation: input.resource },
        })
        .onConflictDoNothing({
          target: [inboundEvents.provider, inboundEvents.providerEventId],
        })
        .returning({ id: inboundEvents.id });
      return event
        ? ({ inserted: true, id: event.id, outcome: 'inserted' } as const)
        : ({ inserted: false, outcome: 'duplicate' } as const);
    });
  }

  public async disconnect(streamerId: string, now: string) {
    await this.db.transaction(async (tx) => {
      // The row is retained to fence callbacks already exchanging a code.
      await tx
        .update(connections)
        .set({
          accountId: null,
          displayName: null,
          accessTokenEncrypted: null,
          refreshTokenEncrypted: null,
          accessTokenExpiresAt: null,
          version: sql`${connections.version} + 1`,
          updatedAt: now,
        })
        .where(eq(connections.streamerId, streamerId));
      await tx.delete(requests).where(eq(requests.streamerId, streamerId));
    });
  }
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
