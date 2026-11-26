import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  hiddenDonorMessages,
  hits,
  inboundEvents,
  outboxEvents,
  paymentTransactions,
  streamerModerators,
  streamers,
} from './schema.js';

export class ModeratorAccessDeniedError extends Error {}
export class ModeratorAccountNotFoundError extends Error {}

export class ModeratorAccessStore {
  public constructor(private readonly db: Database) {}

  public async findHiddenAlertIds(streamerId: string, eventIds: string[]) {
    if (eventIds.length === 0) return [];
    const rows = await this.db
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .leftJoin(
        hits,
        sql`${outboxEvents.payload}->'hit'->>'id' = ${hits.id}::text`,
      )
      .where(
        and(
          eq(outboxEvents.streamerId, streamerId),
          eq(outboxEvents.eventType, 'battle.hit.v1'),
          inArray(outboxEvents.id, eventIds),
          sql`exists (
            select 1 from outbox_events hidden
            where hidden.streamer_id = ${outboxEvents.streamerId}
              and hidden.aggregate_type = 'moderation'
              and hidden.aggregate_id in (${outboxEvents.id}, ${hits.paymentTransactionId})
              and hidden.aggregate_version = 1
              and hidden.event_type = 'overlay.alert.hidden.v1'
              and hidden.payload->'eventIds' ? ${outboxEvents.id}::text
          )`,
        ),
      );
    return rows.map(({ id }) => id);
  }

