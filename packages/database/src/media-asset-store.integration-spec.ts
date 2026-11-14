import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { MediaAssetStore } from './media-asset-store.js';
import { streamers } from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new MediaAssetStore(db);

describe('MediaAssetStore', () => {
  beforeEach(async () => {
    await db.execute(sql`truncate table media_assets, streamers cascade`);
  });

  afterAll(async () => {
    await client.end();
  });

  it('retains upload ownership and size across accounts', async () => {
    const first = randomUUID();
    const second = randomUUID();
    await db.insert(streamers).values([
      { id: first, publicSlug: `media-${first}` },
      { id: second, publicSlug: `media-${second}` },
    ]);
    const assetId = `${randomUUID()}.png`;
    await store.recordUpload({
      assetId,
      streamerId: first,
      contentType: 'image/png',
      sizeBytes: 12_345,
    });
    expect(await store.listOwned(first)).toMatchObject([
      {
        assetId,
        streamerId: first,
        contentType: 'image/png',
        sizeBytes: '12345',
      },
    ]);
    expect(await store.listOwned(second)).toEqual([]);
  });
});
