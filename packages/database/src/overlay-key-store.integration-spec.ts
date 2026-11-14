import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { OverlayKeyStore } from './overlay-key-store.js';
import { streamers } from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new OverlayKeyStore(db);

describe('OverlayKeyStore', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table overlay_access_keys, streamers cascade`,
    );
  });

  afterAll(async () => {
    await client.end();
  });

  it('rotates and revokes an alerts overlay key without exposing the token', async () => {
    const streamerId = randomUUID();
    await db.insert(streamers).values({
      id: streamerId,
      twitchBroadcasterId: `twitch-${streamerId}`,
      twitchLogin: 'alert-streamer',
      twitchDisplayName: 'Alert Streamer',
      publicSlug: 'alert-streamer',
    });

    await store.rotate({
      streamerId,
      kind: 'alerts',
      token: 'first-alert-token',
      now: '2026-09-25T06:00:00.000Z',
    });
    await expect(
      store.resolve({
        token: 'first-alert-token',
        kind: 'alerts',
        now: '2026-09-25T06:01:00.000Z',
      }),
    ).resolves.toMatchObject({
      streamerId,
      kind: 'alerts',
      publicSlug: 'alert-streamer',
    });

    await store.rotate({
      streamerId,
      kind: 'alerts',
      token: 'second-alert-token',
      now: '2026-09-25T06:02:00.000Z',
    });
    await expect(
      store.resolve({
        token: 'first-alert-token',
        kind: 'alerts',
        now: '2026-09-25T06:03:00.000Z',
      }),
    ).resolves.toBeUndefined();
    await expect(
      store.resolve({
        token: 'second-alert-token',
        kind: 'alerts',
        now: '2026-09-25T06:03:00.000Z',
      }),
    ).resolves.toBeDefined();

    await expect(
      store.revoke({
        streamerId,
        kind: 'alerts',
        now: '2026-09-25T06:04:00.000Z',
      }),
    ).resolves.toBe(true);
    await expect(
      store.resolve({
        token: 'second-alert-token',
        kind: 'alerts',
        now: '2026-09-25T06:05:00.000Z',
      }),
    ).resolves.toBeUndefined();
  });
});
