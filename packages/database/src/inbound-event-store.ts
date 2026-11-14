import { randomUUID } from 'node:crypto';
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
import { inboundEvents, streamers } from './schema.js';

export type ClaimedInboundEvent = Readonly<{
  id: string;
  provider: string;
  providerEventId: string;
  providerEventType: string;
  streamerId: string;
  occurredAt: string | null;
  rawPayload: unknown;
  receivedAt: string;
  attemptCount: number;
}>;

export class InboundEventStore {
  public constructor(private readonly db: Database) {}

  public async resolveStreamerId(
    twitchBroadcasterId: string,
  ): Promise<string | undefined> {
    const [streamer] = await this.db
      .select({ id: streamers.id })
      .from(streamers)
      .where(eq(streamers.twitchBroadcasterId, twitchBroadcasterId));
    return streamer?.id;
  }

  public async receive(input: {
    provider: string;
    providerEventId: string;
    providerEventType: string;
    streamerId?: string;
    occurredAt?: string;
    receivedAt: string;
    rawPayload: unknown;
    processingStatus?: 'pending' | 'processed';
    processingOutcome?: string;
  }): Promise<{ inserted: boolean; id?: string }> {
    const id = randomUUID();
    const [inserted] = await this.db
      .insert(inboundEvents)
      .values({
        id,
        provider: input.provider,
        providerEventId: input.providerEventId,
        providerEventType: input.providerEventType,
        streamerId: input.streamerId,
        occurredAt: input.occurredAt,
        receivedAt: input.receivedAt,
        rawPayload: input.rawPayload,
        processingStatus: input.processingStatus ?? 'pending',
        processingOutcome: input.processingOutcome,
        ...(input.processingStatus === 'processed'
          ? { processedAt: input.receivedAt }
          : {}),
      })
      .onConflictDoNothing({
        target: [inboundEvents.provider, inboundEvents.providerEventId],
      })
      .returning({ id: inboundEvents.id });
    return inserted === undefined
      ? { inserted: false }
      : { inserted: true, id: inserted.id };
  }

  public async claimBatch(input: {
    workerId: string;
    now: string;
    staleBefore: string;
    limit: number;
  }): Promise<readonly ClaimedInboundEvent[]> {
    return this.db.transaction(async (transaction) => {
      const rows = await transaction
        .select()
        .from(inboundEvents)
        .where(
          and(
            eq(inboundEvents.processingStatus, 'pending'),
            isNotNull(inboundEvents.streamerId),
            lte(inboundEvents.availableAt, input.now),
            or(
              isNull(inboundEvents.lockedAt),
              lt(inboundEvents.lockedAt, input.staleBefore),
            ),
          ),
        )
        .orderBy(asc(inboundEvents.receivedAt), asc(inboundEvents.id))
        .limit(Math.min(Math.max(input.limit, 1), 100))
        .for('update', { skipLocked: true });
      if (rows.length === 0) return [];
      await transaction
        .update(inboundEvents)
        .set({
          lockedAt: input.now,
          lockedBy: input.workerId,
          attemptCount: sql`${inboundEvents.attemptCount} + 1`,
        })
        .where(
          inArray(
            inboundEvents.id,
            rows.map((row) => row.id),
          ),
        );
      return rows.map((row) => ({
        id: row.id,
        provider: row.provider,
        providerEventId: row.providerEventId,
        providerEventType: row.providerEventType,
        streamerId: row.streamerId!,
        occurredAt: row.occurredAt,
        rawPayload: row.rawPayload,
        receivedAt: row.receivedAt,
        attemptCount: row.attemptCount + 1,
      }));
    });
  }

  public async markProcessed(input: {
    eventId: string;
    workerId: string;
    outcome: string;
    processedAt: string;
  }): Promise<boolean> {
    const rows = await this.db
      .update(inboundEvents)
      .set({
        processingStatus: 'processed',
        processingOutcome: input.outcome,
        processedAt: input.processedAt,
        lockedAt: null,
        lockedBy: null,
        lastError: null,
      })
      .where(
        and(
          eq(inboundEvents.id, input.eventId),
          eq(inboundEvents.lockedBy, input.workerId),
          eq(inboundEvents.processingStatus, 'pending'),
        ),
      )
      .returning({ id: inboundEvents.id });
    return rows.length === 1;
  }

  public async releaseWithBackoff(input: {
    eventId: string;
    workerId: string;
    availableAt: string;
    error: string;
  }): Promise<void> {
    await this.db
      .update(inboundEvents)
      .set({
        availableAt: input.availableAt,
        lockedAt: null,
        lockedBy: null,
        lastError: input.error.slice(0, 2_000),
      })
      .where(
        and(
          eq(inboundEvents.id, input.eventId),
          eq(inboundEvents.lockedBy, input.workerId),
          eq(inboundEvents.processingStatus, 'pending'),
        ),
      );
  }
}
