import { createHash, randomUUID } from 'node:crypto';
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { Database } from './client.js';
import {
  streamers,
  twitchConnections,
  twitchEventSubSubscriptions,
} from './schema.js';

export type TwitchEventSubConnection = Readonly<{
  streamerId: string;
  broadcasterId: string;
  grantedScopes: readonly string[];
}>;

export type DesiredStoredEventSubSubscription = Readonly<{
  type: string;
  version: string;
  condition: Readonly<Record<string, string>>;
}>;

export type ClaimedEventSubSubscription = Readonly<{
  id: string;
  streamerId: string;
  type: string;
  version: string;
  condition: Readonly<Record<string, string>>;
  desired: boolean;
  twitchSubscriptionId: string | null;
  status: string;
  attemptCount: number;
}>;

export class TwitchEventSubStore {
  public constructor(private readonly db: Database) {}

  public async listConnections(): Promise<readonly TwitchEventSubConnection[]> {
    const rows = await this.db
      .select({
        streamerId: streamers.id,
        broadcasterId: sql<string>`${streamers.twitchBroadcasterId}`,
        grantedScopes: twitchConnections.scopes,
      })
      .from(twitchConnections)
      .innerJoin(streamers, eq(streamers.id, twitchConnections.streamerId))
      .where(
        and(
          isNotNull(streamers.twitchBroadcasterId),
          inArray(twitchConnections.status, [
            'connected',
            'scope_missing',
            'refresh_required',
            'error',
          ]),
        ),
      );
    return rows;
  }

  public async setConnectionScopeHealth(input: {
    streamerId: string;
    scopeMissing: boolean;
    now: string;
  }): Promise<void> {
    await this.db
      .update(twitchConnections)
      .set({
        status: input.scopeMissing ? 'scope_missing' : 'connected',
        updatedAt: input.now,
      })
      .where(eq(twitchConnections.streamerId, input.streamerId));
  }

  public async syncDesired(input: {
    streamerId: string;
    subscriptions: readonly DesiredStoredEventSubSubscription[];
    now: string;
  }): Promise<void> {
    await this.db.transaction(async (transaction) => {
      const desired = input.subscriptions.map((subscription) => ({
        ...subscription,
        conditionKey: conditionKey(subscription.condition),
      }));
      const keys = desired.map(
        (subscription) =>
          `${subscription.type}|${subscription.version}|${subscription.conditionKey}`,
      );
      const identity = sql<string>`concat_ws('|', ${twitchEventSubSubscriptions.subscriptionType}, ${twitchEventSubSubscriptions.subscriptionVersion}, ${twitchEventSubSubscriptions.conditionKey})`;
      const obsoleteWhere =
        keys.length === 0
          ? eq(twitchEventSubSubscriptions.streamerId, input.streamerId)
          : and(
              eq(twitchEventSubSubscriptions.streamerId, input.streamerId),
              notInArray(identity, keys),
            );
      await transaction
        .update(twitchEventSubSubscriptions)
        .set({
          desired: false,
          status: 'pending',
          availableAt: input.now,
          updatedAt: input.now,
        })
        .where(
          and(obsoleteWhere, eq(twitchEventSubSubscriptions.desired, true)),
        );

      for (const subscription of desired) {
        await transaction
          .insert(twitchEventSubSubscriptions)
          .values({
            id: randomUUID(),
            streamerId: input.streamerId,
            subscriptionType: subscription.type,
            subscriptionVersion: subscription.version,
            condition: subscription.condition,
            conditionKey: subscription.conditionKey,
            desired: true,
            availableAt: input.now,
            updatedAt: input.now,
          })
          .onConflictDoUpdate({
            target: [
              twitchEventSubSubscriptions.streamerId,
              twitchEventSubSubscriptions.subscriptionType,
              twitchEventSubSubscriptions.subscriptionVersion,
              twitchEventSubSubscriptions.conditionKey,
            ],
            set: {
              condition: subscription.condition,
              desired: true,
              availableAt: sql`case when ${twitchEventSubSubscriptions.desired} then ${twitchEventSubSubscriptions.availableAt} else ${input.now}::timestamptz end`,
              updatedAt: input.now,
            },
          });
      }
    });
  }

