import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AlertWidgetConflictError,
  AlertWidgetStore,
  defaultAlertWidgetDocument,
} from './alert-widget-store.js';
import { createDatabase } from './client.js';
import { streamers } from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new AlertWidgetStore(db);

describe('AlertWidgetStore', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table alert_widget_settings, streamers cascade`,
    );
  });

  afterAll(async () => {
    await client.end();
  });

  it('persists a document and rejects a stale editor version', async () => {
    const streamerId = randomUUID();
    await db.insert(streamers).values({
      id: streamerId,
      displayName: 'Alert Streamer',
      publicSlug: `alert-${streamerId}`,
    });

    const initial = await store.getOrCreate(
      streamerId,
      '2026-09-28T00:00:00.000Z',
    );
    expect(initial.version).toBe(1n);

    const document = {
      ...defaultAlertWidgetDocument(),
      card: {
        ...defaultAlertWidgetDocument().card,
        backgroundColor: '#12001f',
      },
      variants: {
        ...defaultAlertWidgetDocument().variants,
        donation: {
          ...defaultAlertWidgetDocument().variants.donation,
          message: 'CUSTOM DONATION',
        },
      },
    };
    const updated = await store.update({
      streamerId,
      expectedVersion: initial.version,
      document,
      updatedAt: '2026-09-28T00:01:00.000Z',
    });

    expect(updated.version).toBe(2n);
    await expect(
      store.getOrCreate(streamerId, '2026-09-28T00:02:00.000Z'),
    ).resolves.toMatchObject({
      version: 2n,
      document: {
        card: { backgroundColor: '#12001f' },
        variants: { donation: { message: 'CUSTOM DONATION' } },
      },
    });
    await expect(
      store.update({
        streamerId,
        expectedVersion: initial.version,
        document,
        updatedAt: '2026-09-28T00:03:00.000Z',
      }),
    ).rejects.toEqual(new AlertWidgetConflictError(2n));
  });

  it('persists groups with independently configured image layouts', async () => {
    const streamerId = randomUUID();
    await db.insert(streamers).values({
      id: streamerId,
      displayName: 'Grouped Alerts',
      publicSlug: `alerts-${streamerId}`,
    });
    const initial = await store.getOrCreate(
      streamerId,
      '2026-09-28T00:00:00.000Z',
    );
    const base = defaultAlertWidgetDocument();
    const document = {
      ...base,
      groups: [
        {
          id: 'main',
          name: 'Group 1',
          variations: [
            {
              id: 'donation-default',
              name: 'Default',
              source: 'donation' as const,
              enabled: true,
              minimumAmount: 0,
              document: {
                ...base,
                card: { ...base.card, layout: 'image-top' as const },
              },
            },
            {
              id: 'donation-large',
              name: 'Large donation',
              source: 'donation' as const,
              enabled: true,
              minimumAmount: 100,
              document: {
                ...base,
                card: { ...base.card, layout: 'image-background' as const },
              },
            },
          ],
        },
      ],
    };
    const saved = await store.update({
      streamerId,
      expectedVersion: initial.version,
      document,
      updatedAt: '2026-09-28T00:01:00.000Z',
    });
    expect(
      saved.document.groups?.[0]?.variations.map(
        (variation) => variation.document.card.layout,
      ),
    ).toEqual(['image-top', 'image-background']);
  });
});
