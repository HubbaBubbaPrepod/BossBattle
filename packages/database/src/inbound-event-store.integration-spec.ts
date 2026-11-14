import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { InboundEventStore } from './inbound-event-store.js';
import { inboundEvents, streamers } from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new InboundEventStore(db);

describe('InboundEventStore', () => {
  beforeEach(async () => {
    await db.execute(sql`truncate table inbound_events, streamers cascade`);
  });

  afterAll(async () => {
    await client.end();
  });

  it('resolves the broadcaster and deduplicates Twitch message IDs', async () => {
    const streamerId = randomUUID();
    await db.insert(streamers).values({
      id: streamerId,
      twitchBroadcasterId: 'broadcaster-1',
      twitchLogin: 'eventsub-streamer',
      twitchDisplayName: 'EventSub Streamer',
      publicSlug: `eventsub-${streamerId}`,
    });
    await expect(store.resolveStreamerId('broadcaster-1')).resolves.toBe(
      streamerId,
    );

    const input = {
      provider: 'twitch_eventsub',
      providerEventId: 'message-1',
      providerEventType: 'channel.follow',
      streamerId,
      occurredAt: '2026-09-20T00:00:00.000Z',
      receivedAt: '2026-09-20T00:00:01.000Z',
      rawPayload: { event: { user_id: 'viewer-1' } },
    };
    await expect(store.receive(input)).resolves.toMatchObject({
      inserted: true,
    });
    await expect(store.receive(input)).resolves.toEqual({ inserted: false });

    const rows = await db
      .select()
      .from(inboundEvents)
      .where(eq(inboundEvents.providerEventId, 'message-1'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      streamerId,
      processingStatus: 'pending',
    });
  });

  it('leases only events that are attached to a streamer', async () => {
    const receivedAt = '2026-09-20T00:00:01.000Z';
    await store.receive({
      provider: 'twitch_eventsub',
      providerEventId: 'unmatched-message',
      providerEventType: 'channel.follow',
      receivedAt,
      rawPayload: { event: { broadcaster_user_id: 'unknown' } },
    });

    await expect(
      store.claimBatch({
        workerId: 'worker-a',
        now: '2099-01-01T00:00:00.000Z',
        staleBefore: '2098-01-01T00:00:00.000Z',
        limit: 10,
      }),
    ).resolves.toEqual([]);

    const [stored] = await db.select().from(inboundEvents);
    expect(stored).toMatchObject({
      providerEventId: 'unmatched-message',
      lockedAt: null,
      lockedBy: null,
      attemptCount: 0,
    });
  });
});