  public async claimBatch(input: {
    workerId: string;
    now: string;
    staleBefore: string;
    limit: number;
  }): Promise<readonly ClaimedEventSubSubscription[]> {
    return this.db.transaction(async (transaction) => {
      const rows = await transaction
        .select()
        .from(twitchEventSubSubscriptions)
        .where(
          and(
            lte(twitchEventSubSubscriptions.availableAt, input.now),
            or(
              isNull(twitchEventSubSubscriptions.lockedAt),
              lt(twitchEventSubSubscriptions.lockedAt, input.staleBefore),
            ),
          ),
        )
        .orderBy(
          asc(twitchEventSubSubscriptions.availableAt),
          asc(twitchEventSubSubscriptions.id),
        )
        .limit(Math.min(Math.max(input.limit, 1), 100))
        .for('update', { skipLocked: true });
      if (rows.length === 0) return [];
      await transaction
        .update(twitchEventSubSubscriptions)
        .set({
          lockedAt: input.now,
          lockedBy: input.workerId,
          attemptCount: sql`${twitchEventSubSubscriptions.attemptCount} + 1`,
        })
        .where(
          inArray(
            twitchEventSubSubscriptions.id,
            rows.map((row) => row.id),
          ),
        );
      return rows.map((row) => ({
        id: row.id,
        streamerId: row.streamerId,
        type: row.subscriptionType,
        version: row.subscriptionVersion,
        condition: row.condition,
        desired: row.desired,
        twitchSubscriptionId: row.twitchSubscriptionId,
        status: row.status,
        attemptCount: row.attemptCount + 1,
      }));
    });
  }

  public async complete(input: {
    id: string;
    workerId: string;
    status:
      'verification_pending' | 'enabled' | 'revoked' | 'authorization_required';
    twitchSubscriptionId?: string | null;
    remoteStatus?: string | null;
    nextCheckAt: string;
    now: string;
  }): Promise<boolean> {
    const rows = await this.db
      .update(twitchEventSubSubscriptions)
      .set({
        status: input.status,
        ...(input.twitchSubscriptionId === undefined
          ? {}
          : { twitchSubscriptionId: input.twitchSubscriptionId }),
        ...(input.remoteStatus === undefined
          ? {}
          : { remoteStatus: input.remoteStatus }),
        availableAt: input.nextCheckAt,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
        lastReconciledAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(twitchEventSubSubscriptions.id, input.id),
          eq(twitchEventSubSubscriptions.lockedBy, input.workerId),
        ),
      )
      .returning({ id: twitchEventSubSubscriptions.id });
    return rows.length === 1;
  }

  public async releaseWithBackoff(input: {
    id: string;
    workerId: string;
    availableAt: string;
    error: string;
  }): Promise<void> {
    await this.db
      .update(twitchEventSubSubscriptions)
      .set({
        status: 'retry',
        availableAt: input.availableAt,
        lockedAt: null,
        lockedBy: null,
        lastError: input.error.slice(0, 2_000),
      })
      .where(
        and(
          eq(twitchEventSubSubscriptions.id, input.id),
          eq(twitchEventSubSubscriptions.lockedBy, input.workerId),
        ),
      );
  }

  public async deleteObsolete(input: {
    id: string;
    workerId: string;
  }): Promise<boolean> {
    const rows = await this.db
      .delete(twitchEventSubSubscriptions)
      .where(
        and(
          eq(twitchEventSubSubscriptions.id, input.id),
          eq(twitchEventSubSubscriptions.lockedBy, input.workerId),
          eq(twitchEventSubSubscriptions.desired, false),
        ),
      )
      .returning({ id: twitchEventSubSubscriptions.id });
    return rows.length === 1;
  }

  public async recordWebhookStatus(input: {
    streamerId: string;
    type: string;
    version: string;
    condition: Readonly<Record<string, string>>;
    twitchSubscriptionId: string;
    remoteStatus: string;
    status: 'verification_pending' | 'enabled' | 'revoked';
    now: string;
  }): Promise<boolean> {
    const rows = await this.db
      .update(twitchEventSubSubscriptions)
      .set({
        twitchSubscriptionId: input.twitchSubscriptionId,
        remoteStatus: input.remoteStatus,
        status: input.status,
        availableAt: input.now,
        lastError: null,
        lastReconciledAt: input.now,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(twitchEventSubSubscriptions.streamerId, input.streamerId),
          eq(twitchEventSubSubscriptions.subscriptionType, input.type),
          eq(twitchEventSubSubscriptions.subscriptionVersion, input.version),
          eq(
            twitchEventSubSubscriptions.conditionKey,
            conditionKey(input.condition),
          ),
        ),
      )
      .returning({ id: twitchEventSubSubscriptions.id });
    return rows.length === 1;
  }
}

export function conditionKey(
  condition: Readonly<Record<string, string>>,
): string {
  const canonical = JSON.stringify(
    Object.entries(condition).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  );
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
