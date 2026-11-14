import { asc, eq } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  managedChannelPointRewards,
  twitchConnections,
  twitchEventSubSubscriptions,
} from './schema.js';

export type TwitchIntegrationSnapshot = Readonly<{
  connection:
    | Readonly<{
        status: string;
        scopes: readonly string[];
        accessTokenExpiresAt: string;
        grantedAt: string;
        lastValidatedAt: string | null;
        lastError: string | null;
        updatedAt: string;
      }>
    | undefined;
  subscriptions: readonly Readonly<{
    type: string;
    version: string;
    desired: boolean;
    status: string;
    remoteStatus: string | null;
    lastError: string | null;
    lastReconciledAt: string | null;
  }>[];
  rewards: readonly Readonly<{
    slot: number;
    twitchRewardId: string | null;
    title: string | null;
    cost: bigint | null;
    enabled: boolean;
    status: string;
    lastError: string | null;
    lastSynchronizedAt: string | null;
  }>[];
}>;

export class TwitchIntegrationStore {
  public constructor(private readonly db: Database) {}

  public async getForStreamer(
    streamerId: string,
  ): Promise<TwitchIntegrationSnapshot> {
    const [connections, subscriptions, rewards] = await Promise.all([
      this.db
        .select({
          status: twitchConnections.status,
          scopes: twitchConnections.scopes,
          accessTokenExpiresAt: twitchConnections.accessTokenExpiresAt,
          grantedAt: twitchConnections.grantedAt,
          lastValidatedAt: twitchConnections.lastValidatedAt,
          lastError: twitchConnections.lastTokenError,
          updatedAt: twitchConnections.updatedAt,
        })
        .from(twitchConnections)
        .where(eq(twitchConnections.streamerId, streamerId))
        .limit(1),
      this.db
        .select({
          type: twitchEventSubSubscriptions.subscriptionType,
          version: twitchEventSubSubscriptions.subscriptionVersion,
          desired: twitchEventSubSubscriptions.desired,
          status: twitchEventSubSubscriptions.status,
          remoteStatus: twitchEventSubSubscriptions.remoteStatus,
          lastError: twitchEventSubSubscriptions.lastError,
          lastReconciledAt: twitchEventSubSubscriptions.lastReconciledAt,
        })
        .from(twitchEventSubSubscriptions)
        .where(eq(twitchEventSubSubscriptions.streamerId, streamerId))
        .orderBy(
          asc(twitchEventSubSubscriptions.subscriptionType),
          asc(twitchEventSubSubscriptions.subscriptionVersion),
        ),
      this.db
        .select({
          slot: managedChannelPointRewards.rewardSlot,
          twitchRewardId: managedChannelPointRewards.twitchRewardId,
          title: managedChannelPointRewards.desiredTitle,
          cost: managedChannelPointRewards.desiredCost,
          enabled: managedChannelPointRewards.desiredEnabled,
          status: managedChannelPointRewards.syncStatus,
          lastError: managedChannelPointRewards.lastError,
          lastSynchronizedAt: managedChannelPointRewards.lastSynchronizedAt,
        })
        .from(managedChannelPointRewards)
        .where(eq(managedChannelPointRewards.streamerId, streamerId))
        .orderBy(asc(managedChannelPointRewards.rewardSlot)),
    ]);

    return { connection: connections.at(0), subscriptions, rewards };
  }
}
