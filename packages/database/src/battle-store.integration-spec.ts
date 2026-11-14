import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { BattleStore } from './battle-store.js';
import {
  BattleTransitionPendingError,
  BattleVersionConflictError,
} from './battle-store.js';
import { BossStore, BossVersionConflictError } from './boss-store.js';
import { BossBarTemplateStore } from './boss-bar-template-store.js';
import { AuthStore } from './auth-store.js';
import { AccountAccessStore } from './account-access-store.js';
import { OutboxStore } from './outbox-store.js';
import { OverlayKeyStore } from './overlay-key-store.js';
import { InboundEventStore } from './inbound-event-store.js';
import {
  ModeratorAccessStore,
  ModeratorAccessDeniedError,
} from './moderator-access-store.js';
import { createDatabase } from './client.js';
import {
  battleParticipants,
  battles,
  bossLevelAdvancements,
  bossProgress,
  bossTemplates,
  channelPointDamageRules,
  damageProfiles,
  donationDamageBands,
  hits,
  inboundEvents,
  managedChannelPointRewards,
  outboxEvents,
  overlayAccessKeys,
  streamers,
  subscriptionDamageRules,
  twitchConnections,
  viewerBossCandidates,
} from './schema.js';
import { storeProgressionPolicy } from './serialization.js';
import {
  ModerationStore,
  BossContentBlockedError,
} from './moderation-store.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';

if (
  !new URL(databaseUrl).pathname.endsWith('_test') ||
  databaseUrl === process.env.DATABASE_URL
)
  throw new Error(
    'BattleStore integration tests require a separate test database.',
  );

const { client, db } = createDatabase(databaseUrl);
const store = new BattleStore(db);
const bosses = new BossStore(db);
const auth = new AuthStore(db);
const accountAccess = new AccountAccessStore(db);
const outbox = new OutboxStore(db);
const overlayKeys = new OverlayKeyStore(db);
const inbox = new InboundEventStore(db);

