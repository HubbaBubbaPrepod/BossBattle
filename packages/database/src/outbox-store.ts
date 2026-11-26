import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import { outboxEvents } from './schema.js';

export function alertReplayStreamKey(streamerId: string): string {
  return `boss-battle:alerts:replay:${streamerId}`;
}

export type ClaimedOutboxEvent = Readonly<{
  id: string;
  streamerId: string;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: bigint;
  eventType: string;
  schemaVersion: number;
  payload: unknown;
  createdAt: string;
  attemptCount: number;
}>;

export class OutboxStore {
  public constructor(private readonly db: Database) {}

  public async claimBatch(input: {
    workerId: string;
    now: string;
    staleBefore: string;
    limit: number;
  }): Promise<readonly ClaimedOutboxEvent[]> {
    return this.db.transaction(async (transaction) => {
      const rows = await transaction
        .select()
        .from(outboxEvents)
        .where(
          and(
            isNull(outboxEvents.publishedAt),
            lte(outboxEvents.availableAt, input.now),
            or(
              isNull(outboxEvents.lockedAt),
              lt(outboxEvents.lockedAt, input.staleBefore),
            ),
          ),
        )
        .orderBy(asc(outboxEvents.createdAt), asc(outboxEvents.id))
        .limit(Math.min(Math.max(input.limit, 1), 100))
        .for('update', { skipLocked: true });

      if (rows.length === 0) return [];
      await transaction
        .update(outboxEvents)
        .set({
          lockedAt: input.now,
          lockedBy: input.workerId,
          attemptCount: sql`${outboxEvents.attemptCount} + 1`,
        })
        .where(
          inArray(
            outboxEvents.id,
            rows.map((row) => row.id),
          ),
        );

      return rows.map((row) => ({
        id: row.id,
        streamerId: row.streamerId,
        aggregateType: row.aggregateType,
        aggregateId: row.aggregateId,
        aggregateVersion: row.aggregateVersion,
        eventType: row.eventType,
        schemaVersion: row.schemaVersion,
        payload: row.payload,
        createdAt: row.createdAt,
        attemptCount: row.attemptCount + 1,
      }));
    });
  }

  public async markPublished(input: {
    eventId: string;
    workerId: string;
    publishedAt: string;
  }): Promise<boolean> {
    const rows = await this.db
      .update(outboxEvents)
      .set({
        publishedAt: input.publishedAt,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      })
      .where(
        and(
          eq(outboxEvents.id, input.eventId),
          eq(outboxEvents.lockedBy, input.workerId),
          isNull(outboxEvents.publishedAt),
        ),
      )
      .returning({ id: outboxEvents.id });
    return rows.length === 1;
  }

  public async releaseWithBackoff(input: {
    eventId: string;
    workerId: string;
    availableAt: string;
    error: string;
  }): Promise<void> {
    await this.db
      .update(outboxEvents)
      .set({
        availableAt: input.availableAt,
        lockedAt: null,
        lockedBy: null,
        lastError: input.error.slice(0, 2_000),
      })
      .where(
        and(
          eq(outboxEvents.id, input.eventId),
          eq(outboxEvents.lockedBy, input.workerId),
          isNull(outboxEvents.publishedAt),
        ),
      );
  }
}
