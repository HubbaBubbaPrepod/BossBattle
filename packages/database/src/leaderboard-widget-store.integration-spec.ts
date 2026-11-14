import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import {
  defaultLeaderboardWidgetDocument,
  LeaderboardWidgetConflictError,
  LeaderboardWidgetStore,
} from './leaderboard-widget-store.js';
import { streamers } from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new LeaderboardWidgetStore(db);

describe('LeaderboardWidgetStore', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table leaderboard_widget_settings, streamers cascade`,
    );
  });

  afterAll(async () => {
    await client.end();
  });

  it('persists variants per streamer and rejects a stale editor version', async () => {
    const streamerId = randomUUID();
    await db.insert(streamers).values({
      id: streamerId,
      displayName: 'Leaderboard Streamer',
      publicSlug: `leaderboard-${streamerId}`,
    });
    const initial = await store.getOrCreate(
      streamerId,
      '2026-10-01T00:00:00.000Z',
    );
    const base = defaultLeaderboardWidgetDocument();
    const document = {
      ...base,
      widgets: [
        ...base.widgets,
        {
          id: 'custom',
          name: 'ТОП БОССА',
          period: 'current-boss' as const,
          limit: 3,
          display: { mode: 'slider' as const, durationSeconds: 2 },
          style: { ...base.widgets[0]!.style, titleColor: '#ff4b32' },
        },
      ],
    };
    const updated = await store.update({
      streamerId,
      expectedVersion: initial.version,
      document,
      updatedAt: '2026-10-01T00:01:00.000Z',
    });
    expect(updated.version).toBe(2n);
    expect(updated.document.widgets[2]).toMatchObject({
      id: 'custom',
      style: { titleColor: '#ff4b32' },
      display: { mode: 'slider', durationSeconds: 2 },
    });
    await expect(
      store.update({
        streamerId,
        expectedVersion: initial.version,
        document,
        updatedAt: '2026-10-01T00:02:00.000Z',
      }),
    ).rejects.toEqual(new LeaderboardWidgetConflictError(2n));
  });
});
