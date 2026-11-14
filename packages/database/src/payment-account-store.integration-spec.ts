import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { PaymentAccountStore } from './payment-account-store.js';
import { streamers } from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new PaymentAccountStore(db);

describe('PaymentAccountStore', () => {
  beforeEach(async () => {
    await db.execute(sql`truncate table payment_accounts, streamers cascade`);
  });

  afterAll(async () => {
    await client.end();
  });

  it('upserts provider capability state and advances its version', async () => {
    const streamerId = await seedStreamer();
    const common = {
      streamerId,
      provider: 'test_split',
      providerAccountId: 'provider-account-1',
      country: 'ru',
      settlementCurrency: 'rub',
      supportedCurrencies: ['rub', 'RUB'],
      capabilitySnapshot: { source: 'provider_api' },
    } as const;

    const created = await store.upsertProviderState({
      ...common,
      status: 'provider_review',
      chargesEnabled: false,
      payoutsEnabled: false,
      platformFeesEnabled: false,
      updatedAt: '2026-09-21T05:00:00.000Z',
    });
    const enabled = await store.upsertProviderState({
      ...common,
      status: 'payouts_enabled',
      chargesEnabled: true,
      payoutsEnabled: true,
      platformFeesEnabled: true,
      updatedAt: '2026-09-21T05:10:00.000Z',
    });

    expect(enabled.id).toBe(created.id);
    expect(enabled).toMatchObject({
      country: 'RU',
      settlementCurrency: 'RUB',
      supportedCurrencies: ['RUB'],
      status: 'payouts_enabled',
      version: 2n,
      updatedAt: '2026-09-21T05:10:00.000Z',
    });
    await expect(store.listForStreamer(streamerId)).resolves.toEqual([enabled]);
  });
});

async function seedStreamer(): Promise<string> {
  const streamerId = randomUUID();
  await db.insert(streamers).values({
    id: streamerId,
    twitchBroadcasterId: `twitch-${streamerId}`,
    twitchLogin: 'streamer',
    twitchDisplayName: 'Streamer',
    publicSlug: 'streamer',
  });
  return streamerId;
}
