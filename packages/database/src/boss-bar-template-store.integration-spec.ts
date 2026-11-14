import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BossBarDraftConflictError,
  BossBarTemplateStore,
} from './boss-bar-template-store.js';
import { BattleStore } from './battle-store.js';
import { BossStore, BossVersionConflictError } from './boss-store.js';
import { createDatabase } from './client.js';
import {
  streamers,
  outboxEvents,
  type StoredBossBarDocument,
} from './schema.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const { client, db } = createDatabase(databaseUrl);
const store = new BossBarTemplateStore(db);
const bosses = new BossStore(db);
const battleStore = new BattleStore(db);

describe('BossBarTemplateStore', () => {
  beforeEach(async () => {
    await db.execute(sql`
      truncate table
        boss_bar_template_revisions,
        boss_bar_templates,
        streamers
      cascade
    `);
  });

  afterAll(async () => {
    await client.end();
  });

  it('keeps drafts private and publishes immutable revisions', async () => {
    const streamerId = await seedStreamer();
    const created = await store.create({
      streamerId,
      name: 'Raid bar',
      document: document('original'),
      createdAt: '2026-09-20T00:00:00.000Z',
    });
    expect(created).toMatchObject({
      draftRevision: 1,
      publishedRevision: null,
    });

    const firstPublished = await store.publish({
      streamerId,
      templateId: created.id,
      publishedAt: '2026-09-20T00:01:00.000Z',
    });
    expect(firstPublished).toMatchObject({ revision: 2, state: 'published' });

    const draft = await store.updateDraft({
      streamerId,
      templateId: created.id,
      expectedDraftRevision: 1,
      document: document('changed'),
      updatedAt: '2026-09-20T00:02:00.000Z',
    });
    expect(draft.revision).toBe(3);

    const beforePublish = await store.get(streamerId, created.id);
    expect(beforePublish?.draft.document.layers[0]).toMatchObject({
      label: 'changed',
    });
    expect(beforePublish?.published?.document.layers[0]).toMatchObject({
      label: 'original',
    });

    const secondPublished = await store.publish({
      streamerId,
      templateId: created.id,
      publishedAt: '2026-09-20T00:03:00.000Z',
    });
    expect(secondPublished).toMatchObject({
      revision: 4,
      sourceRevision: 3,
    });

    const restored = await store.restore({
      streamerId,
      templateId: created.id,
      revision: firstPublished.revision,
      publishedAt: '2026-09-20T00:04:00.000Z',
    });
    expect(restored).toMatchObject({ revision: 5, sourceRevision: 2 });
    expect(restored.document.layers[0]).toMatchObject({ label: 'original' });
  });

  it('rejects a stale autosave revision', async () => {
    const streamerId = await seedStreamer();
    const created = await store.create({
      streamerId,
      name: 'Raid bar',
      document: document('first'),
      createdAt: '2026-09-20T00:00:00.000Z',
    });
    await store.updateDraft({
      streamerId,
      templateId: created.id,
      expectedDraftRevision: 1,
      document: document('second'),
      updatedAt: '2026-09-20T00:01:00.000Z',
    });

    await expect(
      store.updateDraft({
        streamerId,
        templateId: created.id,
        expectedDraftRevision: 1,
        document: document('stale'),
        updatedAt: '2026-09-20T00:02:00.000Z',
      }),
    ).rejects.toEqual(expect.any(BossBarDraftConflictError));
  });

  it('updates published presentation on an active battle without a damage event', async () => {
    const streamerId = await seedStreamer();
    const bar = await store.create({
      streamerId,
      name: 'Frozen bar',
      document: document('battle-start'),
      createdAt: '2026-09-20T00:00:00.000Z',
    });
    await store.publish({
      streamerId,
      templateId: bar.id,
      publishedAt: '2026-09-20T00:01:00.000Z',
    });
    const boss = await bosses.createBoss({
      streamerId,
      name: 'Snapshot boss',
      baseMaximumHp: 100n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 10_000 },
      bossBarTemplateId: bar.id,
      damageProfile: {
        name: 'Snapshot damage',
        defaultCurrency: 'RUB',
        followDamage: 1n,
        donationBands: [],
        channelPointTiers: [],
        subscriptionDamageByTier: tiers(),
        resubscriptionDamageByTier: tiers(),
        giftSubscriptionDamageByTier: tiers(),
      },
    });
    const battle = await battleStore.startBattle({
      streamerId,
      bossTemplateId: boss.id,
      startedAt: '2026-09-20T00:02:00.000Z',
    });

    await store.updateDraft({
      streamerId,
      templateId: bar.id,
      expectedDraftRevision: 1,
      document: document('published-later'),
      updatedAt: '2026-09-20T00:03:00.000Z',
    });
    await store.publish({
      streamerId,
      templateId: bar.id,
      publishedAt: '2026-09-20T00:04:00.000Z',
    });

    const view = await battleStore.getActiveBattleView(streamerId);
    expect(view?.id).toBe(battle.id);
    expect(view?.boss?.bossBar).toMatchObject({
      templateId: bar.id,
      revision: 4,
    });
    expect(view?.boss?.bossBar?.document.layers[0]).toMatchObject({
      label: 'published-later',
    });
    expect(view).toMatchObject({
      currentHp: 100n,
      maximumHp: 100n,
      version: battle.version,
      sequence: battle.sequence,
    });
    expect(
      (await db.select().from(outboxEvents)).filter(
        (event) => event.eventType === 'overlay.settings.updated.v1',
      ),
    ).toHaveLength(1);
  });

  it('changes the active bar assignment immediately without resetting combat', async () => {
    const streamerId = await seedStreamer();
    const firstBar = await createPublishedBar(streamerId, 'first');
    const secondBar = await createPublishedBar(streamerId, 'second');
    const boss = await bosses.createBoss({
      streamerId,
      name: 'Switchable boss',
      baseMaximumHp: 100n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 10_000 },
      damageProfile: {
        name: 'Switchable damage',
        defaultCurrency: 'RUB',
        followDamage: 1n,
        donationBands: [],
        channelPointTiers: [],
        subscriptionDamageByTier: tiers(),
        resubscriptionDamageByTier: tiers(),
        giftSubscriptionDamageByTier: tiers(),
      },
    });
    const assignedFirst = await bosses.assignBossBarTemplate({
      streamerId,
      bossTemplateId: boss.id,
      bossBarTemplateId: firstBar.id,
      expectedVersion: boss.version,
      updatedAt: '2026-09-20T01:00:00.000Z',
    });
    await expect(
      bosses.assignBossBarTemplate({
        streamerId,
        bossTemplateId: boss.id,
        bossBarTemplateId: secondBar.id,
        expectedVersion: boss.version,
        updatedAt: '2026-09-20T01:00:30.000Z',
      }),
    ).rejects.toEqual(expect.any(BossVersionConflictError));
    const firstBattle = await battleStore.startBattle({
      streamerId,
      bossTemplateId: boss.id,
      startedAt: '2026-09-20T01:01:00.000Z',
    });

    const assignedSecond = await bosses.assignBossBarTemplate({
      streamerId,
      bossTemplateId: boss.id,
      bossBarTemplateId: secondBar.id,
      expectedVersion: assignedFirst.version,
      updatedAt: '2026-09-20T01:02:00.000Z',
    });
    expect(
      (await battleStore.getActiveBattleView(streamerId))?.boss?.bossBar
        ?.templateId,
    ).toBe(secondBar.id);

    const edited = await bosses.updateBoss({
      streamerId,
      bossTemplateId: boss.id,
      expectedVersion: assignedSecond.version,
      name: 'Updated live',
      description: '',
      baseMaximumHp: 999n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 5000 },
      appearance: {
        accentColor: '#00ff00',
        images: {},
        sounds: {},
        presentation: {
          visible: false,
          placement: 'below',
          eventOnly: true,
          eventDurationMs: 2500,
        },
      },
      updatedAt: '2026-09-20T01:02:10.000Z',
    });
    expect(
      await battleStore.getPublicActiveBattleView(streamerId),
    ).toMatchObject({
      id: firstBattle.id,
      currentHp: 100n,
      maximumHp: 100n,
      version: firstBattle.version,
      boss: {
        name: 'Updated live',
        appearance: {
          accentColor: '#00ff00',
          presentation: {
            visible: false,
            placement: 'below',
            eventOnly: true,
            eventDurationMs: 2500,
          },
        },
      },
    });
    const removed = await bosses.assignBossBarTemplate({
      streamerId,
      bossTemplateId: boss.id,
      bossBarTemplateId: null,
      expectedVersion: edited.version,
      updatedAt: '2026-09-20T01:02:20.000Z',
    });
    expect(
      (await battleStore.getActiveBattleView(streamerId))?.boss,
    ).not.toHaveProperty('bossBar');
    await bosses.assignBossBarTemplate({
      streamerId,
      bossTemplateId: boss.id,
      bossBarTemplateId: secondBar.id,
      expectedVersion: removed.version,
      updatedAt: '2026-09-20T01:02:30.000Z',
    });

    await battleStore.stopBattle({
      streamerId,
      battleId: firstBattle.id,
      stoppedAt: '2026-09-20T01:03:00.000Z',
    });
    await battleStore.startBattle({
      streamerId,
      bossTemplateId: boss.id,
      startedAt: '2026-09-20T01:04:00.000Z',
    });
    expect(
      (await battleStore.getActiveBattleView(streamerId))?.boss?.bossBar
        ?.templateId,
    ).toBe(secondBar.id);
  });
});

async function seedStreamer(): Promise<string> {
  const id = randomUUID();
  await db.insert(streamers).values({
    id,
    twitchBroadcasterId: `broadcaster-${id}`,
    twitchLogin: `streamer-${id}`,
    twitchDisplayName: 'Template Streamer',
    publicSlug: `template-${id}`,
  });
  return id;
}

function document(label: string): StoredBossBarDocument {
  return {
    mode: 'simple',
    canvas: { aspectRatio: '16:9', safeArea: 0.05 },
    layers: [{ id: 'fill', type: 'fill', label }],
    animations: { hit: {}, criticalHit: {}, heal: {}, death: {} },
    accessibility: {
      highContrast: false,
      reducedMotionFallback: true,
    },
  };
}

function tiers() {
  return { tier1: 1n, tier2: 1n, tier3: 1n };
}

async function createPublishedBar(streamerId: string, label: string) {
  const bar = await store.create({
    streamerId,
    name: `${label} bar`,
    document: document(label),
    createdAt: '2026-09-20T00:00:00.000Z',
  });
  await store.publish({
    streamerId,
    templateId: bar.id,
    publishedAt: '2026-09-20T00:01:00.000Z',
  });
  return bar;
}
