import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ChannelDamageProfileStore,
  ChannelDamageProfileVersionConflictError,
  type ChannelDamageProfileInput,
} from './channel-damage-profile-store.js';
import { createDatabase } from './client.js';
import { BossStore } from './boss-store.js';
import { BattleStore } from './battle-store.js';
import { streamers } from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new ChannelDamageProfileStore(db);

describe('ChannelDamageProfileStore', () => {
  it('preserves independent currency amounts and updates active donation rules without resetting HP', async () => {
    const streamerId = await seedStreamer();
    const initial = await store.save({
      streamerId,
      profile: profile(),
      expectedVersion: null,
      now: '2026-10-02T00:00:00.000Z',
    });
    const boss = await new BossStore(db).createBoss({
      streamerId,
      name: 'Currency boss',
      baseMaximumHp: 100n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 10000 },
      damageProfileId: initial.id,
    });
    const battleStore = new BattleStore(db);
    const battle = await battleStore.startBattle({
      streamerId,
      bossTemplateId: boss.id,
      startedAt: '2026-10-02T00:01:00.000Z',
    });
    const saved = await store.save({
      streamerId,
      expectedVersion: initial.version,
      now: '2026-10-02T00:02:00.000Z',
      profile: {
        ...profile(),
        donationBands: [
          { currency: 'RUB', minimumAmountMinor: 10000n, damage: 500n },
          { currency: 'USD', minimumAmountMinor: 200n, damage: 600n },
          { currency: 'EUR', minimumAmountMinor: 150n, damage: 450n },
        ],
      },
    });
    expect(saved.donationBands).toHaveLength(3);
    const active = await battleStore.getPublicActiveBattleView(streamerId);
    expect(active).toMatchObject({
      id: battle.id,
      currentHp: 100n,
      maximumHp: 100n,
      version: battle.version,
    });
    expect(active?.damageRules.donationBands).toEqual(
      expect.arrayContaining([
        { currency: 'RUB', minimumAmountMinor: '10000', damage: '500' },
        { currency: 'USD', minimumAmountMinor: '200', damage: '600' },
        { currency: 'EUR', minimumAmountMinor: '150', damage: '450' },
      ]),
    );
    expect(active?.damageRules.channelPointRewards).toHaveLength(1);
  });
  beforeEach(async () => {
    await db.execute(sql`truncate table damage_profiles, streamers cascade`);
  });

  afterAll(async () => {
    await client.end();
  });

  it('creates one channel profile and restores every rule type', async () => {
    const streamerId = await seedStreamer();
    const created = await store.save({
      streamerId,
      profile: profile(),
      expectedVersion: null,
      now: '2026-09-24T10:00:00.000Z',
    });

    expect(created).toMatchObject({
      streamerId,
      name: 'Основной урон',
      defaultCurrency: 'RUB',
      followDamage: 50n,
      version: 1n,
      donationBands: [
        {
          currency: 'RUB',
          minimumAmountMinor: 10_000n,
          damage: 500n,
        },
      ],
      channelPointTiers: [
        { cost: 500n, damage: 100n, managedTitle: 'Ударить босса' },
      ],
      subscriptionDamageByTier: {
        tier1: 100n,
        tier2: 250n,
        tier3: 500n,
      },
    });
    await expect(store.get(streamerId)).resolves.toEqual(created);
  });

  it('replaces channel rules atomically and rejects a stale version', async () => {
    const streamerId = await seedStreamer();
    const created = await store.save({
      streamerId,
      profile: profile(),
      expectedVersion: null,
      now: '2026-09-24T10:00:00.000Z',
    });
    const updated = await store.save({
      streamerId,
      profile: {
        ...profile(),
        followDamage: 75n,
        donationBands: [],
        channelPointTiers: [
          { cost: 1_000n, damage: 350n, managedTitle: 'Сильный удар' },
        ],
      },
      expectedVersion: created.version,
      now: '2026-09-24T10:01:00.000Z',
    });

    expect(updated).toMatchObject({
      id: created.id,
      version: 2n,
      followDamage: 75n,
      donationBands: [],
      channelPointTiers: [
        { cost: 1_000n, damage: 350n, managedTitle: 'Сильный удар' },
      ],
    });
    await expect(
      store.save({
        streamerId,
        profile: profile(),
        expectedVersion: created.version,
        now: '2026-09-24T10:02:00.000Z',
      }),
    ).rejects.toEqual(expect.any(ChannelDamageProfileVersionConflictError));
  });
});

async function seedStreamer(): Promise<string> {
  const id = randomUUID();
  await db.insert(streamers).values({
    id,
    displayName: 'Damage Tester',
    publicSlug: `damage-${id}`,
  });
  return id;
}

function profile(): ChannelDamageProfileInput {
  const tiers = { tier1: 100n, tier2: 250n, tier3: 500n } as const;
  return {
    name: 'Основной урон',
    defaultCurrency: 'rub',
    followDamage: 50n,
    donationBands: [
      {
        currency: 'rub',
        minimumAmountMinor: 10_000n,
        damage: 500n,
      },
    ],
    channelPointTiers: [
      { cost: 500n, damage: 100n, managedTitle: 'Ударить босса' },
    ],
    subscriptionDamageByTier: tiers,
    resubscriptionDamageByTier: tiers,
    giftSubscriptionDamageByTier: tiers,
  };
}
