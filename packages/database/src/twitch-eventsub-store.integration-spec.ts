import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import {
  streamers,
  twitchConnections,
  twitchEventSubSubscriptions,
} from './schema.js';
import { TwitchEventSubStore } from './twitch-eventsub-store.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new TwitchEventSubStore(db);

describe('TwitchEventSubStore', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table twitch_eventsub_subscriptions, twitch_connections, streamers cascade`,
    );
  });

  afterAll(async () => {
    await client.end();
  });

  it('materializes desired subscriptions and exposes connected broadcasters', async () => {
    const streamerId = await seedConnection();
    await expect(store.listConnections()).resolves.toEqual([
      {
        streamerId,
        broadcasterId: 'broadcaster-eventsub',
        grantedScopes: ['channel:read:subscriptions'],
      },
    ]);

    await store.syncDesired({
      streamerId,
      now: '2026-09-20T02:00:00.000Z',
      subscriptions: [follow(), subscribe()],
    });
    const stored = await db
      .select()
      .from(twitchEventSubSubscriptions)
      .orderBy(asc(twitchEventSubSubscriptions.subscriptionType));
    expect(stored).toHaveLength(2);
    expect(
      stored.every((item) => item.desired && item.status === 'pending'),
    ).toBe(true);

    await store.syncDesired({
      streamerId,
      now: '2026-09-20T02:01:00.000Z',
      subscriptions: [follow()],
    });
    const [obsolete] = await db
      .select()
      .from(twitchEventSubSubscriptions)
      .where(
        eq(twitchEventSubSubscriptions.subscriptionType, 'channel.subscribe'),
      );
    expect(obsolete).toMatchObject({ desired: false, status: 'pending' });
  });

  it('leases work once and accepts authenticated webhook status updates', async () => {
    const streamerId = await seedConnection();
    await store.syncDesired({
      streamerId,
      now: '2026-09-20T02:00:00.000Z',
      subscriptions: [follow()],
    });
    const claimInput = {
      now: '2026-09-20T02:00:01.000Z',
      staleBefore: '2026-09-20T01:59:00.000Z',
      limit: 10,
    };
    const [first, second] = await Promise.all([
      store.claimBatch({ ...claimInput, workerId: 'worker-a' }),
      store.claimBatch({ ...claimInput, workerId: 'worker-b' }),
    ]);
    expect(first.length + second.length).toBe(1);
    const workerId = first.length === 1 ? 'worker-a' : 'worker-b';
    const claimed = (first[0] ?? second[0])!;

    await expect(
      store.complete({
        id: claimed.id,
        workerId,
        status: 'verification_pending',
        twitchSubscriptionId: 'remote-follow',
        remoteStatus: 'webhook_callback_verification_pending',
        now: '2026-09-20T02:00:02.000Z',
        nextCheckAt: '2026-09-20T02:05:00.000Z',
      }),
    ).resolves.toBe(true);
    await expect(
      store.recordWebhookStatus({
        streamerId,
        ...follow(),
        twitchSubscriptionId: 'remote-follow',
        remoteStatus: 'enabled',
        status: 'enabled',
        now: '2026-09-20T02:00:03.000Z',
      }),
    ).resolves.toBe(true);

    const [stored] = await db.select().from(twitchEventSubSubscriptions);
    expect(stored).toMatchObject({
      twitchSubscriptionId: 'remote-follow',
      status: 'enabled',
      remoteStatus: 'enabled',
      lockedAt: null,
      lockedBy: null,
    });
  });
});

async function seedConnection(): Promise<string> {
  const streamerId = randomUUID();
  await db.insert(streamers).values({
    id: streamerId,
    twitchBroadcasterId: 'broadcaster-eventsub',
    twitchLogin: 'eventsub_streamer',
    twitchDisplayName: 'EventSub Streamer',
    publicSlug: `eventsub-${streamerId}`,
  });
  await db.insert(twitchConnections).values({
    streamerId,
    accessTokenEncrypted: 'encrypted-access',
    refreshTokenEncrypted: 'encrypted-refresh',
    scopes: ['channel:read:subscriptions'],
    accessTokenExpiresAt: '2026-09-20T04:00:00.000Z',
  });
  return streamerId;
}

function follow() {
  return {
    type: 'channel.follow',
    version: '2',
    condition: {
      broadcaster_user_id: 'broadcaster-eventsub',
      moderator_user_id: 'broadcaster-eventsub',
    },
  } as const;
}

function subscribe() {
  return {
    type: 'channel.subscribe',
    version: '1',
    condition: { broadcaster_user_id: 'broadcaster-eventsub' },
  } as const;
}
