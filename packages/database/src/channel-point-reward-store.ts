import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import type { Database } from './client.js';
import { managedChannelPointRewards, streamers } from './schema.js';

export type ClaimedChannelPointReward = Readonly<{
  id: string;
  streamerId: string;
  broadcasterId: string;
  rewardSlot: number;
  twitchRewardId: string | null;
  desiredBattleId: string | null;
  desiredTitle: string;
  desiredPrompt: string;
  desiredCost: bigint;
  desiredEnabled: boolean;
  syncStatus: string;
  attemptCount: number;
}>;

export class ChannelPointRewardStore {
  public constructor(private readonly db: Database) {}

  public async claimBatch(input: {
    workerId: string;
    now: string;
    staleBefore: string;
    limit: number;
  }): Promise<readonly ClaimedChannelPointReward[]> {
    return this.db.transaction(async (transaction) => {
      const rows = await transaction
        .select({
          id: managedChannelPointRewards.id,
          streamerId: managedChannelPointRewards.streamerId,
          broadcasterId: sql<string>`${streamers.twitchBroadcasterId}`,
          rewardSlot: managedChannelPointRewards.rewardSlot,
          twitchRewardId: managedChannelPointRewards.twitchRewardId,
          desiredBattleId: managedChannelPointRewards.desiredBattleId,
          desiredTitle: managedChannelPointRewards.desiredTitle,
          desiredPrompt: managedChannelPointRewards.desiredPrompt,
          desiredCost: managedChannelPointRewards.desiredCost,
          desiredEnabled: managedChannelPointRewards.desiredEnabled,
          syncStatus: managedChannelPointRewards.syncStatus,
          attemptCount: managedChannelPointRewards.attemptCount,
        })
        .from(managedChannelPointRewards)
        .innerJoin(
          streamers,
          eq(streamers.id, managedChannelPointRewards.streamerId),
        )
        .where(
          and(
            isNotNull(managedChannelPointRewards.desiredTitle),
            isNotNull(streamers.twitchBroadcasterId),
            isNotNull(managedChannelPointRewards.desiredPrompt),
            isNotNull(managedChannelPointRewards.desiredCost),
            lte(managedChannelPointRewards.availableAt, input.now),
            or(
              isNull(managedChannelPointRewards.lockedAt),
              lt(managedChannelPointRewards.lockedAt, input.staleBefore),
            ),
          ),
        )
        .orderBy(
          asc(managedChannelPointRewards.availableAt),
          asc(managedChannelPointRewards.id),
        )
        .limit(Math.min(Math.max(input.limit, 1), 100))
        .for('update', { of: managedChannelPointRewards, skipLocked: true });
      if (rows.length === 0) return [];
      await transaction
        .update(managedChannelPointRewards)
        .set({
          lockedAt: input.now,
          lockedBy: input.workerId,
          attemptCount: sql`${managedChannelPointRewards.attemptCount} + 1`,
        })
        .where(
          inArray(
            managedChannelPointRewards.id,
            rows.map((row) => row.id),
          ),
        );
      return rows.map((row) => {
        if (
          row.desiredTitle === null ||
          row.desiredPrompt === null ||
          row.desiredCost === null
        ) {
          throw new Error('Claimed Channel Points reward is incomplete.');
        }
        return {
          ...row,
          desiredTitle: row.desiredTitle,
          desiredPrompt: row.desiredPrompt,
          desiredCost: row.desiredCost,
          attemptCount: row.attemptCount + 1,
        };
      });
    });
  }

  public async complete(input: {
    id: string;
    workerId: string;
    twitchRewardId: string | null;
    observedTitle: string | null;
    observedPrompt: string | null;
    observedCost: bigint | null;
    observedEnabled: boolean | null;
    synchronizedAt: string;
    nextCheckAt: string;
  }): Promise<boolean> {
    const rows = await this.db
      .update(managedChannelPointRewards)
      .set({
        twitchRewardId: input.twitchRewardId,
        observedTitle: input.observedTitle,
        observedPrompt: input.observedPrompt,
        observedCost: input.observedCost,
        observedEnabled: input.observedEnabled,
        syncStatus: 'synchronized',
        availableAt: input.nextCheckAt,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
        lastSynchronizedAt: input.synchronizedAt,
        updatedAt: input.synchronizedAt,
      })
      .where(
        and(
          eq(managedChannelPointRewards.id, input.id),
          eq(managedChannelPointRewards.lockedBy, input.workerId),
        ),
      )
      .returning({ id: managedChannelPointRewards.id });
    return rows.length === 1;
  }

  public async markUnavailable(input: {
    ids: readonly string[];
    workerId: string;
    status: 'authorization_required' | 'unsupported_channel';
    error: string;
    nextCheckAt: string;
  }): Promise<void> {
    if (input.ids.length === 0) return;
    await this.db
      .update(managedChannelPointRewards)
      .set({
        syncStatus: input.status,
        availableAt: input.nextCheckAt,
        lockedAt: null,
        lockedBy: null,
        lastError: input.error.slice(0, 2_000),
      })
      .where(
        and(
          inArray(managedChannelPointRewards.id, input.ids),
          eq(managedChannelPointRewards.lockedBy, input.workerId),
        ),
      );
  }

  public async releaseWithBackoff(input: {
    ids: readonly string[];
    workerId: string;
    availableAt: string;
    error: string;
  }): Promise<void> {
    if (input.ids.length === 0) return;
    await this.db
      .update(managedChannelPointRewards)
      .set({
        syncStatus: 'failed_retryable',
        availableAt: input.availableAt,
        lockedAt: null,
        lockedBy: null,
        lastError: input.error.slice(0, 2_000),
      })
      .where(
        and(
          inArray(managedChannelPointRewards.id, input.ids),
          eq(managedChannelPointRewards.lockedBy, input.workerId),
        ),
      );
  }
}