describe('BattleStore', () => {
  it.each([
    {
      message: 'Hello fuck https://example.com secret',
      expected: 'Hello *** *** ***',
    },
    { message: 'Hello blocked', expected: undefined },
  ])(
    'applies an external DA donation once with filtered text ($message) and no payment records',
    async ({ message, expected }) => {
      const fixture = await seedBoss();
      const moderation = new ModerationStore(db);
      const settings = await moderation.getOrCreate(
        fixture.streamerId,
        '2026-10-03T00:00:00.000Z',
      );
      await moderation.update({
        streamerId: fixture.streamerId,
        version: settings.version,
        now: '2026-10-03T00:00:00.000Z',
        document: {
          schemaVersion: 1,
          profanityEnabled: true,
          removeLinks: true,
          replacementWords: ['secret'],
          blockedWords: ['blocked'],
        },
      });
      await db
        .update(bossTemplates)
        .set({ baseMaximumHp: 1000n })
        .where(eq(bossTemplates.id, fixture.bossTemplateId));
      const battle = await store.startBattle({
        ...fixture,
        startedAt: '2026-10-03T00:00:00.000Z',
      });
      const input = {
        provider: 'donation_alerts',
        providerEventId: '3:30530030',
        providerEventType: 'donation.received.v1',
        streamerId: fixture.streamerId,
        receivedAt: '2026-10-03T00:00:01.000Z',
        rawPayload: {
          accountId: '3',
          donation: {
            id: 30530030,
            name: 'donation',
            amount: 500,
            currency: 'RUB',
          },
        },
      };
      expect(await inbox.receive(input)).toMatchObject({ inserted: true });
      expect(
        await inbox.receive({
          ...input,
          rawPayload: { ...input.rawPayload, reason: 'create' },
        }),
      ).toEqual({ inserted: false });
      const [event] = await inbox.claimBatch({
        workerId: 'da-test',
        now: '2099-10-03T00:00:02.000Z',
        staleBefore: '2026-10-03T00:00:00.000Z',
        limit: 10,
      });
      expect(event).toBeDefined();
      const command = {
        ...input,
        battleId: battle.id,
        twitchUserId: 'donation-alerts:3:30530030',
        displayName: 'Ivan',
        externalDonorMessage: message,
        occurredAt: input.receivedAt,
        appliedAt: '2026-10-03T00:00:02.000Z',
        calculation: 'rules' as const,
        ruleInput: {
          source: 'donation' as const,
          amountMinor: 50000n,
          currency: 'RUB',
        },
        persistedEvent: { id: event!.id, workerId: 'da-test' },
      };
      expect(await store.applyDamage(command)).toMatchObject({
        kind: 'applied',
        effectiveDamage: 100n,
      });
      expect(await store.applyDamage(command)).toEqual({ kind: 'duplicate' });
      expect(await store.getBattle(battle.id)).toMatchObject({
        currentHp: 900n,
      });
      const hitEvents = await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.eventType, 'battle.hit.v1'));
      expect(hitEvents).toHaveLength(1);
      expect(hitEvents[0]!.payload).toMatchObject({
        hit: { amountMinor: '50000', currency: 'RUB' },
      });
      if (expected === undefined)
        expect(hitEvents[0]!.payload).not.toHaveProperty('donorMessage');
      else
        expect(hitEvents[0]!.payload).toMatchObject({ donorMessage: expected });
      const payments = await db.execute(
        sql`select count(*)::int as count from payment_transactions where streamer_id = ${fixture.streamerId}`,
      );
      expect(payments[0]!.count).toBe(0);
      const access = new ModeratorAccessStore(db);
      const delegate = randomUUID(),
        stranger = randomUUID();
      await db.insert(streamers).values([
        { id: delegate, publicSlug: `da-mod-${delegate}` },
        { id: stranger, publicSlug: `da-stranger-${stranger}` },
      ]);
      await access.grant(
        fixture.streamerId,
        delegate,
        '2026-10-03T00:00:03.000Z',
      );
      await expect(
        access.messages(fixture.streamerId, stranger),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
      const messages = await access.messages(fixture.streamerId, delegate);
      if (expected === undefined) {
        expect(messages).toHaveLength(0);
        await expect(
          access.hide(
            fixture.streamerId,
            delegate,
            hitEvents[0]!.id,
            '2026-10-03T00:00:04.000Z',
          ),
        ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
      } else {
        expect(messages).toHaveLength(1);
        expect(messages[0]).toMatchObject({
          id: hitEvents[0]!.id,
          displayName: 'Ivan',
          message: expected,
          hiddenAt: null,
        });
        expect(Object.keys(messages[0]!).sort()).toEqual(
          ['id', 'displayName', 'message', 'createdAt', 'hiddenAt'].sort(),
        );
        await expect(
          access.hide(
            stranger,
            stranger,
            hitEvents[0]!.id,
            '2026-10-03T00:00:04.000Z',
          ),
        ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
        await Promise.all([
          access.hide(
            fixture.streamerId,
            delegate,
            hitEvents[0]!.id,
            '2026-10-03T00:00:04.000Z',
          ),
          access.hide(
            fixture.streamerId,
            fixture.streamerId,
            hitEvents[0]!.id,
            '2026-10-03T00:00:04.000Z',
          ),
        ]);
        const hidden = await db
          .select()
          .from(outboxEvents)
          .where(eq(outboxEvents.eventType, 'overlay.alert.hidden.v1'));
        expect(hidden).toHaveLength(1);
        expect(hidden[0]!.payload).toEqual({ eventIds: [hitEvents[0]!.id] });
        expect(
          (await access.messages(fixture.streamerId, delegate))[0]!.hiddenAt,
        ).toBeTruthy();
        expect(await store.getBattle(battle.id)).toMatchObject({
          currentHp: 900n,
        });
      }
      await access.revoke(
        fixture.streamerId,
        delegate,
        '2026-10-03T00:00:05.000Z',
      );
      await expect(
        access.messages(fixture.streamerId, delegate),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
      await expect(
        access.hide(
          fixture.streamerId,
          delegate,
          hitEvents[0]!.id,
          '2026-10-03T00:00:06.000Z',
        ),
      ).rejects.toBeInstanceOf(ModeratorAccessDeniedError);
    },
  );

  beforeEach(async () => {
    await db.execute(sql`
      truncate table
        overlay_access_keys,
        dashboard_sessions,
        twitch_connections,
        oauth_states,
        outbox_events,
        hits,
        battle_participants,
        viewer_boss_candidates,
        inbound_events,
        managed_channel_point_rewards,
        boss_level_advancements,
        battles,
        boss_progress,
        boss_templates,
        channel_point_damage_rules,
        donation_damage_bands,
        damage_profiles,
        streamers
      cascade
    `);
  });

  afterAll(async () => {
    await client.end();
  });

  it('pages the complete applied-damage history without repeating hits', async () => {
    const fixture = await seedBoss();
    const otherStreamerId = randomUUID();
    await db.insert(streamers).values({
      id: otherStreamerId,
      twitchBroadcasterId: `broadcaster-${otherStreamerId}`,
      twitchLogin: `streamer-${otherStreamerId}`,
      twitchDisplayName: 'Other streamer',
      publicSlug: `streamer-${otherStreamerId}`,
    });
    const battle = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T13:00:00.000Z',
    });
    for (let index = 0; index < 3; index += 1) {
      await store.applyDamage({
        battleId: battle.id,
        provider: 'development_simulator',
        providerEventId: `history-hit-${index}`,
        providerEventType: 'development.damage.simulated',
        rawPayload: { test: true },
        twitchUserId: 'history-viewer',
        displayName: 'History Viewer',
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: 10n,
        occurredAt: `2026-09-19T13:0${index + 1}:00.000Z`,
        appliedAt: `2026-09-19T13:0${index + 1}:00.100Z`,
      });
    }

    const first = await store.listRecentDamageEvents(fixture.streamerId, 2);
    const second = await store.listRecentDamageEvents(
      fixture.streamerId,
      2,
      first[1]!.id,
    );
    expect(
      first.map((item) => new Date(item.occurredAt).toISOString()),
    ).toEqual(['2026-09-19T13:03:00.000Z', '2026-09-19T13:02:00.000Z']);
    expect(
      second.map((item) => new Date(item.occurredAt).toISOString()),
    ).toEqual(['2026-09-19T13:01:00.000Z']);
    expect(await store.listRecentDamageEvents(otherStreamerId, 2)).toEqual([]);
    expect(
      await store.listRecentDamageEvents(otherStreamerId, 2, first[1]!.id),
    ).toEqual([]);
  });

  it('persists eligible viewer-boss candidates and selects only one for the streamer', async () => {
    const fixture = await seedBoss();
    await db
      .update(streamers)
      .set({ twitchBroadcasterId: '999', viewerBossEnabled: true })
      .where(eq(streamers.id, fixture.streamerId));
    const battle = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: new Date().toISOString(),
    });
    const actors = [
      { id: 'payment:private', damage: 10n },
      { id: '999', damage: 10n },
      { id: '111', damage: 20n },
      { id: '222', damage: 20n },
      { id: '333', damage: 40n },
    ];
    for (const [index, actor] of actors.entries()) {
      const now = new Date().toISOString();
      await store.applyDamage({
        battleId: battle.id,
        provider: 'development_simulator',
        providerEventId: `candidate-${index}`,
        providerEventType: 'development.damage.simulated',
        rawPayload: { test: true },
        twitchUserId: actor.id,
        displayName: actor.id,
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: actor.damage,
        occurredAt: now,
        appliedAt: now,
      });
    }
    const candidates = await store.listViewerBossCandidates(
      fixture.streamerId,
      battle.id,
    );
    expect(candidates).toHaveLength(3);
    expect(
      candidates.map((candidate) => candidate.selectionRule).sort(),
    ).toEqual(['killing_blow', 'random_participant', 'top_damage']);
    expect(
      candidates.every((candidate) =>
        ['111', '222', '333'].includes(candidate.twitchUserId),
      ),
    ).toBe(true);
    expect(
      candidates.find((candidate) => candidate.selectionRule === 'top_damage')
        ?.twitchUserId,
    ).toBe('333');
    expect(
      candidates.find((candidate) => candidate.selectionRule === 'killing_blow')
        ?.twitchUserId,
    ).toBe('333');
    const top = candidates.find(
      (candidate) => candidate.selectionRule === 'top_damage',
    )!;
    const killing = candidates.find(
      (candidate) => candidate.selectionRule === 'killing_blow',
    )!;
    const selectedAt = new Date().toISOString();
    await expect(
      store.selectViewerBossCandidate({
        streamerId: randomUUID(),
        sourceBattleId: battle.id,
        candidateId: top.id,
        selectedAt,
      }),
    ).rejects.toThrow();
    expect(
      (
        await store.selectViewerBossCandidate({
          streamerId: fixture.streamerId,
          sourceBattleId: battle.id,
          candidateId: top.id,
          selectedAt,
        })
      ).status,
    ).toBe('accepted');
    expect(
      (
        await store.selectViewerBossCandidate({
          streamerId: fixture.streamerId,
          sourceBattleId: battle.id,
          candidateId: killing.id,
          selectedAt,
        })
      ).status,
    ).toBe('accepted');
    const rows = await db.select().from(viewerBossCandidates);
    expect(rows.filter((row) => row.status === 'accepted')).toHaveLength(1);
    expect(rows.find((row) => row.id === top.id)?.status).toBe('declined');
    const available = await store.listAvailableViewerBossCandidates(
      fixture.streamerId,
      selectedAt,
    );
    expect(available[0]?.id).toBe(killing.id);
    expect(available.some((item) => item.id === top.id)).toBe(false);
    expect(
      await store.listAvailableViewerBossCandidates(randomUUID(), selectedAt),
    ).toEqual([]);
    await db
      .update(viewerBossCandidates)
      .set({ expiresAt: '2020-01-01T00:00:00Z' })
      .where(eq(viewerBossCandidates.status, 'proposed'));
    expect(
      await store.listAvailableViewerBossCandidates(
        fixture.streamerId,
        selectedAt,
      ),
    ).toHaveLength(1);
  });

  it('automatically runs a selected viewer boss once and resumes the custom queue', async () => {
    const fixture = await seedBoss();
    const barStore = new BossBarTemplateStore(db);
    const bar = await barStore.create({
      streamerId: fixture.streamerId,
      name: 'Viewer HP',
      createdAt: new Date().toISOString(),
      document: {
        mode: 'simple',
        canvas: { aspectRatio: '16:9', safeArea: 0.05 },
        layers: [{ id: 'fill', type: 'fill', label: 'viewer fill' }],
        animations: { hit: {}, criticalHit: {}, heal: {}, death: {} },
        accessibility: { highContrast: false, reducedMotionFallback: true },
      },
    });
    const published = await barStore.publish({
      streamerId: fixture.streamerId,
      templateId: bar.id,
      publishedAt: new Date().toISOString(),
    });
    await db
      .update(bossTemplates)
      .set({
        bossBarTemplateId: bar.id,
        appearance: {
          accentColor: '#22aa77',
          images: { idle: '/media/viewer.png' },
          sounds: {},
          presentation: {
            visible: true,
            placement: 'right',
            eventOnly: true,
            eventDurationMs: 1500,
          },
        },
      })
      .where(eq(bossTemplates.id, fixture.bossTemplateId));
    await db
      .update(streamers)
      .set({ viewerBossEnabled: true, viewerBossMaximumHp: 700n })
      .where(eq(streamers.id, fixture.streamerId));
    const [firstTemplate] = await db
      .select({ damageProfileId: bossTemplates.damageProfileId })
      .from(bossTemplates)
      .where(eq(bossTemplates.id, fixture.bossTemplateId));
    if (firstTemplate === undefined) throw new Error('Seeded boss is missing.');
    const secondBossId = randomUUID();
    await db.insert(bossTemplates).values({
      id: secondBossId,
      streamerId: fixture.streamerId,
      name: 'Second boss',
      baseMaximumHp: 100n,
      progressionPolicy: storeProgressionPolicy({
        kind: 'linear',
        growthBasisPoints: 10_000,
      }),
      damageProfileId: firstTemplate.damageProfileId,
      displayOrder: 1,
    });
    await db.insert(bossProgress).values({ bossTemplateId: secondBossId });

    const first = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: new Date().toISOString(),
    });
    const defeat = async (battleId: string, eventId: string) => {
      const now = new Date().toISOString();
      return store.applyDamage({
        battleId,
        provider: 'development_simulator',
        providerEventId: eventId,
        providerEventType: 'development.damage.simulated',
        rawPayload: { test: true },
        twitchUserId: '12345',
        displayName: 'Viewer Hero',
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: 1_000n,
        occurredAt: now,
        appliedAt: now,
      });
    };
    expect(await defeat(first.id, 'viewer-candidate-source')).toMatchObject({
      kind: 'applied',
      defeated: true,
    });
    const second = await store.getActiveBattle(fixture.streamerId);
    expect(second?.bossTemplateId).toBe(secondBossId);
    const settings = await store.getViewerBossSettings(fixture.streamerId);
    await store.updateViewerBossSettings({
      streamerId: fixture.streamerId,
      enabled: true,
      maximumHp: 700n,
      expectedVersion: settings!.version,
      now: new Date().toISOString(),
      appearanceTemplateId: fixture.bossTemplateId,
    });
    expect(await store.getActiveBattle(fixture.streamerId)).toMatchObject({
      id: second!.id,
      currentHp: second!.currentHp,
      version: second!.version,
    });
    const [candidate] = await store.listViewerBossCandidates(
      fixture.streamerId,
      first.id,
    );
    if (candidate === undefined)
      throw new Error('Viewer candidate is missing.');
    await store.selectViewerBossCandidate({
      streamerId: fixture.streamerId,
      sourceBattleId: first.id,
      candidateId: candidate.id,
      selectedAt: new Date().toISOString(),
    });
    expect(await defeat(second!.id, 'viewer-candidate-trigger')).toMatchObject({
      kind: 'applied',
      defeated: true,
    });

    const viewer = await store.getActiveBattleView(fixture.streamerId);
    expect(viewer).toMatchObject({
      mode: 'viewer_boss',
      bossTemplateId: null,
      maximumHp: 700n,
      viewerTwitchUserId: '12345',
      boss: {
        name: 'Viewer Hero',
        queueAfterBossTemplateId: secondBossId,
        appearance: {
          accentColor: '#22aa77',
          images: { idle: '/media/viewer.png' },
          presentation: { placement: 'right', eventOnly: true },
        },
        bossBar: {
          templateId: bar.id,
          revision: published.revision,
          document: { layers: [{ label: 'viewer fill' }] },
        },
      },
    });
    expect(
      (await db.select().from(viewerBossCandidates)).find(
        (row) => row.id === candidate.id,
      )?.status,
    ).toBe('used');
    const [beforePresentation] = await db
      .select()
      .from(battles)
      .where(eq(battles.id, viewer!.id));
    const visualBoss = await bosses.getBoss(
      fixture.streamerId,
      fixture.bossTemplateId,
    );
    await bosses.updateBoss({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      expectedVersion: visualBoss!.version,
      name: 'Renamed visual template',
      description: 'Not the viewer identity',
      baseMaximumHp: 9999n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 10000 },
      appearance: {
        accentColor: '#4466cc',
        images: { idle: '/media/viewer-edited.png' },
        sounds: {},
      },
      updatedAt: new Date().toISOString(),
    });
    expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject({
      id: viewer!.id,
      currentHp: 700n,
      maximumHp: 700n,
      version: viewer!.version,
      boss: {
        name: 'Viewer Hero',
        description: null,
        queueAfterBossTemplateId: secondBossId,
        appearance: {
          accentColor: '#4466cc',
          images: { idle: '/media/viewer-edited.png' },
        },
      },
    });
    await barStore.updateDraft({
      streamerId: fixture.streamerId,
      templateId: bar.id,
      expectedDraftRevision: bar.draftRevision,
      document: {
        ...published.document,
        layers: [{ id: 'fill', type: 'fill', label: 'live viewer fill' }],
      },
      updatedAt: new Date().toISOString(),
    });
    const livePublished = await barStore.publish({
      streamerId: fixture.streamerId,
      templateId: bar.id,
      publishedAt: new Date().toISOString(),
    });
    expect(
      (await store.getActiveBattleView(fixture.streamerId))?.boss?.bossBar,
    ).toMatchObject({
      revision: livePublished.revision,
      document: { layers: [{ label: 'live viewer fill' }] },
    });
    const liveSettings = await store.getViewerBossSettings(fixture.streamerId);
    const clearedSettings = await store.updateViewerBossSettings({
      streamerId: fixture.streamerId,
      enabled: true,
      maximumHp: 900n,
      expectedVersion: liveSettings!.version,
      appearanceTemplateId: null,
      now: new Date().toISOString(),
    });
    const clearedViewer = await store.getActiveBattleView(fixture.streamerId);
    expect(clearedViewer).toMatchObject({
      id: viewer!.id,
      currentHp: 700n,
      maximumHp: 700n,
      boss: { name: 'Viewer Hero', viewerTwitchUserId: '12345' },
    });
    expect(clearedViewer?.boss).not.toHaveProperty('appearance');
    expect(clearedViewer?.boss).not.toHaveProperty('bossBar');
    await store.updateViewerBossSettings({
      streamerId: fixture.streamerId,
      enabled: true,
      maximumHp: 700n,
      expectedVersion: clearedSettings.version,
      appearanceTemplateId: fixture.bossTemplateId,
      now: new Date().toISOString(),
    });
    const [afterPresentation] = await db
      .select()
      .from(battles)
      .where(eq(battles.id, viewer!.id));
    expect(afterPresentation).toMatchObject({
      currentHp: beforePresentation!.currentHp,
      maximumHp: beforePresentation!.maximumHp,
      version: beforePresentation!.version,
      realtimeSequence: beforePresentation!.realtimeSequence,
      damageRulesSnapshot: beforePresentation!.damageRulesSnapshot,
      level: beforePresentation!.level,
    });
    expect(
      (await db.select().from(outboxEvents)).filter(
        (event) =>
          event.eventType === 'overlay.settings.updated.v1' &&
          event.streamerId === fixture.streamerId,
      ),
    ).toHaveLength(4);
    const currentVisual = await bosses.getBoss(
      fixture.streamerId,
      fixture.bossTemplateId,
    );
    const hitTime = new Date().toISOString();
    await Promise.all([
      bosses.updateBoss({
        streamerId: fixture.streamerId,
        bossTemplateId: fixture.bossTemplateId,
        expectedVersion: currentVisual!.version,
        name: 'Concurrent edit',
        description: '',
        baseMaximumHp: 9999n,
        progressionPolicy: { kind: 'linear', growthBasisPoints: 10000 },
        appearance: { accentColor: '#ab12cd', images: {}, sounds: {} },
        updatedAt: hitTime,
      }),
      store.applyDamage({
        battleId: viewer!.id,
        provider: 'development_simulator',
        providerEventId: 'viewer-concurrent-hit',
        providerEventType: 'development.damage.simulated',
        rawPayload: {},
        twitchUserId: '12345',
        displayName: 'Viewer Hero',
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: 100n,
        occurredAt: hitTime,
        appliedAt: hitTime,
      }),
    ]);
    expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject({
      id: viewer!.id,
      currentHp: 600n,
      maximumHp: 700n,
      version: viewer!.version + 1n,
      boss: { name: 'Viewer Hero', appearance: { accentColor: '#ab12cd' } },
    });
    expect(await defeat(viewer!.id, 'viewer-boss-defeat')).toMatchObject({
      kind: 'applied',
      defeated: true,
    });
    expect(await store.getActiveBattle(fixture.streamerId)).toMatchObject({
      mode: 'custom_boss',
      bossTemplateId: fixture.bossTemplateId,
    });
    expect(await store.recoverDefeatedBattle(viewer!.id)).toBe(false);
    expect(await db.select().from(battles)).toHaveLength(4);
  });

  it('scopes viewer appearance templates and preserves omitted settings', async () => {
    const fixture = await seedBoss();
    const otherStreamerId = randomUUID();
    await db.insert(streamers).values({
      id: otherStreamerId,
      twitchBroadcasterId: otherStreamerId,
      twitchLogin: otherStreamerId,
      publicSlug: otherStreamerId,
    });
    const [source] = await db
      .select()
      .from(bossTemplates)
      .where(eq(bossTemplates.id, fixture.bossTemplateId));
    const otherBossId = randomUUID();
    await db.insert(bossTemplates).values({
      id: otherBossId,
      streamerId: otherStreamerId,
      name: 'Other appearance',
      baseMaximumHp: 100n,
      progressionPolicy: source!.progressionPolicy,
      damageProfileId: source!.damageProfileId,
    });
    const initial = await store.getViewerBossSettings(fixture.streamerId);
    const input = {
      streamerId: fixture.streamerId,
      enabled: true,
      maximumHp: 700n,
      expectedVersion: initial!.version,
      now: new Date().toISOString(),
    };
    await expect(
      store.updateViewerBossSettings({
        ...input,
        appearanceTemplateId: otherBossId,
      }),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      store.updateViewerBossSettings({
        ...input,
        appearanceTemplateId: randomUUID(),
      }),
    ).rejects.toBeInstanceOf(RangeError);
    const saved = await store.updateViewerBossSettings({
      ...input,
      appearanceTemplateId: fixture.bossTemplateId,
    });
    expect(saved.appearanceTemplateId).toBe(fixture.bossTemplateId);
    const legacy = await store.updateViewerBossSettings({
      ...input,
      expectedVersion: saved.version,
    });
    expect(legacy.appearanceTemplateId).toBe(fixture.bossTemplateId);
    const cleared = await store.updateViewerBossSettings({
      ...input,
      expectedVersion: legacy.version,
      appearanceTemplateId: null,
    });
    expect(cleared.appearanceTemplateId).toBeNull();
    await db
      .update(bossTemplates)
      .set({ status: 'disabled' })
      .where(eq(bossTemplates.id, fixture.bossTemplateId));
    await expect(
      store.updateViewerBossSettings({
        ...input,
        expectedVersion: cleared.version,
        appearanceTemplateId: fixture.bossTemplateId,
      }),
    ).rejects.toBeInstanceOf(RangeError);
  });

  it('rejects viewer visual templates blocked by streamer moderation', async () => {
    const fixture = await seedBoss();
    const moderation = new ModerationStore(db);
    const now = new Date().toISOString();
    const filters = await moderation.getOrCreate(fixture.streamerId, now);
    await moderation.update({
      streamerId: fixture.streamerId,
      version: filters.version,
      now,
      document: {
        ...filters.document,
        contentPolicy: {
          enabled: true,
          maximumRating: 'E',
          blockedTopics: [],
          requireTwitchSafe: true,
          requireCopyrightSafe: true,
        },
      },
    });
    const settings = await store.getViewerBossSettings(fixture.streamerId);
    await expect(
      store.updateViewerBossSettings({
        streamerId: fixture.streamerId,
        expectedVersion: settings!.version,
        enabled: true,
        maximumHp: 700n,
        appearanceTemplateId: fixture.bossTemplateId,
        now,
      }),
    ).rejects.toBeInstanceOf(BossContentBlockedError);
    expect(await store.getViewerBossSettings(fixture.streamerId)).toMatchObject(
      {
        version: settings!.version,
        appearanceTemplateId: null,
        enabled: false,
      },
    );
  });

  it('defaults viewer bosses off, validates settings and declines pending selection when disabled', async () => {
    const fixture = await seedBoss();
    const initial = await store.getViewerBossSettings(fixture.streamerId);
    expect(initial).toMatchObject({ enabled: false, maximumHp: 10000n });
    const battle = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: new Date().toISOString(),
    });
    const now = new Date().toISOString();
    await store.applyDamage({
      battleId: battle.id,
      provider: 'development_simulator',
      providerEventId: 'disabled-viewer',
      providerEventType: 'development.damage.simulated',
      rawPayload: {},
      twitchUserId: '12345',
      displayName: 'Viewer',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 1000n,
      occurredAt: now,
      appliedAt: now,
    });
    expect(
      await store.listViewerBossCandidates(fixture.streamerId, battle.id),
    ).toEqual([]);
    const enabled = await store.updateViewerBossSettings({
      streamerId: fixture.streamerId,
      enabled: true,
      maximumHp: 700n,
      expectedVersion: initial!.version,
      now,
    });
    await expect(
      store.updateViewerBossSettings({
        streamerId: fixture.streamerId,
        enabled: false,
        maximumHp: 700n,
        expectedVersion: initial!.version,
        now,
      }),
    ).rejects.toBeInstanceOf(BattleVersionConflictError);
    await expect(
      store.updateViewerBossSettings({
        streamerId: fixture.streamerId,
        enabled: true,
        maximumHp: 0n,
        expectedVersion: enabled.version,
        now,
      }),
    ).rejects.toThrow();
    await db.insert(viewerBossCandidates).values({
      id: randomUUID(),
      streamerId: fixture.streamerId,
      sourceBattleId: battle.id,
      twitchUserId: '12345',
      displayNameSnapshot: 'Viewer',
      selectionRule: 'manual',
      status: 'accepted',
      score: 1n,
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
    const current = await store.getActiveBattle(fixture.streamerId);
    await store.updateViewerBossSettings({
      streamerId: fixture.streamerId,
      enabled: false,
      maximumHp: 900n,
      expectedVersion: enabled.version,
      now,
    });
    expect((await db.select().from(viewerBossCandidates))[0]?.status).toBe(
      'declined',
    );
    expect(await store.getActiveBattle(fixture.streamerId)).toEqual(current);
    const [declined] = await db.select().from(viewerBossCandidates);
    await expect(
      store.selectViewerBossCandidate({
        streamerId: fixture.streamerId,
        sourceBattleId: battle.id,
        candidateId: declined!.id,
        selectedAt: now,
      }),
    ).rejects.toThrow();
    const nextTime = new Date().toISOString();
    await store.applyDamage({
      battleId: current!.id,
      provider: 'development_simulator',
      providerEventId: 'disabled-viewer-next',
      providerEventType: 'development.damage.simulated',
      rawPayload: {},
      twitchUserId: '12345',
      displayName: 'Viewer',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 1000n,
      occurredAt: nextTime,
      appliedAt: nextTime,
    });
    expect(await store.getActiveBattle(fixture.streamerId)).toMatchObject({
      mode: 'custom_boss',
    });
  });

  it('keeps combat active while Channel Points rewards synchronize later', async () => {
    const fixture = await seedBoss();
    const active = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T13:00:00.000Z',
    });

    expect(active.status).toBe('active');
    expect(
      await store.getPublicActiveBattleView(fixture.streamerId),
    ).toMatchObject({
      status: 'active',
      damageRules: {
        channelPointRewards: [
          { twitchRewardId: 'pending-0', cost: '500', damage: '60' },
        ],
      },
    });

    const follow = await store.applyDamage({
      battleId: active.id,
      provider: 'twitch_eventsub',
      providerEventId: 'follow-before-reward-sync',
      providerEventType: 'channel.follow',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      calculation: 'rules',
      ruleInput: { source: 'follow' },
      occurredAt: '2026-09-19T13:01:00.000Z',
      appliedAt: '2026-09-19T13:01:00.100Z',
    });
    expect(follow).toMatchObject({ kind: 'applied', effectiveDamage: 50n });

    await db
      .update(managedChannelPointRewards)
      .set({
        twitchRewardId: 'reward-500',
        syncStatus: 'synchronized',
      })
      .where(eq(managedChannelPointRewards.desiredBattleId, active.id));
    expect(await store.refreshActiveChannelPointRewards(active.id)).toBe(true);
    expect(await store.refreshActiveChannelPointRewards(active.id)).toBe(false);

    const points = await store.applyDamage({
      battleId: active.id,
      provider: 'twitch_eventsub',
      providerEventId: 'points-after-reward-sync',
      providerEventType: 'channel.channel_points_custom_reward_redemption.add',
      rawPayload: { test: true },
      twitchUserId: 'viewer-2',
      displayName: 'Viewer Two',
      calculation: 'rules',
      ruleInput: {
        source: 'channel_points',
        twitchRewardId: 'reward-500',
      },
      occurredAt: '2026-09-19T13:02:00.000Z',
      appliedAt: '2026-09-19T13:02:00.100Z',
    });
    expect(points).toMatchObject({ kind: 'applied', defeated: true });

    const next = await store.getActiveBattleView(fixture.streamerId);
    expect(next?.status).toBe('active');
    await db
      .update(managedChannelPointRewards)
      .set({
        twitchRewardId: 'reward-500',
        syncStatus: 'synchronized',
      })
      .where(eq(managedChannelPointRewards.desiredBattleId, next!.id));

    const recoveredPoints = await store.applyDamage({
      battleId: next!.id,
      provider: 'twitch_eventsub',
      providerEventId: 'points-after-worker-restart',
      providerEventType: 'channel.channel_points_custom_reward_redemption.add',
      rawPayload: { test: true },
      twitchUserId: 'viewer-3',
      displayName: 'Viewer Three',
      calculation: 'rules',
      ruleInput: {
        source: 'channel_points',
        twitchRewardId: 'reward-500',
      },
      occurredAt: '2026-09-19T13:04:00.000Z',
      appliedAt: '2026-09-19T13:04:00.100Z',
    });
    expect(recoveredPoints).toMatchObject({
      kind: 'applied',
      effectiveDamage: 60n,
    });
  });

  it('retires unsynchronized rewards when the next boss has no point tiers', async () => {
    const fixture = await seedBoss();
    const first = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T13:00:00.000Z',
    });
    expect(first.status).toBe('active');
    expect(await db.select().from(managedChannelPointRewards)).toMatchObject([
      { desiredBattleId: first.id, desiredEnabled: true },
    ]);

    await db.delete(channelPointDamageRules);
    const result = await store.applyDamage({
      battleId: first.id,
      provider: 'development_simulator',
      providerEventId: 'defeat-before-reward-sync',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 100n,
      occurredAt: '2026-09-19T13:01:00.000Z',
      appliedAt: '2026-09-19T13:01:00.100Z',
    });
    expect(result).toMatchObject({ kind: 'applied', defeated: true });
    const next = await store.getActiveBattleView(fixture.streamerId);
    expect(next).toMatchObject({ status: 'active', level: 2 });
    expect(await db.select().from(managedChannelPointRewards)).toMatchObject([
      { desiredBattleId: next?.id, desiredEnabled: false },
    ]);
  });

  it('serializes concurrent damage, deduplicates events, and advances once', async () => {
    const fixture = await seedBoss();
    const preparingBattle = await store.startBattle({
      battleId: randomUUID(),
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T14:00:00.000Z',
    });

    expect(preparingBattle).toMatchObject({
      maximumHp: 100n,
      status: 'active',
    });
    const battle = await synchronizeAndRefresh(
      preparingBattle.id,
      '2026-09-19T14:00:00.500Z',
    );

    const common = {
      battleId: battle.id,
      provider: 'twitch',
      providerEventType: 'channel.channel_points_custom_reward_redemption.add',
      rawPayload: { test: true },
      calculation: 'rules' as const,
      ruleInput: {
        source: 'channel_points' as const,
        twitchRewardId: 'reward-500',
      },
      occurredAt: '2026-09-19T14:01:00.000Z',
      appliedAt: '2026-09-19T14:01:00.100Z',
    };

    const results = await Promise.all([
      store.applyDamage({
        ...common,
        providerEventId: 'event-1',
        twitchUserId: 'viewer-1',
        displayName: 'Viewer One',
      }),
      store.applyDamage({
        ...common,
        providerEventId: 'event-2',
        twitchUserId: 'viewer-2',
        displayName: 'Viewer Two',
      }),
    ]);

    expect(results.every((result) => result.kind === 'applied')).toBe(true);
    expect(
      results.filter((result) => result.kind === 'applied' && result.defeated),
    ).toHaveLength(1);

    const duplicate = await store.applyDamage({
      ...common,
      providerEventId: 'event-1',
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
    });
    expect(duplicate).toEqual({ kind: 'duplicate' });

    const [storedBattle] = await db
      .select()
      .from(battles)
      .where(eq(battles.id, battle.id));
    expect(storedBattle).toMatchObject({
      status: 'defeated',
      currentHp: 0n,
      realtimeSequence: 2n,
      version: 3n,
    });
    expect(storedBattle?.damageRulesSnapshot).toMatchObject({
      followDamage: '50',
      donationBands: [{ minimumAmountMinor: '10000', damage: '100' }],
      channelPointRewards: [
        { twitchRewardId: 'reward-500', cost: '500', damage: '60' },
      ],
    });

    const storedHits = await db.select().from(hits).orderBy(asc(hits.sequence));
    expect(storedHits).toHaveLength(2);
    expect(storedHits.map((hit) => hit.sequence)).toEqual([1n, 2n]);
    expect(storedHits.reduce((sum, hit) => sum + hit.effectiveDamage, 0n)).toBe(
      100n,
    );

    const advancements = await db.select().from(bossLevelAdvancements);
    expect(advancements).toHaveLength(1);
    expect(advancements[0]).toMatchObject({
      battleId: battle.id,
      previousLevel: 1,
      nextLevel: 2,
    });

    const [progress] = await db
      .select()
      .from(bossProgress)
      .where(eq(bossProgress.bossTemplateId, fixture.bossTemplateId));
    expect(progress).toMatchObject({
      currentLevel: 2,
      defeatedCount: 1,
      battleCount: 2,
      highestLevelReached: 2,
      lifetimeDamageReceived: 100n,
    });

    expect(await db.select().from(inboundEvents)).toHaveLength(2);
    const storedOutbox = await db.select().from(outboxEvents);
    expect(storedOutbox).toHaveLength(5);
    const hitEvents = storedOutbox.filter(
      (item) => item.eventType === 'battle.hit.v1',
    );
    expect(hitEvents).toHaveLength(2);
    expect(hitEvents.map((event) => event.payload)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actor: expect.objectContaining({
            twitchUserId: 'viewer-1',
            displayName: 'Viewer One',
          }),
        }),
        expect.objectContaining({
          actor: expect.objectContaining({
            twitchUserId: 'viewer-2',
            displayName: 'Viewer Two',
          }),
        }),
      ]),
    );
    for (const hit of storedHits) {
      const event = hitEvents.find(
        (item) => item.aggregateVersion === hit.sequence + 1n,
      );
      const [participant] = await db
        .select()
        .from(battleParticipants)
        .where(eq(battleParticipants.id, hit.participantId));
      expect(event?.payload).toMatchObject({
        actor: {
          twitchUserId: participant!.twitchUserId,
          displayName: participant!.displayNameSnapshot,
        },
        hit: {
          source: 'channel_points',
          effectiveDamage: hit.effectiveDamage.toString(),
        },
      });
    }
    expect(await db.select().from(battleParticipants)).toHaveLength(2);

    const leaderboard = await store.getLeaderboard(battle.id);
    expect(leaderboard).toHaveLength(2);
    expect(leaderboard[0]?.rank).toBe(1);
    expect(
      leaderboard.reduce((sum, entry) => sum + entry.effectiveDamage, 0n),
    ).toBe(100n);

    const preparingNextBattle = await store.getActiveBattleView(
      fixture.streamerId,
    );
    if (preparingNextBattle === undefined) {
      throw new Error('The next boss did not start automatically.');
    }
    expect(preparingNextBattle).toMatchObject({
      bossTemplateId: fixture.bossTemplateId,
      level: 2,
      maximumHp: 200n,
      status: 'active',
    });
    const nextBattle = await synchronizeAndRefresh(
      preparingNextBattle.id,
      '2026-09-19T15:00:00.500Z',
    );

    const unknownReward = await store.applyDamage({
      ...common,
      battleId: nextBattle.id,
      providerEventId: 'event-unknown-reward',
      twitchUserId: 'viewer-3',
      displayName: 'Viewer Three',
      ruleInput: {
        source: 'channel_points',
        twitchRewardId: 'not-managed-by-boss-battle',
      },
    });
    expect(unknownReward.kind).toBe('ignored_unknown_reward');
    expect((await store.getBattle(nextBattle.id))?.currentHp).toBe(200n);

    await store.applyDamage({
      battleId: nextBattle.id,
      provider: 'development_simulator',
      providerEventId: 'event-aggregate-viewer-1',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One Updated',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 70n,
      occurredAt: '2026-09-19T15:01:00.000Z',
      appliedAt: '2026-09-19T15:01:00.100Z',
    });
    await store.applyDamage({
      battleId: nextBattle.id,
      provider: 'development_simulator',
      providerEventId: 'event-aggregate-viewer-3',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'viewer-3',
      displayName: 'Viewer Three',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 40n,
      occurredAt: '2026-09-19T15:02:00.000Z',
      appliedAt: '2026-09-19T15:02:00.100Z',
    });

    const lifetimeLeaderboard = await store.getStreamerLeaderboard(
      fixture.streamerId,
      10,
    );
    expect(lifetimeLeaderboard[0]).toMatchObject({
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One Updated',
    });
    expect(
      lifetimeLeaderboard.reduce(
        (sum, entry) => sum + entry.effectiveDamage,
        0n,
      ),
    ).toBe(210n);

    const recentLeaderboard = await store.getStreamerLeaderboard(
      fixture.streamerId,
      10,
      '2026-09-19T15:00:00.000Z',
    );
    expect(recentLeaderboard.map((entry) => entry.effectiveDamage)).toEqual([
      70n,
      40n,
    ]);

    await expect(
      store.stopBattle({
        battleId: nextBattle.id,
        streamerId: fixture.streamerId,
        stoppedAt: '2026-09-19T15:05:00.000Z',
        expectedVersion: 999n,
      }),
    ).rejects.toBeInstanceOf(BattleVersionConflictError);
    const stopped = await store.stopBattle({
      battleId: nextBattle.id,
      streamerId: fixture.streamerId,
      stoppedAt: '2026-09-19T15:05:00.000Z',
      expectedVersion: 3n,
    });
    expect(stopped).toMatchObject({ status: 'stopped', version: 4n });
    const [progressAfterStop] = await db.select().from(bossProgress);
    expect(progressAfterStop?.currentLevel).toBe(2);
  });

  it.each([false, true])(
    'starts the next allowed boss in order with content policy=%s',
    async (restrictContent) => {
      const fixture = await seedBoss();
      const [first] = await db
        .select({ damageProfileId: bossTemplates.damageProfileId })
        .from(bossTemplates)
        .where(eq(bossTemplates.id, fixture.bossTemplateId));
      if (first === undefined) throw new Error('Seeded boss is missing.');

      const candidates = [
        {
          id: randomUUID(),
          name: 'Later in queue',
          displayOrder: 30,
          status: 'enabled',
        },
        {
          id: randomUUID(),
          name: 'Disabled boss',
          displayOrder: 10,
          status: 'disabled',
        },
        {
          id: randomUUID(),
          name: 'Next in queue',
          displayOrder: 20,
          status: 'enabled',
        },
      ];
      await db
        .update(bossTemplates)
        .set({ displayOrder: 0 })
        .where(eq(bossTemplates.id, fixture.bossTemplateId));
      for (const candidate of candidates) {
        await db.insert(bossTemplates).values({
          ...candidate,
          appearance: {
            accentColor: '#112233',
            images: {},
            sounds: {},
            content: {
              rating: 'E',
              topics: candidate.name === 'Next in queue' ? ['кровь'] : [],
              twitchSafe: true,
              copyrightSafe: true,
            },
          },
          streamerId: fixture.streamerId,
          baseMaximumHp: 100n,
          progressionPolicy: storeProgressionPolicy({
            kind: 'linear',
            growthBasisPoints: 10_000,
          }),
          damageProfileId: first.damageProfileId,
        });
        await db.insert(bossProgress).values({ bossTemplateId: candidate.id });
      }

      const preparing = await store.startBattle({
        streamerId: fixture.streamerId,
        bossTemplateId: fixture.bossTemplateId,
        startedAt: '2026-09-19T14:00:00.000Z',
      });
      const battle = await synchronizeAndRefresh(
        preparing.id,
        '2026-09-19T14:00:00.500Z',
      );
      if (restrictContent) {
        const moderation = new ModerationStore(db);
        const settings = await moderation.getOrCreate(
          fixture.streamerId,
          '2026-09-19T14:00:01.000Z',
        );
        await moderation.update({
          streamerId: fixture.streamerId,
          version: settings.version,
          now: '2026-09-19T14:00:02.000Z',
          document: {
            ...settings.document,
            contentPolicy: {
              enabled: true,
              maximumRating: 'E',
              blockedTopics: ['кровь'],
              requireTwitchSafe: true,
              requireCopyrightSafe: true,
            },
          },
        });
        await expect(
          store.startBattle({
            streamerId: fixture.streamerId,
            bossTemplateId: candidates[2]!.id,
            startedAt: '2026-09-19T14:00:03.000Z',
          }),
        ).rejects.toBeInstanceOf(BossContentBlockedError);
        expect(
          await store.getActiveBattleView(fixture.streamerId),
        ).toMatchObject({ id: battle.id, currentHp: 100n });
      }
      const result = await store.applyDamage({
        battleId: battle.id,
        provider: 'development_simulator',
        providerEventId: 'defeat-for-queue-order',
        providerEventType: 'development.damage.simulated',
        rawPayload: { test: true },
        twitchUserId: 'viewer-1',
        displayName: 'Viewer One',
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: 100n,
        occurredAt: '2026-09-19T14:01:00.000Z',
        appliedAt: '2026-09-19T14:01:00.100Z',
      });

      expect(result).toMatchObject({ kind: 'applied', defeated: true });
      expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject(
        {
          bossTemplateId: candidates[restrictContent ? 0 : 2]?.id,
          status: 'active',
          currentHp: 100n,
        },
      );
      expect(
        (await bosses.listBosses(fixture.streamerId)).map((boss) => boss.name),
      ).toEqual([
        'Test boss',
        'Disabled boss',
        'Next in queue',
        'Later in queue',
      ]);
    },
  );

  it('reorders and disables bosses without interrupting the active battle', async () => {
    const fixture = await seedBoss();
    const [first] = await db
      .select({ damageProfileId: bossTemplates.damageProfileId })
      .from(bossTemplates)
      .where(eq(bossTemplates.id, fixture.bossTemplateId));
    if (first === undefined) throw new Error('Seeded boss is missing.');
    const secondId = randomUUID();
    await db.insert(bossTemplates).values({
      id: secondId,
      streamerId: fixture.streamerId,
      name: 'Second boss',
      baseMaximumHp: 100n,
      progressionPolicy: storeProgressionPolicy({
        kind: 'linear',
        growthBasisPoints: 10_000,
      }),
      damageProfileId: first.damageProfileId,
      displayOrder: 1,
    });
    await db.insert(bossProgress).values({ bossTemplateId: secondId });

    const reordered = await bosses.updateQueue({
      streamerId: fixture.streamerId,
      bossTemplateId: secondId,
      expectedVersion: 1n,
      action: 'move_up',
      updatedAt: '2026-09-19T14:00:00.000Z',
    });
    expect(reordered.map((boss) => boss.id)).toEqual([
      secondId,
      fixture.bossTemplateId,
    ]);
    await expect(
      bosses.updateQueue({
        streamerId: fixture.streamerId,
        bossTemplateId: secondId,
        expectedVersion: 1n,
        action: 'disable',
        updatedAt: '2026-09-19T14:00:00.100Z',
      }),
    ).rejects.toBeInstanceOf(BossVersionConflictError);

    const preparing = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T14:01:00.000Z',
    });
    const active = await synchronizeAndRefresh(
      preparing.id,
      '2026-09-19T14:01:00.500Z',
    );
    const updated = await bosses.updateQueue({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      expectedVersion: 2n,
      action: 'disable',
      updatedAt: '2026-09-19T14:02:00.000Z',
    });
    expect(
      updated.find((boss) => boss.id === fixture.bossTemplateId)?.status,
    ).toBe('disabled');
    expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject({
      id: active.id,
      bossTemplateId: fixture.bossTemplateId,
      status: 'active',
    });
  });

  it.each([
    { activeOrder: 1, nextIndex: 1 },
    { activeOrder: 2, nextIndex: 0 },
    { activeOrder: 1, nextIndex: -1 },
  ])(
    'continues after a disabled active boss at $activeOrder (next candidate $nextIndex)',
    async ({ activeOrder, nextIndex }) => {
      const fixture = await seedBoss();
      const [template] = await db
        .select()
        .from(bossTemplates)
        .where(eq(bossTemplates.id, fixture.bossTemplateId));
      if (!template) throw new Error('Seeded boss is missing.');
      await db
        .update(bossTemplates)
        .set({ displayOrder: activeOrder })
        .where(eq(bossTemplates.id, fixture.bossTemplateId));
      const candidateIds = [randomUUID(), randomUUID()];
      for (const [index, id] of candidateIds.entries()) {
        await db.insert(bossTemplates).values({
          id,
          streamerId: fixture.streamerId,
          name: `Candidate ${index}`,
          status: nextIndex < 0 ? 'disabled' : 'enabled',
          baseMaximumHp: 100n,
          damageProfileId: template.damageProfileId,
          progressionPolicy: storeProgressionPolicy({
            kind: 'linear',
            growthBasisPoints: 10000,
          }),
          displayOrder: index === 0 ? 0 : activeOrder === 1 ? 2 : 1,
        });
        await db.insert(bossProgress).values({ bossTemplateId: id });
      }
      const started = await store.startBattle({
        streamerId: fixture.streamerId,
        bossTemplateId: fixture.bossTemplateId,
        startedAt: '2026-11-01T00:00:00.000Z',
      });
      const active = await synchronizeAndRefresh(
        started.id,
        '2026-11-01T00:00:00.100Z',
      );
      await bosses.updateQueue({
        streamerId: fixture.streamerId,
        bossTemplateId: fixture.bossTemplateId,
        expectedVersion: 1n,
        action: 'disable',
        updatedAt: '2026-11-01T00:00:01.000Z',
      });
      expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject(
        {
          id: active.id,
          currentHp: 100n,
          status: 'active',
        },
      );
      const defeated = await store.applyDamage({
        battleId: active.id,
        provider: 'development_simulator',
        providerEventId: 'disabled-active-queue',
        providerEventType: 'development.damage.simulated',
        rawPayload: { test: true },
        twitchUserId: 'viewer',
        displayName: 'Viewer',
        calculation: 'trusted_simulation',
        source: 'donation',
        attemptedDamage: 100n,
        occurredAt: '2026-11-01T00:00:02.000Z',
        appliedAt: '2026-11-01T00:00:02.100Z',
      });
      expect(defeated).toMatchObject({ kind: 'applied', defeated: true });
      if (nextIndex < 0) {
        expect(
          await store.getActiveBattleView(fixture.streamerId),
        ).toBeUndefined();
        expect(
          await store.recoverLatestDefeatedBattle(fixture.streamerId),
        ).toBe(false);
      } else {
        expect(
          await store.getActiveBattleView(fixture.streamerId),
        ).toMatchObject({
          bossTemplateId: candidateIds[nextIndex],
          currentHp: 100n,
          level: 1,
          status: 'active',
        });
      }
      const [progress] = await db
        .select()
        .from(bossProgress)
        .where(eq(bossProgress.bossTemplateId, fixture.bossTemplateId));
      expect(progress).toMatchObject({ currentLevel: 2 });
    },
  );

  it('updates boss presentation immediately without resetting active HP', async () => {
    const hpBar = {
      mode: 'advanced' as const,
      canvas: { aspectRatio: '16:9' as const, safeArea: 0.05 },
      layers: [{ id: 'fill', type: 'fill', color: '#35d998' }],
      animations: { hit: {}, criticalHit: {}, heal: {}, death: {} },
      accessibility: { highContrast: false, reducedMotionFallback: true },
    };
    const fixture = await seedBoss();
    const preparing = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T14:00:00.000Z',
    });
    const active = await synchronizeAndRefresh(
      preparing.id,
      '2026-09-19T14:00:00.500Z',
    );

    const updated = await bosses.updateBoss({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      expectedVersion: 1n,
      name: 'Edited boss',
      description: '',
      baseMaximumHp: 200n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 10_000 },
      appearance: {
        accentColor: '#55aaee',
        hpBar,
        spriteLayers: [
          { id: 'main', kind: 'boss', width: 70, opacity: 0.7, rotation: 15 },
        ],
        images: {
          idle: '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif',
        },
        sounds: {
          hit: '/api/v1/public/media/10000000-0000-4000-8000-000000000002.mp3',
        },
      },
      updatedAt: '2026-09-19T14:01:00.000Z',
    });
    expect(updated).toMatchObject({
      name: 'Edited boss',
      description: '',
      baseMaximumHp: 200n,
      version: 2n,
      appearance: { accentColor: '#55aaee' },
    });
    expect(
      await bosses.getBoss(randomUUID(), fixture.bossTemplateId),
    ).toBeUndefined();
    await expect(
      bosses.updateBoss({
        streamerId: fixture.streamerId,
        bossTemplateId: fixture.bossTemplateId,
        expectedVersion: 1n,
        name: 'Stale edit',
        description: '',
        baseMaximumHp: 200n,
        progressionPolicy: { kind: 'linear', growthBasisPoints: 10_000 },
        updatedAt: '2026-09-19T14:01:01.000Z',
      }),
    ).rejects.toBeInstanceOf(BossVersionConflictError);
    expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject({
      id: active.id,
      currentHp: 100n,
      maximumHp: 100n,
      boss: {
        appearance: {
          accentColor: '#55aaee',
          hpBar,
          spriteLayers: [
            { id: 'main', kind: 'boss', width: 70, opacity: 0.7, rotation: 15 },
          ],
        },
      },
    });

    await store.applyDamage({
      battleId: active.id,
      provider: 'development_simulator',
      providerEventId: 'defeat-before-template-edit',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 100n,
      occurredAt: '2026-09-19T14:02:00.000Z',
      appliedAt: '2026-09-19T14:02:00.100Z',
    });
    expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject({
      bossTemplateId: fixture.bossTemplateId,
      status: 'active',
      level: 2,
      maximumHp: 400n,
      currentHp: 400n,
      boss: { appearance: { accentColor: '#55aaee' } },
    });
  });

  it('starts the next automatic battle after a manual HP table ends', async () => {
    const fixture = await seedBoss();
    await bosses.updateBoss({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      expectedVersion: 1n,
      name: 'Manual boss',
      description: '',
      baseMaximumHp: 100n,
      progressionPolicy: {
        kind: 'manual_table',
        maximumHpByLevel: [100n],
      },
      updatedAt: '2026-09-19T14:00:00.000Z',
    });
    const preparing = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T14:01:00.000Z',
    });
    const active = await synchronizeAndRefresh(
      preparing.id,
      '2026-09-19T14:01:00.500Z',
    );
    const result = await store.applyDamage({
      battleId: active.id,
      provider: 'development_simulator',
      providerEventId: 'defeat-manual-table',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 100n,
      occurredAt: '2026-09-19T14:02:00.000Z',
      appliedAt: '2026-09-19T14:02:00.100Z',
    });
    expect(result).toMatchObject({ kind: 'applied', defeated: true });
    expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject({
      bossTemplateId: fixture.bossTemplateId,
      status: 'active',
      level: 2,
      maximumHp: 100n,
      currentHp: 100n,
    });
  });

  it('restores the same damaged battle through a fresh database connection', async () => {
    const fixture = await seedBoss();
    const battle = await store.startBattle({
      ...fixture,
      startedAt: '2026-10-19T00:00:00.000Z',
    });
    await store.applyDamage({
      battleId: battle.id,
      provider: 'development_simulator',
      providerEventId: 'persistent-damage',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'persistent-viewer',
      displayName: 'Persistent viewer',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 25n,
      occurredAt: '2026-10-19T00:01:00.000Z',
      appliedAt: '2026-10-19T00:01:00.000Z',
    });
    const fresh = createDatabase(databaseUrl);
    try {
      const restored = new BattleStore(fresh.db);
      expect(
        await restored.getActiveBattleView(fixture.streamerId),
      ).toMatchObject({
        id: battle.id,
        status: 'active',
        currentHp: 75n,
        maximumHp: 100n,
        version: 2n,
        sequence: 1n,
      });
      expect(
        await restored.recoverLatestDefeatedBattle(fixture.streamerId),
      ).toBe(false);
      expect(await db.select().from(battles)).toHaveLength(1);
    } finally {
      await fresh.client.end();
    }
  });

  it('pages recovery candidates past channels that cannot advance', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const fixture = await seedBoss();
      const battle = await store.startBattle({
        ...fixture,
        startedAt: '2026-10-19T00:00:00.000Z',
      });
      await db
        .update(battles)
        .set({
          status: 'defeated',
          currentHp: 0n,
          defeatedAt: '2026-10-19T00:01:00.000Z',
        })
        .where(eq(battles.id, battle.id));
      ids.push(battle.id);
      await db
        .update(channelPointDamageRules)
        .set({ twitchRewardId: `recovery-reward-${index}` })
        .where(eq(channelPointDamageRules.twitchRewardId, 'reward-500'));
    }
    ids.sort();
    expect(await store.listUnadvancedDefeatedBattleIds(1)).toEqual([ids[0]]);
    expect(await store.listUnadvancedDefeatedBattleIds(1, ids[0])).toEqual([
      ids[1],
    ]);
    expect(await store.listUnadvancedDefeatedBattleIds(1, ids[1])).toEqual([
      ids[2],
    ]);
    expect(await store.listUnadvancedDefeatedBattleIds(1, ids[2])).toEqual([]);
  });

  it('recovers a defeated channel left without an open battle', async () => {
    const fixture = await seedBoss();
    const preparing = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T14:00:00.000Z',
    });
    const battle = await synchronizeAndRefresh(
      preparing.id,
      '2026-09-19T14:00:00.500Z',
    );
    await bosses.updateQueue({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      expectedVersion: 1n,
      action: 'disable',
      updatedAt: '2026-09-19T14:00:30.000Z',
    });
    await store.applyDamage({
      battleId: battle.id,
      provider: 'development_simulator',
      providerEventId: 'recovery-defeat',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 100n,
      occurredAt: '2026-09-19T14:01:00.000Z',
      appliedAt: '2026-09-19T14:01:00.100Z',
    });
    expect(await store.getActiveBattleView(fixture.streamerId)).toBeUndefined();
    expect(await store.listUnadvancedDefeatedBattleIds()).toContain(battle.id);

    await bosses.updateQueue({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      expectedVersion: 2n,
      action: 'enable',
      updatedAt: '2026-09-19T14:02:00.000Z',
    });
    const recoveryResults = await Promise.all(
      Array.from({ length: 8 }, () =>
        store.recoverLatestDefeatedBattle(fixture.streamerId),
      ),
    );
    expect(recoveryResults.filter(Boolean)).toHaveLength(1);
    expect(await db.select().from(battles)).toHaveLength(2);
    expect(await store.getActiveBattleView(fixture.streamerId)).toMatchObject({
      bossTemplateId: fixture.bossTemplateId,
      status: 'active',
      level: 2,
    });
    await expect(
      store.recoverLatestDefeatedBattle(fixture.streamerId),
    ).resolves.toBe(false);
    expect(await store.listUnadvancedDefeatedBattleIds()).not.toContain(
      battle.id,
    );
  });

  it('retries a leased Twitch event if its selected boss has already died', async () => {
    const fixture = await seedBoss();
    const first = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-20T00:00:00.000Z',
    });
    await store.applyDamage({
      battleId: first.id,
      provider: 'development_simulator',
      providerEventId: 'defeat-before-leased-event',
      providerEventType: 'development.damage.simulated',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      calculation: 'trusted_simulation',
      source: 'donation',
      attemptedDamage: 100n,
      occurredAt: '2026-09-20T00:01:00.000Z',
      appliedAt: '2026-09-20T00:01:00.100Z',
    });
    const next = await store.getActiveBattle(fixture.streamerId);
    expect(next?.id).not.toBe(first.id);

    const received = await inbox.receive({
      provider: 'twitch_eventsub',
      providerEventId: 'follow-during-transition',
      providerEventType: 'channel.follow',
      streamerId: fixture.streamerId,
      occurredAt: '2026-09-20T00:01:00.200Z',
      receivedAt: '2026-09-20T00:01:00.300Z',
      rawPayload: { event: { user_id: 'viewer-2' } },
    });
    const [claimed] = await inbox.claimBatch({
      workerId: 'inbox-worker',
      now: '2099-01-01T00:00:00.000Z',
      staleBefore: '2098-01-01T00:00:00.000Z',
      limit: 10,
    });
    expect(claimed?.id).toBe(received.id);
    const event = {
      provider: claimed!.provider,
      providerEventId: claimed!.providerEventId,
      providerEventType: claimed!.providerEventType,
      rawPayload: claimed!.rawPayload,
      twitchUserId: 'viewer-2',
      displayName: 'Viewer Two',
      calculation: 'rules' as const,
      ruleInput: { source: 'follow' as const },
      occurredAt: '2026-09-20T00:01:00.200Z',
      appliedAt: '2026-09-20T00:01:00.400Z',
      persistedEvent: { id: claimed!.id, workerId: 'inbox-worker' },
    };
    await expect(
      store.applyDamage({ ...event, battleId: first.id }),
    ).rejects.toBeInstanceOf(BattleTransitionPendingError);
    expect(await db.select().from(inboundEvents)).toContainEqual(
      expect.objectContaining({
        id: claimed!.id,
        processingStatus: 'pending',
      }),
    );

    await inbox.releaseWithBackoff({
      eventId: claimed!.id,
      workerId: 'inbox-worker',
      availableAt: '2026-09-20T00:01:01.000Z',
      error: 'Battle transition pending',
    });
    const [retried] = await inbox.claimBatch({
      workerId: 'inbox-worker',
      now: '2099-01-01T00:00:02.000Z',
      staleBefore: '2098-01-01T00:00:00.000Z',
      limit: 10,
    });
    expect(retried?.id).toBe(claimed!.id);
    await expect(
      store.applyDamage({ ...event, battleId: next!.id }),
    ).resolves.toMatchObject({ kind: 'applied', effectiveDamage: 50n });
  });

  it('publishes the donation amount for alert variation thresholds', async () => {
    const fixture = await seedBoss();
    const preparing = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-19T16:00:00.000Z',
    });
    const battle = await synchronizeAndRefresh(
      preparing.id,
      '2026-09-19T16:00:00.500Z',
    );
    const result = await store.applyDamage({
      battleId: battle.id,
      provider: 'donation',
      providerEventId: 'paid-150-rub',
      providerEventType: 'donation.paid',
      rawPayload: { test: true },
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      calculation: 'rules',
      ruleInput: { source: 'donation', amountMinor: 15_000n, currency: 'RUB' },
      occurredAt: '2026-09-19T16:01:00.000Z',
      appliedAt: '2026-09-19T16:01:00.100Z',
    });
    expect(result.kind).toBe('applied');
    const hitEvent = (await db.select().from(outboxEvents)).find(
      (item) => item.eventType === 'battle.hit.v1',
    );
    expect(hitEvent?.payload).toMatchObject({
      hit: { source: 'donation', amountMinor: '15000' },
    });
  });

  it('atomically applies a leased inbox event and ignores a repeated follow', async () => {
    const fixture = await seedBoss();
    const preparingBattle = await store.startBattle({
      streamerId: fixture.streamerId,
      bossTemplateId: fixture.bossTemplateId,
      startedAt: '2026-09-20T01:00:00.000Z',
    });
    const battle = await synchronizeAndRefresh(
      preparingBattle.id,
      '2026-09-20T01:00:00.500Z',
    );

    const first = await inbox.receive({
      provider: 'twitch_eventsub',
      providerEventId: 'follow-message-1',
      providerEventType: 'channel.follow',
      streamerId: fixture.streamerId,
      occurredAt: '2026-09-20T01:01:00.000Z',
      receivedAt: '2026-09-20T01:01:00.100Z',
      rawPayload: { event: { user_id: 'viewer-follow' } },
    });
    expect(first.id).toBeDefined();

    const [firstClaim] = await inbox.claimBatch({
      workerId: 'inbox-worker',
      now: '2099-01-01T00:00:00.000Z',
      staleBefore: '2098-01-01T00:00:00.000Z',
      limit: 10,
    });
    expect(firstClaim?.id).toBe(first.id);

    await expect(
      store.applyDamage({
        battleId: battle.id,
        provider: firstClaim!.provider,
        providerEventId: firstClaim!.providerEventId,
        providerEventType: firstClaim!.providerEventType,
        rawPayload: firstClaim!.rawPayload,
        twitchUserId: 'viewer-follow',
        displayName: 'Following Viewer',
        calculation: 'rules',
        ruleInput: { source: 'follow' },
        occurredAt: '2026-09-20T01:01:00.000Z',
        appliedAt: '2026-09-20T01:01:00.200Z',
        persistedEvent: {
          id: firstClaim!.id,
          workerId: 'inbox-worker',
        },
      }),
    ).resolves.toMatchObject({ kind: 'applied', effectiveDamage: 50n });

    const second = await inbox.receive({
      provider: 'twitch_eventsub',
      providerEventId: 'follow-message-2',
      providerEventType: 'channel.follow',
      streamerId: fixture.streamerId,
      occurredAt: '2026-09-20T01:02:00.000Z',
      receivedAt: '2026-09-20T01:02:00.100Z',
      rawPayload: { event: { user_id: 'viewer-follow' } },
    });
    const [secondClaim] = await inbox.claimBatch({
      workerId: 'inbox-worker',
      now: '2099-01-01T00:00:00.000Z',
      staleBefore: '2098-01-01T00:00:00.000Z',
      limit: 10,
    });
    expect(secondClaim?.id).toBe(second.id);

    await expect(
      store.applyDamage({
        battleId: battle.id,
        provider: secondClaim!.provider,
        providerEventId: secondClaim!.providerEventId,
        providerEventType: secondClaim!.providerEventType,
        rawPayload: secondClaim!.rawPayload,
        twitchUserId: 'viewer-follow',
        displayName: 'Following Viewer',
        calculation: 'rules',
        ruleInput: { source: 'follow' },
        occurredAt: '2026-09-20T01:02:00.000Z',
        appliedAt: '2026-09-20T01:02:00.200Z',
        persistedEvent: {
          id: secondClaim!.id,
          workerId: 'inbox-worker',
        },
      }),
    ).resolves.toMatchObject({ kind: 'ignored_duplicate_actor_source' });

    expect(await store.getBattle(battle.id)).toMatchObject({ currentHp: 50n });
    expect(await db.select().from(hits)).toHaveLength(1);
    const storedEvents = await db
      .select()
      .from(inboundEvents)
      .orderBy(asc(inboundEvents.receivedAt));
    expect(storedEvents).toHaveLength(2);
    expect(storedEvents.map((event) => event.processingOutcome)).toEqual([
      'applied',
      'ignored_duplicate_actor_source',
    ]);
    expect(storedEvents.every((event) => event.lockedBy === null)).toBe(true);
  });

  it('creates a reusable boss, damage profile, and independent progress atomically', async () => {
    const streamerId = await bosses.upsertStreamer({
      twitchBroadcasterId: 'broadcaster-create-test',
      twitchLogin: 'create_test',
      twitchDisplayName: 'Create Test',
      publicSlug: 'create-test',
    });
    const sameStreamerId = await bosses.upsertStreamer({
      twitchBroadcasterId: 'broadcaster-create-test',
      twitchLogin: 'create_test_renamed',
      twitchDisplayName: 'Create Test Renamed',
      publicSlug: 'ignored-on-update',
    });
    expect(sameStreamerId).toBe(streamerId);

    const tiers = { tier1: 100n, tier2: 250n, tier3: 500n } as const;
    const boss = await bosses.createBoss({
      streamerId,
      name: 'Frost King',
      baseMaximumHp: 10_000n,
      progressionPolicy: {
        kind: 'linear',
        growthBasisPoints: 2_500,
        roundingStep: 100n,
      },
      damageProfile: {
        name: 'Frost King damage',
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
          { cost: 500n, damage: 100n, managedTitle: 'Hit Frost King' },
        ],
        subscriptionDamageByTier: tiers,
        resubscriptionDamageByTier: tiers,
        giftSubscriptionDamageByTier: tiers,
      },
    });

    expect(boss).toMatchObject({
      streamerId,
      name: 'Frost King',
      baseMaximumHp: 10_000n,
      currentLevel: 1,
    });
    expect(await db.select().from(bossTemplates)).toHaveLength(1);
    expect(await db.select().from(damageProfiles)).toHaveLength(1);
    expect(await db.select().from(donationDamageBands)).toHaveLength(1);
    expect(await db.select().from(channelPointDamageRules)).toHaveLength(1);
    expect(await db.select().from(subscriptionDamageRules)).toHaveLength(9);
    expect(await db.select().from(bossProgress)).toHaveLength(1);

    const nextBoss = await bosses.createBoss({
      streamerId,
      name: 'Ember Queen',
      baseMaximumHp: 12_000n,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 2_500 },
    });
    expect(
      (await bosses.listBosses(streamerId)).map((item) => item.id),
    ).toEqual([boss.id, nextBoss.id]);
    expect(
      (await db.select().from(bossTemplates)).map((item) => item.displayOrder),
    ).toEqual([0, 1]);
  });

  it('consumes OAuth state once and resolves a shared dashboard session', async () => {
    const streamerId = await bosses.upsertStreamer({
      twitchBroadcasterId: 'broadcaster-auth-test',
      twitchLogin: 'auth_test',
      twitchDisplayName: 'Auth Test',
      publicSlug: 'auth-test',
    });
    const now = '2026-09-19T16:00:00.000Z';
    await accountAccess.ensureMember(streamerId, now);
    await auth.createOAuthState({
      state: 'raw-state-secret',
      browserNonce: 'raw-browser-secret',
      returnTo: '/dashboard/bosses',
      expiresAt: '2026-09-19T16:10:00.000Z',
    });

    await expect(
      auth.consumeOAuthState({
        state: 'raw-state-secret',
        browserNonce: 'wrong-browser',
        now,
      }),
    ).resolves.toBeUndefined();
    await expect(
      auth.consumeOAuthState({
        state: 'raw-state-secret',
        browserNonce: 'raw-browser-secret',
        now,
      }),
    ).resolves.toEqual({
      provider: 'twitch',
      action: 'login',
      streamerId: null,
      codeVerifier: null,
      returnTo: '/dashboard/bosses',
    });
    await expect(
      auth.consumeOAuthState({
        state: 'raw-state-secret',
        browserNonce: 'raw-browser-secret',
        now,
      }),
    ).resolves.toBeUndefined();

    await auth.saveTwitchConnection({
      streamerId,
      accessTokenEncrypted: 'v1.key.encrypted-access.tag',
      refreshTokenEncrypted: 'v1.key.encrypted-refresh.tag',
      scopes: ['channel:manage:redemptions'],
      accessTokenExpiresAt: '2026-09-19T20:00:00.000Z',
      grantedAt: now,
    });
    await auth.createSession({
      sessionToken: 'raw-session-token',
      streamerId,
      expiresAt: '2026-10-19T16:00:00.000Z',
      now,
    });

    await expect(
      auth.getSession('raw-session-token', now),
    ).resolves.toMatchObject({
      streamerId,
      twitchBroadcasterId: 'broadcaster-auth-test',
      publicSlug: 'auth-test',
    });
    await expect(
      auth.getSession('wrong-session-token', now),
    ).resolves.toBeUndefined();
    await auth.deleteSession('raw-session-token');
    await expect(
      auth.getSession('raw-session-token', now),
    ).resolves.toBeUndefined();

    const refreshInput = {
      streamerId,
      now: '2026-09-19T16:05:00.000Z',
      staleBefore: '2026-09-19T16:04:00.000Z',
    };
    const [refreshA, refreshB] = await Promise.all([
      auth.claimTokenRefresh({ ...refreshInput, workerId: 'refresh-a' }),
      auth.claimTokenRefresh({ ...refreshInput, workerId: 'refresh-b' }),
    ]);
    const refreshWinner = refreshA === undefined ? 'refresh-b' : 'refresh-a';
    expect([refreshA, refreshB].filter(Boolean)).toHaveLength(1);
    await expect(
      auth.completeTokenRefresh({
        streamerId,
        workerId: refreshWinner,
        accessTokenEncrypted: 'v1.key.new-access.tag',
        refreshTokenEncrypted: 'v1.key.new-refresh.tag',
        scopes: ['channel:manage:redemptions'],
        accessTokenExpiresAt: '2026-09-19T21:00:00.000Z',
        refreshedAt: '2026-09-19T16:05:01.000Z',
      }),
    ).resolves.toBe(true);
    const [refreshed] = await db
      .select()
      .from(twitchConnections)
      .where(eq(twitchConnections.streamerId, streamerId));
    expect(refreshed).toMatchObject({
      accessTokenEncrypted: 'v1.key.new-access.tag',
      status: 'connected',
      refreshLockedAt: null,
      refreshLockedBy: null,
      version: 2n,
    });
  });

  it('leases each outbox event to one worker and supports retry backoff', async () => {
    const { streamerId } = await seedBoss();
    const eventId = randomUUID();
    await db.insert(outboxEvents).values({
      id: eventId,
      streamerId,
      aggregateType: 'battle',
      aggregateId: randomUUID(),
      aggregateVersion: 1n,
      eventType: 'battle.started.v1',
      schemaVersion: 1,
      payload: { battleId: 'test' },
      availableAt: '2026-09-19T16:00:00.000Z',
    });
    const claimInput = {
      now: '2026-09-19T17:00:00.000Z',
      staleBefore: '2026-09-19T16:59:00.000Z',
      limit: 10,
    };
    const [first, second] = await Promise.all([
      outbox.claimBatch({ ...claimInput, workerId: 'worker-a' }),
      outbox.claimBatch({ ...claimInput, workerId: 'worker-b' }),
    ]);
    const winner = first.length === 1 ? 'worker-a' : 'worker-b';
    expect(first.length + second.length).toBe(1);
    await expect(
      outbox.markPublished({
        eventId,
        workerId: 'not-the-owner',
        publishedAt: '2026-09-19T17:00:01.000Z',
      }),
    ).resolves.toBe(false);
    await expect(
      outbox.markPublished({
        eventId,
        workerId: winner,
        publishedAt: '2026-09-19T17:00:01.000Z',
      }),
    ).resolves.toBe(true);
    await expect(
      outbox.claimBatch({ ...claimInput, workerId: 'worker-c' }),
    ).resolves.toEqual([]);

    const retryEventId = randomUUID();
    await db.insert(outboxEvents).values({
      id: retryEventId,
      streamerId,
      aggregateType: 'battle',
      aggregateId: randomUUID(),
      aggregateVersion: 2n,
      eventType: 'battle.hit.v1',
      schemaVersion: 1,
      payload: { battleId: 'retry-test' },
      availableAt: '2026-09-19T16:00:00.000Z',
    });
    await outbox.claimBatch({ ...claimInput, workerId: 'worker-retry' });
    await outbox.releaseWithBackoff({
      eventId: retryEventId,
      workerId: 'worker-retry',
      availableAt: '2026-09-19T17:01:00.000Z',
      error: 'Redis unavailable',
    });
    await expect(
      outbox.claimBatch({ ...claimInput, workerId: 'worker-too-early' }),
    ).resolves.toEqual([]);
    await expect(
      outbox.claimBatch({
        workerId: 'worker-after-backoff',
        now: '2026-09-19T17:01:00.000Z',
        staleBefore: '2026-09-19T17:00:00.000Z',
        limit: 10,
      }),
    ).resolves.toHaveLength(1);
  });

  it('rotates, resolves, and revokes hashed overlay access keys', async () => {
    const { streamerId } = await seedBoss();
    const firstToken = 'first-plain-overlay-token';
    const secondToken = 'second-plain-overlay-token';

    await overlayKeys.rotate({
      streamerId,
      kind: 'boss-bar',
      token: firstToken,
      now: '2026-09-19T18:00:00.000Z',
    });
    await expect(
      overlayKeys.resolve({
        token: firstToken,
        kind: 'boss-bar',
        now: '2026-09-19T18:01:00.000Z',
      }),
    ).resolves.toMatchObject({ streamerId, kind: 'boss-bar' });

    await overlayKeys.rotate({
      streamerId,
      kind: 'boss-bar',
      token: secondToken,
      now: '2026-09-19T18:02:00.000Z',
    });
    await expect(
      overlayKeys.resolve({
        token: firstToken,
        kind: 'boss-bar',
        now: '2026-09-19T18:03:00.000Z',
      }),
    ).resolves.toBeUndefined();
    await expect(
      overlayKeys.resolve({
        token: secondToken,
        kind: 'leaderboard',
        now: '2026-09-19T18:03:00.000Z',
      }),
    ).resolves.toBeUndefined();
    await expect(
      overlayKeys.revoke({
        streamerId,
        kind: 'boss-bar',
        now: '2026-09-19T18:04:00.000Z',
      }),
    ).resolves.toBe(true);
    await expect(
      overlayKeys.resolve({
        token: secondToken,
        kind: 'boss-bar',
        now: '2026-09-19T18:05:00.000Z',
      }),
    ).resolves.toBeUndefined();

    const stored = await db
      .select({ tokenHash: overlayAccessKeys.tokenHash })
      .from(overlayAccessKeys);
    expect(stored).toHaveLength(2);
    expect(stored.map((row) => row.tokenHash)).not.toContain(firstToken);
    expect(stored.map((row) => row.tokenHash)).not.toContain(secondToken);
  });
});

