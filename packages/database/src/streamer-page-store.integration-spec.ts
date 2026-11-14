import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { streamers, type StoredStreamerPageDocument } from './schema.js';
import {
  defaultStreamerPageDocument,
  StreamerPageDraftConflictError,
  StreamerPageStore,
} from './streamer-page-store.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new StreamerPageStore(db);

describe('StreamerPageStore', () => {
  beforeEach(async () => {
    await db.execute(sql`
      truncate table
        streamer_page_revisions,
        streamer_page_settings,
        streamers
      cascade
    `);
  });

  afterAll(async () => {
    await client.end();
  });

  it('keeps drafts private and serves only immutable published revisions', async () => {
    const streamer = await seedStreamer('public-raid');
    const created = await store.getOrCreate(
      streamer.id,
      '2026-09-25T00:00:00.000Z',
    );
    expect(created).toMatchObject({
      publicSlug: 'public-raid',
      draftRevision: 1,
      publishedRevision: null,
    });
    expect(await store.getPublishedBySlug('public-raid')).toBeUndefined();

    const firstPublished = await store.publish({
      streamerId: streamer.id,
      publishedAt: '2026-09-25T00:01:00.000Z',
    });
    expect(firstPublished).toMatchObject({ revision: 2, state: 'published' });

    const changed = document('Новый заголовок');
    const draft = await store.updateDraft({
      streamerId: streamer.id,
      expectedDraftRevision: 1,
      document: changed,
      updatedAt: '2026-09-25T00:02:00.000Z',
    });
    expect(draft.revision).toBe(3);
    expect(
      (await store.getPublishedBySlug('PUBLIC-RAID'))?.document.branding.title,
    ).not.toBe('Новый заголовок');

    const secondPublished = await store.publish({
      streamerId: streamer.id,
      publishedAt: '2026-09-25T00:03:00.000Z',
    });
    expect(secondPublished).toMatchObject({ revision: 4, sourceRevision: 3 });
    expect(
      (await store.getPublishedBySlug('public-raid'))?.document.branding.title,
    ).toBe('Новый заголовок');
  });

  it('rejects stale draft writes', async () => {
    const streamer = await seedStreamer('conflict-raid');
    await store.getOrCreate(streamer.id, '2026-09-25T00:00:00.000Z');
    await store.updateDraft({
      streamerId: streamer.id,
      expectedDraftRevision: 1,
      document: document('Первое изменение'),
      updatedAt: '2026-09-25T00:01:00.000Z',
    });
    await expect(
      store.updateDraft({
        streamerId: streamer.id,
        expectedDraftRevision: 1,
        document: document('Устаревшая вкладка'),
        updatedAt: '2026-09-25T00:02:00.000Z',
      }),
    ).rejects.toEqual(expect.any(StreamerPageDraftConflictError));
  });

  it('does not expose a published page after visibility is disabled', async () => {
    const streamer = await seedStreamer('private-raid');
    await store.getOrCreate(streamer.id, '2026-09-25T00:00:00.000Z');
    const privateDocument = {
      ...document('Закрытая страница'),
      visibility: {
        public: false,
        showLeaderboard: true,
        showRecentHits: true,
      },
    } satisfies StoredStreamerPageDocument;
    await store.updateDraft({
      streamerId: streamer.id,
      expectedDraftRevision: 1,
      document: privateDocument,
      updatedAt: '2026-09-25T00:01:00.000Z',
    });
    await store.publish({
      streamerId: streamer.id,
      publishedAt: '2026-09-25T00:02:00.000Z',
    });
    expect(await store.getPublishedBySlug('private-raid')).toBeUndefined();
  });
});

async function seedStreamer(publicSlug: string) {
  const id = randomUUID();
  await db.insert(streamers).values({
    id,
    displayName: 'ZXCHUBBABBUBBA',
    twitchBroadcasterId: `broadcaster-${id}`,
    twitchLogin: publicSlug,
    twitchDisplayName: 'ZXCHUBBABBUBBA',
    publicSlug,
    defaultCurrency: 'RUB',
  });
  return { id };
}

function document(title: string): StoredStreamerPageDocument {
  return {
    ...defaultStreamerPageDocument({
      displayName: 'ZXCHUBBABBUBBA',
      currency: 'RUB',
    }),
    branding: {
      title,
      description: 'Описание страницы',
      theme: 'inferno',
    },
  };
}