  public async list(streamerId: string) {
    return this.db
      .select({
        id: streamers.id,
        displayName: streamers.displayName,
        grantedAt: streamerModerators.grantedAt,
      })
      .from(streamerModerators)
      .innerJoin(streamers, eq(streamers.id, streamerModerators.moderatorId))
      .where(
        and(
          eq(streamerModerators.streamerId, streamerId),
          isNull(streamerModerators.revokedAt),
        ),
      );
  }
  public async grant(streamerId: string, moderatorId: string, now: string) {
    if (streamerId === moderatorId)
      throw new ModeratorAccessDeniedError('The owner already has access.');
    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, streamerId))
        .for('update');
      const [account] = await tx
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, moderatorId));
      if (!account)
        throw new ModeratorAccountNotFoundError('Account not found.');
      await tx
        .insert(streamerModerators)
        .values({ streamerId, moderatorId, grantedAt: now })
        .onConflictDoUpdate({
          target: [
            streamerModerators.streamerId,
            streamerModerators.moderatorId,
          ],
          set: { grantedAt: now, revokedAt: null },
        });
    });
  }
  public async revoke(streamerId: string, moderatorId: string, now: string) {
    await this.db.transaction(async (tx) => {
      await tx
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, streamerId))
        .for('update');
      await tx
        .update(streamerModerators)
        .set({ revokedAt: now })
        .where(
          and(
            eq(streamerModerators.streamerId, streamerId),
            eq(streamerModerators.moderatorId, moderatorId),
          ),
        );
    });
  }
  public async channels(moderatorId: string) {
    return this.db
      .select({
        id: streamers.id,
        displayName: streamers.displayName,
        publicSlug: streamers.publicSlug,
      })
      .from(streamerModerators)
      .innerJoin(streamers, eq(streamers.id, streamerModerators.streamerId))
      .where(
        and(
          eq(streamerModerators.moderatorId, moderatorId),
          isNull(streamerModerators.revokedAt),
        ),
      );
  }
  public async messages(streamerId: string, actorId: string) {
    return this.db.transaction(async (tx) => {
      await this.authorize(tx, streamerId, actorId);
      // Purpose-limited projection: no amounts, bank details, fees or private messages.
      const native = await tx
        .select({
          id: paymentTransactions.id,
          displayName: sql<string>`case when ${paymentTransactions.donorIsAnonymous} then 'Anonymous' else ${paymentTransactions.donorDisplayName} end`,
          message: paymentTransactions.donorMessage,
          createdAt: paymentTransactions.createdAt,
          hiddenAt: hiddenDonorMessages.hiddenAt,
        })
        .from(paymentTransactions)
        .leftJoin(
          hiddenDonorMessages,
          eq(hiddenDonorMessages.transactionId, paymentTransactions.id),
        )
        .where(
          and(
            eq(paymentTransactions.streamerId, streamerId),
            eq(paymentTransactions.status, 'succeeded'),
            eq(paymentTransactions.donorShowPublicly, true),
          ),
        )
        .orderBy(desc(paymentTransactions.createdAt))
        .limit(100);
      // Only already-filtered text published by the trusted damage pipeline.
      // Never project the provider inbox/raw audio or payment information.
      const external = await tx
        .select({
          id: outboxEvents.id,
          displayName: sql<
            string | null
          >`${outboxEvents.payload}->'actor'->>'displayName'`,
          message: sql<string | null>`${outboxEvents.payload}->>'donorMessage'`,
          createdAt: outboxEvents.createdAt,
          hiddenAt: sql<
            string | null
          >`(select hidden.created_at::text from outbox_events hidden where hidden.streamer_id = ${outboxEvents.streamerId} and hidden.aggregate_type = 'moderation' and hidden.aggregate_id = ${outboxEvents.id} and hidden.event_type = 'overlay.alert.hidden.v1' limit 1)`,
        })
        .from(outboxEvents)
        .innerJoin(
          hits,
          sql`${outboxEvents.payload}->'hit'->>'id' = ${hits.id}::text`,
        )
        .innerJoin(inboundEvents, eq(hits.inboundEventId, inboundEvents.id))
        .where(
          and(
            eq(outboxEvents.streamerId, streamerId),
            eq(outboxEvents.eventType, 'battle.hit.v1'),
            eq(inboundEvents.streamerId, streamerId),
            eq(inboundEvents.provider, 'donation_alerts'),
            eq(hits.source, 'donation'),
            sql`jsonb_typeof(${outboxEvents.payload}->'donorMessage') = 'string'`,
          ),
        )
        .orderBy(desc(outboxEvents.createdAt))
        .limit(100);
      return [...native, ...external]
        .sort(
          (a, b) =>
            Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
            a.id.localeCompare(b.id),
        )
        .slice(0, 100);
    });
  }
  public async hide(
    streamerId: string,
    actorId: string,
    transactionId: string,
    now: string,
  ) {
    return this.db.transaction(async (tx) => {
      await this.authorize(tx, streamerId, actorId);
      const [payment] = await tx
        .select({ id: paymentTransactions.id })
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.id, transactionId),
            eq(paymentTransactions.streamerId, streamerId),
            eq(paymentTransactions.donorShowPublicly, true),
          ),
        )
        .for('update');
      if (!payment)
        return this.hideExternal(tx, streamerId, transactionId, now);
      const [created] = await tx
        .insert(hiddenDonorMessages)
        .values({ transactionId, streamerId, actorId, hiddenAt: now })
        .onConflictDoNothing()
        .returning();
      if (!created) return;
      const events = await tx
        .select({ id: outboxEvents.id })
        .from(outboxEvents)
        .innerJoin(
          hits,
          sql`${outboxEvents.payload}->'hit'->>'id' = ${hits.id}::text`,
        )
        .where(
          and(
            eq(hits.paymentTransactionId, transactionId),
            eq(outboxEvents.streamerId, streamerId),
            eq(outboxEvents.eventType, 'battle.hit.v1'),
          ),
        );
      await tx.insert(outboxEvents).values({
        id: randomUUID(),
        streamerId,
        aggregateType: 'moderation',
        aggregateId: transactionId,
        aggregateVersion: 1n,
        eventType: 'overlay.alert.hidden.v1',
        schemaVersion: 1,
        payload: { eventIds: events.map((event) => event.id) },
        createdAt: now,
      });
    });
  }
  private async hideExternal(
    tx: Parameters<Parameters<Database['transaction']>[0]>[0],
    streamerId: string,
    eventId: string,
    now: string,
  ) {
    const [event] = await tx
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .innerJoin(
        hits,
        sql`${outboxEvents.payload}->'hit'->>'id' = ${hits.id}::text`,
      )
      .innerJoin(inboundEvents, eq(hits.inboundEventId, inboundEvents.id))
      .where(
        and(
          eq(outboxEvents.id, eventId),
          eq(outboxEvents.streamerId, streamerId),
          eq(outboxEvents.eventType, 'battle.hit.v1'),
          eq(inboundEvents.streamerId, streamerId),
          eq(inboundEvents.provider, 'donation_alerts'),
          eq(hits.source, 'donation'),
          sql`jsonb_typeof(${outboxEvents.payload}->'donorMessage') = 'string'`,
        ),
      );
    if (!event)
      throw new ModeratorAccessDeniedError('Public message not found.');
    // Existing aggregate uniqueness makes repeated hides idempotent. The owner
    // row is locked by authorize(), serializing permission revocation and hides.
    await tx
      .insert(outboxEvents)
      .values({
        id: randomUUID(),
        streamerId,
        aggregateType: 'moderation',
        aggregateId: event.id,
        aggregateVersion: 1n,
        eventType: 'overlay.alert.hidden.v1',
        schemaVersion: 1,
        payload: { eventIds: [event.id] },
        createdAt: now,
      })
      .onConflictDoNothing();
  }
  private async authorize(
    tx: Parameters<Parameters<Database['transaction']>[0]>[0],
    streamerId: string,
    actorId: string,
  ) {
    await tx
      .select({ id: streamers.id })
      .from(streamers)
      .where(eq(streamers.id, streamerId))
      .for('update');
    if (streamerId === actorId) return;
    const [access] = await tx
      .select({ moderatorId: streamerModerators.moderatorId })
      .from(streamerModerators)
      .where(
        and(
          eq(streamerModerators.streamerId, streamerId),
          eq(streamerModerators.moderatorId, actorId),
          isNull(streamerModerators.revokedAt),
        ),
      );
    if (!access)
      throw new ModeratorAccessDeniedError('Moderator access required.');
  }
}