async function synchronizeAndRefresh(battleId: string, synchronizedAt: string) {
  await db
    .update(managedChannelPointRewards)
    .set({
      twitchRewardId: 'reward-500',
      observedTitle: 'Hit boss: 100 damage',
      observedPrompt: 'Deal 60 damage.',
      observedCost: 500n,
      observedEnabled: true,
      syncStatus: 'synchronized',
      lastSynchronizedAt: synchronizedAt,
    })
    .where(eq(managedChannelPointRewards.desiredBattleId, battleId));
  await store.refreshActiveChannelPointRewards(battleId);
  const battle = await store.getBattle(battleId);
  if (battle === undefined) throw new Error('Battle was not found.');
  return battle;
}

async function seedBoss(): Promise<{
  streamerId: string;
  bossTemplateId: string;
}> {
  const streamerId = randomUUID();
  const damageProfileId = randomUUID();
  const bossTemplateId = randomUUID();

  await db.insert(streamers).values({
    id: streamerId,
    twitchBroadcasterId: `broadcaster-${streamerId}`,
    twitchLogin: `streamer-${streamerId}`,
    twitchDisplayName: 'Test Streamer',
    publicSlug: `streamer-${streamerId}`,
  });
  await db.insert(damageProfiles).values({
    id: damageProfileId,
    streamerId,
    name: 'Default',
    followDamage: 50n,
  });
  await db.insert(donationDamageBands).values({
    id: randomUUID(),
    damageProfileId,
    currency: 'RUB',
    minimumAmountMinor: 10_000n,
    damage: 100n,
  });
  await db.insert(channelPointDamageRules).values({
    id: randomUUID(),
    damageProfileId,
    twitchRewardId: 'reward-500',
    cost: 500n,
    damage: 60n,
    rewardSlot: 0,
    managedTitle: 'Hit boss: 100 damage',
    syncStatus: 'synced',
  });
  await db.insert(subscriptionDamageRules).values(
    (['tier1', 'tier2', 'tier3'] as const).map((tier, index) => ({
      damageProfileId,
      source: 'subscription',
      tier,
      damage: BigInt((index + 1) * 100),
    })),
  );
  await db.insert(bossTemplates).values({
    id: bossTemplateId,
    streamerId,
    name: 'Test boss',
    baseMaximumHp: 100n,
    progressionPolicy: storeProgressionPolicy({
      kind: 'linear',
      growthBasisPoints: 10_000,
    }),
    damageProfileId,
  });
  await db.insert(bossProgress).values({ bossTemplateId });

  return { streamerId, bossTemplateId };
}
