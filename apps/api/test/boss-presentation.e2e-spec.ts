import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  accountAccess,
  battles,
  bossProgress,
  bossTemplates,
  damageProfiles,
  hits,
  inboundEvents,
  streamerDamageProfiles,
  AuthStore,
  createDatabase,
  outboxEvents,
  streamers,
} from '@boss-battle/database';
import { and, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import { createClient } from 'redis';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { RealtimeSubscriberService } from '../src/realtime-subscriber.service.js';

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_presentation_realtime_test';

describe('saved boss presentation and remote tests (e2e)', () => {
  const ownerId = randomUUID();
  const memberId = randomUUID();
  const otherId = randomUUID();
  const ownerToken = randomUUID();
  const memberToken = randomUUID();
  const otherToken = randomUUID();
  const { client, db } = createDatabase(testDatabaseUrl);
  const auth = new AuthStore(db);
  const seededIds: string[] = [];
  const streamStart = `${Date.now()}-0`;
  let app: INestApplication;
  let socket: Socket | undefined;
  let bossId: string;
  let publisher:
    | { onModuleInit(): Promise<void>; onApplicationShutdown(): Promise<void> }
    | undefined;
  const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  // Separate stream storage from development; Pub/Sub is isolated by generated streamer IDs.
  redisUrl.pathname = '/15';
  const redis = createClient({
    url: redisUrl.toString(),
    socket: { reconnectStrategy: false },
  });
  redis.on('error', () => {});
  it('recovers missed moderation hides only for pending alerts on the source channel', async () => {
    const hiddenId = randomUUID();
    const visibleId = randomUUID();
    const otherHiddenId = randomUUID();
    const now = new Date().toISOString();
    await db.insert(outboxEvents).values(
      [
        { streamerId: ownerId, id: hiddenId },
        { streamerId: otherId, id: otherHiddenId },
      ].map(({ streamerId, id }) => ({
        id: randomUUID(),
        streamerId,
        aggregateType: 'moderation',
        aggregateId: id,
        aggregateVersion: 1n,
        eventType: 'overlay.alert.hidden.v1',
        schemaVersion: 1,
        payload: { eventIds: [id] },
        createdAt: now,
        publishedAt: now,
      })),
    );
    await db.insert(outboxEvents).values(
      [
        { streamerId: ownerId, id: hiddenId },
        { streamerId: ownerId, id: visibleId },
        { streamerId: otherId, id: otherHiddenId },
      ].map(({ streamerId, id }) => ({
        id,
        streamerId,
        aggregateType: 'battle',
        aggregateId: randomUUID(),
        aggregateVersion: 1n,
        eventType: 'battle.hit.v1',
        schemaVersion: 1,
        payload: {},
        createdAt: now,
        publishedAt: now,
      })),
    );
    const key = await request(app.getHttpServer())
      .post('/api/v1/overlay-keys/alerts/rotate')
      .set('Cookie', `bb_session=${ownerToken}`)
      .expect(201);
    const path = `/api/v1/overlay/${key.body.token}/alerts`;
    await request(app.getHttpServer())
      .get(path)
      .query({ pendingAlerts: [hiddenId, visibleId, otherHiddenId].join(',') })
      .expect(200)
      .expect(({ body }) => expect(body.hiddenAlertIds).toEqual([hiddenId]));
    await request(app.getHttpServer())
      .get(path)
      .query({ pendingAlerts: 'invalid' })
      .expect(400);
  });
  const appearance = {
    accentColor: '#35d998',
    soundVolumes: { spawn: 100, hit: 35, death: 0 },
    images: {},
    sounds: {},
    presentation: {
      visible: true,
      placement: 'left',
      eventOnly: true,
      eventDurationMs: 1500,
    },
    spriteLayers: [
      {
        id: 'main',
        kind: 'boss',
        radius: 25,
        borderWidth: 7.2,
        borderColor: '#abcdef',
        backgroundEnabled: true,
        backgroundColor: '#112233',
        gradientEnabled: true,
        gradientColor: '#985bff',
        gradientAngle: 45,
        shadowEnabled: true,
        shadowColor: '#000000',
        shadowX: 7.2,
        shadowY: 14.4,
        shadowBlur: 21.6,
        anchorX: 'center',
        anchorY: 'bottom',
        x: 10,
        y: 15,
        width: 65,
        height: 70,
        opacity: 0.75,
        rotation: 15,
        imageFit: 'cover',
        when: 'always',
      },
    ],
    hpBar: {
      mode: 'advanced',
      canvas: { aspectRatio: '16:9', safeArea: 0.05, shadowEnabled: false },
      layers: [
        {
          id: 'aura',
          type: 'effect',
          color: '#985bff',
          opacity: 0.5,
          zIndex: 0,
          width: 80,
          height: 30,
        },
        {
          id: 'dividers',
          type: 'dividers',
          x: 15,
          y: 40,
          width: 70,
          height: 10,
          count: 8,
          dividerWidth: 7.2,
          color: '#abcdef',
          opacity: 0.65,
          zIndex: 15,
        },
        {
          id: 'fill',
          type: 'fill',
          x: 15,
          y: 40,
          width: 70,
          height: 10,
          color: '#35d998',
          gradientEnabled: true,
          gradientColor: '#985bff',
          gradientAngle: 45,
          radius: 14.4,
          borderWidth: 7.2,
          borderColor: '#ffffff',
          shadowEnabled: false,
        },
        {
          id: 'trail',
          type: 'delayedFill',
          zIndex: 0,
          trailDelayMs: 600,
          trailDurationMs: 900,
          color: '#fbbf24',
          x: 15,
          y: 40,
          width: 70,
          height: 10,
        },
        {
          id: 'name',
          type: 'nameText',
          x: 50,
          y: 25,
          anchorX: 'center',
          anchorY: 'top',
          width: 70,
          height: 10,
          fontFamily: 'vcr',
          fontWeight: 700,
          textTemplate: '{name} · {percent}%',
          fontStyle: 'italic',
          textTransform: 'none',
          letterSpacing: 7.2,
          strokeWidth: 7.2,
          strokeColor: '#000000',
          shadowEnabled: true,
          shadowColor: '#123456',
          shadowX: 7.2,
          shadowY: 14.4,
          shadowBlur: 21.6,
        },
      ],
      animations: {
        criticalHit: {},
        heal: {},
        hit: { kind: 'flash', durationMs: 300 },
        death: { kind: 'fade', durationMs: 1200 },
      },
      accessibility: { highContrast: false, reducedMotionFallback: false },
    },
  };
  const input = {
    name: 'Layered boss',
    description: '',
    baseMaximumHp: '1000',
    progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
    appearance,
  };

  beforeAll(async () => {
    if (!new URL(testDatabaseUrl).pathname.endsWith('_test'))
      throw new Error('Use a dedicated _test database.');
    if (
      process.env.DATABASE_URL &&
      new URL(process.env.DATABASE_URL).toString() ===
        new URL(testDatabaseUrl).toString()
    )
      throw new Error('Test database must differ from development.');
    vi.stubEnv('DATABASE_URL', testDatabaseUrl);
    vi.stubEnv('REDIS_URL', redisUrl.toString());
    for (const [id, token, role] of [
      [ownerId, ownerToken, 'streamer'],
      [memberId, memberToken, 'member'],
      [otherId, otherToken, 'streamer'],
    ] as const) {
      await db.insert(streamers).values({ id, publicSlug: `boss-e2e-${id}` });
      seededIds.push(id);
      await db.insert(accountAccess).values({ streamerId: id, role });
      await auth.createSession({
        sessionToken: token,
        streamerId: id,
        now: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 300000).toISOString(),
      });
    }
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.listen(0, '127.0.0.1');
  }, 30000);

  afterAll(async () => {
    socket?.disconnect();
    if (publisher) await publisher.onApplicationShutdown();
    if (app) await app.close();
    try {
      if (redis.isOpen) {
        await redis.del(
          seededIds.map((id) => `boss-battle:alerts:replay:${id}`),
        );
        const entries = await redis.xRange(
          'boss-battle:events',
          streamStart,
          '+',
        );
        const ownedEntries = entries.filter((entry) =>
          seededIds.includes(entry.message.streamerId),
        );
        if (ownedEntries.length)
          await redis.xDel(
            'boss-battle:events',
            ownedEntries.map((entry) => entry.id),
          );
      }
      for (const id of seededIds) {
        const ownedBattles = db
          .select({ id: battles.id })
          .from(battles)
          .where(eq(battles.streamerId, id));
        await db.delete(hits).where(inArray(hits.battleId, ownedBattles));
        await db.delete(battles).where(eq(battles.streamerId, id));
        await db.delete(inboundEvents).where(eq(inboundEvents.streamerId, id));
        await db
          .delete(bossProgress)
          .where(
            inArray(
              bossProgress.bossTemplateId,
              db
                .select({ id: bossTemplates.id })
                .from(bossTemplates)
                .where(eq(bossTemplates.streamerId, id)),
            ),
          );
        await db.delete(bossTemplates).where(eq(bossTemplates.streamerId, id));
        await db
          .delete(streamerDamageProfiles)
          .where(eq(streamerDamageProfiles.streamerId, id));
        await db
          .delete(damageProfiles)
          .where(eq(damageProfiles.streamerId, id));
        await db.delete(streamers).where(eq(streamers.id, id));
      }
    } finally {
      if (redis.isOpen) await redis.close();
      await client.end();
      vi.unstubAllEnvs();
    }
  });

  it('requires an active alerts source credential and validates speech input', async () => {
    const http = app.getHttpServer();
    const path = '/api/v1/overlay/alerts/speech';
    const input = {
      text: 'Проверка оповещения',
      language: 'ru-RU',
      voice: 'female',
      speed: 'medium',
    };
    await request(http).post(path).send(input).expect(401);
    const sourceToken = async (kind: string): Promise<string> => {
      const key = await request(http)
        .post(`/api/v1/overlay-keys/${kind}/rotate`)
        .set('Cookie', `bb_session=${otherToken}`)
        .expect(201);
      const source = await request(http)
        .get(`/api/v1/overlay/${key.body.token}/${kind}`)
        .expect(200);
      return source.body.realtime.token;
    };
    await request(http)
      .post(path)
      .auth(await sourceToken('boss-bar'), { type: 'bearer' })
      .send(input)
      .expect(401);
    const token = await sourceToken('alerts');
    await request(http)
      .post(path)
      .auth(token, { type: 'bearer' })
      .send({ ...input, text: 'x'.repeat(601) })
      .expect(400);
    await request(http)
      .post('/api/v1/overlay-keys/alerts/revoke')
      .set('Cookie', `bb_session=${otherToken}`)
      .expect(201);
    await request(http)
      .post(path)
      .auth(token, { type: 'bearer' })
      .send(input)
      .expect(401);
  });

  it('keeps disconnected alert events in an ordered journal scoped to their channel', async () => {
    if (!redis.isOpen) await redis.connect();
    const hitId = randomUUID();
    const hideId = randomUUID();
    const foreignHitId = randomUUID();
    const now = new Date().toISOString();
    await db.insert(outboxEvents).values(
      [
        { id: hitId, streamerId: otherId, eventType: 'battle.hit.v1' },
        {
          id: hideId,
          streamerId: otherId,
          eventType: 'overlay.alert.hidden.v1',
        },
        { id: foreignHitId, streamerId: ownerId, eventType: 'battle.hit.v1' },
      ].map((event, index) => ({
        ...event,
        aggregateType: 'alert-replay-test',
        aggregateId: event.id,
        aggregateVersion: 1n,
        schemaVersion: 1,
        payload: index === 1 ? { eventIds: [hitId] } : {},
        createdAt: new Date(Date.parse(now) + index).toISOString(),
      })),
    );
    const workerPath = pathToFileURL(
      resolve(process.cwd(), '../worker/src/outbox-publisher.service.ts'),
    ).href;
    const worker = await import(workerPath);
    publisher = new worker.OutboxPublisherService();
    vi.stubEnv('NODE_ENV', 'development');
    try {
      await publisher!.onModuleInit();
    } finally {
      vi.stubEnv('NODE_ENV', 'test');
    }
    try {
      await vi.waitFor(async () => {
        const published = await db
          .select({ publishedAt: outboxEvents.publishedAt })
          .from(outboxEvents)
          .where(inArray(outboxEvents.id, [hitId, hideId, foreignHitId]));
        expect(published.every(({ publishedAt }) => publishedAt !== null)).toBe(
          true,
        );
      });
      const journalKey = `boss-battle:alerts:replay:${otherId}`;
      const entries = await redis.xRange(journalKey, '-', '+');
      expect(entries.map(({ message }) => JSON.parse(message.payload))).toEqual(
        [
          expect.objectContaining({ eventId: hitId, type: 'battle.hit.v1' }),
          expect.objectContaining({
            eventId: hideId,
            type: 'overlay.alert.hidden.v1',
            payload: { eventIds: [hitId] },
          }),
        ],
      );
      expect(await redis.ttl(journalKey)).toBeGreaterThan(0);
      const http = app.getHttpServer();
      const key = await request(http)
        .post('/api/v1/overlay-keys/alerts/rotate')
        .set('Cookie', `bb_session=${otherToken}`)
        .expect(201);
      const path = `/api/v1/overlay/${key.body.token}/alerts/replay`;
      await request(http)
        .get(path)
        .expect(200, { cursor: entries[1].id, events: [], hasMore: false });
      const resumed = await request(http)
        .get(path)
        .query({ after: entries[0].id })
        .expect(200)
        .expect('Cache-Control', 'no-store');
      expect(resumed.body).toEqual({
        cursor: entries[1].id,
        hasMore: false,
        events: [expect.objectContaining({ eventId: hideId })],
      });
      await request(http).get(path).query({ after: '$' }).expect(400);
      await request(http)
        .get('/api/v1/overlay/unknown-key/alerts/replay')
        .expect(404);
    } finally {
      await publisher!.onApplicationShutdown();
      publisher = undefined;
    }
  });

  it('round-trips styles, refreshes active snapshots, protects ownership and resets without changing HP', async () => {
    const http = app.getHttpServer();
    const cookie = `bb_session=${ownerToken}`;
    expect(
      (await request(http).post('/api/v1/bosses').send(input)).status,
    ).toBe(401);
    expect(
      (
        await request(http)
          .post('/api/v1/bosses')
          .set('Cookie', `bb_session=${memberToken}`)
          .send(input)
      ).status,
    ).toBe(403);
    const created = await request(http)
      .post('/api/v1/bosses')
      .set('Cookie', cookie)
      .send(input);
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    bossId = id;
    // Seed a partially depleted battle to detect accidental HP restoration.
    await db
      .update(battles)
      .set({ currentHp: 925n })
      .where(eq(battles.streamerId, ownerId));
    const read = await request(http)
      .get(`/api/v1/bosses/${id}`)
      .set('Cookie', cookie);
    expect(read.status).toBe(200);
    expect(read.body.appearance).toEqual(appearance);
    expect(
      (
        await request(http)
          .get(`/api/v1/bosses/${id}`)
          .set('Cookie', `bb_session=${otherToken}`)
      ).status,
    ).toBe(404);
    const key = await request(http)
      .post('/api/v1/overlay-keys/boss-bar/rotate')
      .set('Cookie', cookie);
    expect(key.status).toBe(201);
    const path = `/api/v1/overlay/${key.body.token}/boss-bar`;
    const initial = await request(http).get(path);
    expect(initial.status).toBe(200);
    expect(initial.body.snapshot.battle.boss.appearance).toEqual(appearance);
    const originalBattle = initial.body.snapshot.battle;
    expect(originalBattle.currentHp).toBe('925');
    const edited = {
      ...appearance,
      presentation: {
        ...appearance.presentation,
        visible: false,
        placement: 'right',
      },
    };
    const updated = await request(http)
      .patch(`/api/v1/bosses/${id}`)
      .set('Cookie', cookie)
      .send({
        ...input,
        baseMaximumHp: '2000',
        appearance: edited,
        expectedVersion: created.body.version,
      });
    expect(updated.status).toBe(200);
    const refreshed = await request(http).get(path);
    expect(refreshed.body.snapshot.battle.boss.appearance).toEqual(edited);
    for (const field of [
      'id',
      'currentHp',
      'maximumHp',
      'level',
      'version',
      'sequence',
    ])
      expect(refreshed.body.snapshot.battle[field]).toEqual(
        originalBattle[field],
      );
    const pending = await db
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.streamerId, ownerId),
          eq(outboxEvents.eventType, 'overlay.settings.updated.v1'),
        ),
      );
    expect(pending).toHaveLength(1);
    expect(pending[0]?.payload).toEqual({ kind: 'boss-bar' });
    expect(
      (
        await request(http)
          .patch(`/api/v1/bosses/${id}`)
          .set('Cookie', cookie)
          .send({ ...input, expectedVersion: created.body.version })
      ).status,
    ).toBe(409);
    const reset = { accentColor: '#112233', images: {}, sounds: {} };
    const cleared = await request(http)
      .patch(`/api/v1/bosses/${id}`)
      .set('Cookie', cookie)
      .send({
        ...input,
        appearance: reset,
        expectedVersion: updated.body.version,
      });
    expect(cleared.status).toBe(200);
    const final = await request(http).get(path);
    expect(final.body.snapshot.battle.boss.appearance).toEqual(reset);
    expect(final.body.snapshot.battle.currentHp).toBe(originalBattle.currentHp);
  });

  it('restores the depleted battle and saved appearance after the API is closed and recreated', async () => {
    const cookie = `bb_session=${ownerToken}`;
    const key = await request(app.getHttpServer())
      .post('/api/v1/overlay-keys/boss-bar/rotate')
      .set('Cookie', cookie)
      .expect(201);
    const path = `/api/v1/overlay/${key.body.token}/boss-bar`;
    const before = await request(app.getHttpServer()).get(path).expect(200);
    expect(before.body.snapshot.battle).toMatchObject({
      currentHp: '925',
      maximumHp: '1000',
      boss: { appearance: { accentColor: '#112233', images: {}, sounds: {} } },
    });
    await app.close();
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.listen(0, '127.0.0.1');
    const after = await request(app.getHttpServer()).get(path).expect(200);
    expect(after.body.snapshot.battle).toEqual(before.body.snapshot.battle);
    const editorRead = await request(app.getHttpServer())
      .get(`/api/v1/bosses/${bossId}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(editorRead.body.appearance).toEqual(
      before.body.snapshot.battle.boss.appearance,
    );
  }, 15000);

  it('delivers distinct hit/death tests to an authenticated overlay socket without applying damage', async () => {
    const http = app.getHttpServer();
    const cookie = `bb_session=${ownerToken}`;
    const key = await request(http)
      .post('/api/v1/overlay-keys/boss-bar/rotate')
      .set('Cookie', cookie);
    const bootstrap = await request(http).get(
      `/api/v1/overlay/${key.body.token}/boss-bar`,
    );
    const initial = bootstrap.body.snapshot.battle;
    expect(initial).not.toBeNull();
    socket = io(`${await app.getUrl()}/realtime`, {
      transports: ['websocket'],
      auth: { token: bootstrap.body.realtime.token },
      autoConnect: false,
      reconnection: false,
    });
    const snapshot = receive('battle.snapshot.v1');
    socket.connect();
    await snapshot;
    for (const [kind, preview] of [
      ['hit', undefined],
      ['death', undefined],
      ['hit', { maximumHp: '7777', level: 5 }],
      ['death', { maximumHp: '7777', level: 5 }],
    ] as const) {
      const payload = {
        kind,
        name: input.name,
        appearance,
        ...(preview ? { preview } : {}),
      };
      const received = receive('overlay.boss.test.v1');
      const response = await request(http)
        .post('/api/v1/overlay-keys/boss-bar/test')
        .set('Cookie', cookie)
        .send(payload);
      expect(response.status).toBe(201);
      expect(response.body.delivered).toBe(1);
      const event = await received;
      expect(event.payload).toEqual(payload);
    }
    const after = await request(http).get(
      `/api/v1/overlay/${key.body.token}/boss-bar`,
    );
    expect(after.body.snapshot.battle).toEqual(initial);
  }, 15000);

  it('publishes saved presentation through the real worker and Redis subscriber', async () => {
    // Refuse to drain unrelated fixtures from a shared test database.
    const unrelated = await db
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .where(
        and(
          isNull(outboxEvents.publishedAt),
          notInArray(outboxEvents.streamerId, seededIds),
        ),
      )
      .limit(1);
    expect(
      unrelated,
      'Unrelated pending test events must not be published',
    ).toHaveLength(0);
    if (!redis.isOpen) await redis.connect();
    const subscribed = receive('realtime.resync_required.v1');
    vi.stubEnv('NODE_ENV', 'development');
    try {
      app.get(RealtimeSubscriberService).onModuleInit();
    } finally {
      vi.stubEnv('NODE_ENV', 'test');
    }
    await subscribed;
    const http = app.getHttpServer();
    const cookie = `bb_session=${ownerToken}`;
    const existing = await request(http)
      .get(`/api/v1/bosses/${bossId}`)
      .set('Cookie', cookie);
    const previousEvents = await db
      .select({ id: outboxEvents.id })
      .from(outboxEvents)
      .where(eq(outboxEvents.streamerId, ownerId));
    const saved = await request(http)
      .patch(`/api/v1/bosses/${bossId}`)
      .set('Cookie', cookie)
      .send({
        ...input,
        expectedVersion: existing.body.version,
      });
    expect(saved.status).toBe(200);
    const pending = await db
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.streamerId, ownerId),
          eq(outboxEvents.eventType, 'overlay.settings.updated.v1'),
          isNull(outboxEvents.publishedAt),
        ),
      );
    const newEvents = pending.filter(
      (row) => !previousEvents.some((previous) => previous.id === row.id),
    );
    expect(newEvents).toHaveLength(1);
    const event = newEvents[0];
    expect(event).toBeDefined();
    const delivered = receive(
      'overlay.settings.updated.v1',
      (value) => value.eventId === event!.id,
    );
    // Runtime import keeps worker source outside the API's TypeScript build root.
    const workerPath = pathToFileURL(
      resolve(process.cwd(), '../worker/src/outbox-publisher.service.ts'),
    ).href;
    const worker = await import(workerPath);
    publisher = new worker.OutboxPublisherService();
    vi.stubEnv('NODE_ENV', 'development');
    try {
      await publisher!.onModuleInit();
    } finally {
      vi.stubEnv('NODE_ENV', 'test');
    }
    expect((await delivered).payload).toEqual({ kind: 'boss-bar' });
    const rotateTop = () =>
      request(http)
        .post('/api/v1/overlay-keys/leaderboard/rotate')
        .set('Cookie', cookie)
        .expect(201);
    const sourceUrl = await app.getUrl();
    const oldKey = await rotateTop();
    const bootstrapTop = (key: string) =>
      request(http).get(`/api/v1/overlay/${key}/leaderboard?widgetId=weekly`);
    const oldSource = await bootstrapTop(oldKey.body.token).expect(200);
    const topSocket = (token: string) =>
      io(`${sourceUrl}/realtime`, {
        transports: ['websocket'],
        auth: { token },
        autoConnect: false,
        reconnection: false,
      });
    const old = topSocket(oldSource.body.realtime.token);
    const replay = topSocket(oldSource.body.realtime.token);
    let fresh: Socket | undefined;
    try {
      const connected = new Promise<void>((resolve) =>
        old.once('battle.snapshot.v1', () => resolve()),
      );
      old.connect();
      await connected;
      const nextKey = await rotateTop();
      await vi.waitFor(() => expect(old.connected).toBe(false), {
        timeout: 5000,
      });
      await bootstrapTop(oldKey.body.token).expect(404);
      const rejected = new Promise<void>((resolve) =>
        replay.once('connection.error.v1', () => resolve()),
      );
      replay.connect();
      await rejected;
      const nextSource = await bootstrapTop(nextKey.body.token).expect(200);
      fresh = topSocket(nextSource.body.realtime.token);
      const ready = new Promise<void>((resolve) =>
        fresh!.once('battle.snapshot.v1', () => resolve()),
      );
      fresh.connect();
      await ready;
      await request(http)
        .post('/api/v1/overlay-keys/leaderboard/revoke')
        .set('Cookie', cookie)
        .expect(201);
      await vi.waitFor(() => expect(fresh!.connected).toBe(false), {
        timeout: 5000,
      });
      expect(socket?.connected).toBe(true);
    } finally {
      old.disconnect();
      replay.disconnect();
      fresh?.disconnect();
    }
    await publisher!.onApplicationShutdown();
    publisher = undefined;
    const [published] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.id, event!.id));
    expect(published?.publishedAt).not.toBeNull();
    expect(published?.attemptCount).toBe(1);
    expect(published?.lastError).toBeNull();
    const streamEntries = await redis.xRange(
      'boss-battle:events',
      streamStart,
      '+',
    );
    const stored = streamEntries.find(
      (entry) => entry.message.eventId === event!.id,
    );
    expect(stored).toBeDefined();
    expect(JSON.parse(stored!.message.payload)).toMatchObject({
      eventId: event!.id,
      streamerId: ownerId,
      type: 'overlay.settings.updated.v1',
      payload: { kind: 'boss-bar' },
    });
    const key = await request(http)
      .post('/api/v1/overlay-keys/boss-bar/rotate')
      .set('Cookie', cookie);
    const refreshed = await request(http).get(
      `/api/v1/overlay/${key.body.token}/boss-bar`,
    );
    expect(refreshed.body.snapshot.battle.boss.appearance).toEqual(appearance);
    expect(refreshed.body.snapshot.battle.currentHp).toBe('925');
  }, 20000);

  it('tests only the selected leaderboard widget in two sources without changing battle or saved settings', async () => {
    const http = app.getHttpServer();
    const cookie = `bb_session=${ownerToken}`;
    const settings = await request(http)
      .get('/api/v1/leaderboard-widget')
      .set('Cookie', cookie)
      .expect(200);
    const key = await request(http)
      .post('/api/v1/overlay-keys/leaderboard/rotate')
      .set('Cookie', cookie)
      .expect(201);
    const before = await request(http)
      .get(`/api/v1/overlay/${key.body.token}/leaderboard?widgetId=weekly`)
      .expect(200);
    const sources: Socket[] = [];
    const received: { source: number; payload: unknown }[] = [];
    try {
      for (const widgetId of ['weekly', 'weekly', 'lifetime']) {
        const bootstrap = await request(http)
          .get(
            `/api/v1/overlay/${key.body.token}/leaderboard?widgetId=${widgetId}`,
          )
          .expect(200);
        const source = io(`${await app.getUrl()}/realtime`, {
          transports: ['websocket'],
          auth: { token: bootstrap.body.realtime.token },
          autoConnect: false,
          reconnection: false,
        });
        const index = sources.length;
        sources.push(source);
        source.on('overlay.leaderboard.test.v1', (event) =>
          received.push({ source: index, payload: event.payload }),
        );
        const connected = new Promise<void>((resolve, reject) => {
          source.once('battle.snapshot.v1', () => resolve());
          source.once('connect_error', reject);
        });
        source.connect();
        await connected;
      }
      const path = '/api/v1/leaderboard-widget/weekly/test';
      await request(http)
        .post(path)
        .send({ version: settings.body.version })
        .expect(401);
      await request(http)
        .post(path)
        .set('Cookie', `bb_session=${memberToken}`)
        .send({ version: settings.body.version })
        .expect(403);
      await request(http)
        .post('/api/v1/leaderboard-widget/missing/test')
        .set('Cookie', cookie)
        .send({ version: settings.body.version })
        .expect(404);
      await request(http)
        .post(path)
        .set('Cookie', cookie)
        .send({ version: '999' })
        .expect(409);
      const result = await request(http)
        .post(path)
        .set('Cookie', cookie)
        .send({ version: settings.body.version })
        .expect(201);
      expect(result.body.delivered).toBe(2);
      await vi.waitFor(() => expect(received).toHaveLength(2));
      expect(received.map((item) => item.source).sort((a, b) => a - b)).toEqual(
        [0, 1],
      );
      expect(received[0]?.payload).toMatchObject({
        widgetId: 'weekly',
        durationMs: 10000,
        entries: [
          { rank: 1, displayName: 'TEST_RAIDER_1', effectiveDamage: '25000' },
          { rank: 2 },
          { rank: 3 },
          { rank: 4 },
          { rank: 5 },
        ],
      });
      const after = await request(http)
        .get(`/api/v1/overlay/${key.body.token}/leaderboard?widgetId=weekly`)
        .expect(200);
      expect(after.body.snapshot.battle).toEqual(before.body.snapshot.battle);
      expect(after.body.snapshot.leaderboard).toEqual(
        before.body.snapshot.leaderboard,
      );
      const saved = await request(http)
        .get('/api/v1/leaderboard-widget')
        .set('Cookie', cookie)
        .expect(200);
      expect(saved.body).toEqual(settings.body);
    } finally {
      for (const source of sources) source.disconnect();
    }
  }, 30000);

  it('persists complete leaderboard presentation and notifies the connected source', async () => {
    const http = app.getHttpServer();
    const cookie = `bb_session=${ownerToken}`;
    const settings = await request(http)
      .get('/api/v1/leaderboard-widget')
      .set('Cookie', cookie)
      .expect(200);
    const key = await request(http)
      .post('/api/v1/overlay-keys/leaderboard/rotate')
      .set('Cookie', cookie)
      .expect(201);
    const path = `/api/v1/overlay/${key.body.token}/leaderboard?widgetId=weekly`;
    const before = await request(http).get(path).expect(200);
    const source = io(`${await app.getUrl()}/realtime`, {
      transports: ['websocket'],
      auth: { token: before.body.realtime.token },
      autoConnect: false,
      reconnection: false,
    });
    try {
      const connected = new Promise<void>((resolve, reject) => {
        source.once('battle.snapshot.v1', () => resolve());
        source.once('connect_error', reject);
      });
      source.connect();
      await connected;
      const updates: { payload: { version: string } }[] = [];
      source.on('overlay.settings.updated.v1', (event) => updates.push(event));
      const document = structuredClone(settings.body.document);
      const weekly = document.widgets.find(
        (widget: { id: string }) => widget.id === 'weekly',
      );
      Object.assign(weekly.style, {
        showTitle: false,
        textStrokeColor: '#123456',
        textStrokeWidth: 12,
        textShadowColor: '#abcdef',
        textShadowBlur: 0,
        backgroundColor: '#123456',
        backgroundOpacity: 0,
        borderColor: '#234567',
        titleColor: '#345678',
        playerColor: '#456789',
        damageColor: '#567890',
        accentColor: '#678901',
        font: 'system',
        titleSize: 80,
        rowSize: 60,
        rowGap: 40,
      });
      weekly.display = { mode: 'credits', durationSeconds: 12 };
      weekly.layers = [
        {
          id: 'caption',
          name: 'Caption',
          kind: 'text',
          visible: true,
          placement: 'front',
          x: 10,
          y: 20,
          width: 70,
          height: 30,
          opacity: 65,
          rotation: -15,
          text: 'Right aligned\nSecond line',
          color: '#abcdef',
          fontSize: 48,
          align: 'right',
        },
      ];
      const saved = await request(http)
        .put('/api/v1/leaderboard-widget')
        .set('Cookie', cookie)
        .send({ version: settings.body.version, document })
        .expect(200);
      await vi.waitFor(() => expect(updates).toHaveLength(1));
      expect(updates[0]?.payload.version).toBe(saved.body.version);
      const reread = await request(http)
        .get('/api/v1/leaderboard-widget')
        .set('Cookie', cookie)
        .expect(200);
      expect(reread.body.document).toEqual(document);
      const refreshed = await request(http).get(path).expect(200);
      expect(refreshed.body.leaderboardWidget).toEqual({
        ...weekly,
        version: saved.body.version,
      });
      expect(refreshed.body.snapshot.battle).toEqual(
        before.body.snapshot.battle,
      );
      expect(refreshed.body.snapshot.leaderboard).toEqual(
        before.body.snapshot.leaderboard,
      );
      const lifetime = await request(http)
        .get(`/api/v1/overlay/${key.body.token}/leaderboard?widgetId=lifetime`)
        .expect(200);
      expect(lifetime.body.leaderboardWidget.style).toEqual(
        settings.body.document.widgets.find(
          (widget: { id: string }) => widget.id === 'lifetime',
        ).style,
      );

      const remainingWidgets = document.widgets.filter(
        (widget: { id: string }) => widget.id !== 'weekly',
      );
      const deletion = await request(http)
        .put('/api/v1/leaderboard-widget')
        .set('Cookie', cookie)
        .send({
          version: saved.body.version,
          document: { ...document, widgets: remainingWidgets },
        })
        .expect(200);
      await vi.waitFor(() => expect(updates).toHaveLength(2));
      expect(updates[1]?.payload.version).toBe(deletion.body.version);
      await request(http).get(path).expect(404);
      const remainingSource = await request(http)
        .get(`/api/v1/overlay/${key.body.token}/leaderboard?widgetId=lifetime`)
        .expect(200);
      expect(remainingSource.body.leaderboardWidget).toEqual({
        ...lifetime.body.leaderboardWidget,
        version: deletion.body.version,
      });
    } finally {
      source.disconnect();
    }
  }, 30000);

  it('round-trips alert layouts and sends OBS tests only to the selected group', async () => {
    const http = app.getHttpServer();
    const cookie = `bb_session=${ownerToken}`;
    const path = '/api/v1/alert-widget';
    const settings = await request(http)
      .get(path)
      .set('Cookie', cookie)
      .expect(200);
    const base = settings.body.document;
    const layouts = [
      'image-top',
      'image-bottom',
      'image-left',
      'image-right',
      'image-background',
    ];
    const variations = layouts.map((layout, index) => ({
      id: `variation-${index}`,
      name: layout,
      source: 'donation',
      enabled: index !== 1,
      minimumAmount: index * 100,
      minimumCurrency: 'RUB',
      document: { ...base, card: { ...base.card, layout } },
    }));
    const document = {
      ...base,
      groups: [
        { id: 'first', name: 'First', variations: variations.slice(0, 3) },
        { id: 'second', name: 'Second', variations: variations.slice(3) },
      ],
    };
    const update = { version: settings.body.version, document };
    const saved = await request(http)
      .put(path)
      .set('Cookie', cookie)
      .send(update)
      .expect(200);
    await request(http)
      .put(path)
      .set('Cookie', cookie)
      .send(update)
      .expect(409);
    const persisted = await request(http)
      .get(path)
      .set('Cookie', cookie)
      .expect(200);
    expect(persisted.body.document).toEqual(document);
    const key = await request(http)
      .post('/api/v1/overlay-keys/alerts/rotate')
      .set('Cookie', cookie)
      .expect(201);
    const source = await request(http)
      .get(`/api/v1/overlay/${key.body.token}/alerts`)
      .expect(200);
    expect(source.body.alertWidget).toEqual({
      document,
      version: saved.body.version,
    });
    const sourcePath = `/api/v1/overlay/${key.body.token}/alerts`;
    await request(http).get(`${sourcePath}?group=missing`).expect(404);
    const socketOrigin = `${await app.getUrl()}/realtime`;
    const clients: Socket[] = [];
    const received: { sourceId: string; groupId: string }[] = [];
    try {
      for (const sourceId of ['default', 'first', 'second']) {
        const bootstrap =
          sourceId === 'default'
            ? source
            : await request(http)
                .get(`${sourcePath}?group=${sourceId}`)
                .expect(200);
        const client = io(socketOrigin, {
          transports: ['websocket'],
          auth: { token: bootstrap.body.realtime.token },
          autoConnect: false,
          reconnection: false,
        });
        clients.push(client);
        client.on('overlay.alert.test.v1', (event) =>
          received.push({ sourceId, groupId: event.payload.hit.groupId }),
        );
        const connected = new Promise<void>((resolve, reject) => {
          client.once('battle.snapshot.v1', () => resolve());
          client.once('connect_error', reject);
        });
        client.connect();
        await connected;
      }
      const testPath = '/api/v1/overlay-keys/alerts/test';
      for (const [target, status] of [
        [{ variationId: 'variation-0' }, 400],
        [{ groupId: 'missing' }, 404],
        [{ groupId: 'first', variationId: 'variation-4' }, 404],
        [{ groupId: 'first', variationId: 'variation-1' }, 409],
      ] as const) {
        await request(http)
          .post(testPath)
          .set('Cookie', cookie)
          .send({ source: 'donation', ...target })
          .expect(status);
      }
      expect(received).toEqual([]);
      for (const [groupId, variationId, count] of [
        ['second', 'variation-4', 1],
        ['first', 'variation-0', 2],
      ] as const) {
        const sent = await request(http)
          .post(testPath)
          .set('Cookie', cookie)
          .send({ source: 'donation', groupId, variationId })
          .expect(201);
        expect(sent.body.delivered).toBe(count);
      }
      await vi.waitFor(() => expect(received).toHaveLength(3));
      expect(received).toEqual(
        expect.arrayContaining([
          { sourceId: 'default', groupId: 'first' },
          { sourceId: 'first', groupId: 'first' },
          { sourceId: 'second', groupId: 'second' },
        ]),
      );
      const replica = (
        await Test.createTestingModule({ imports: [AppModule] }).compile()
      ).createNestApplication();
      let remote: Socket | undefined;
      try {
        await replica.listen(0, '127.0.0.1');
        remote = io(`${await replica.getUrl()}/realtime`, {
          transports: ['websocket'],
          auth: { token: source.body.realtime.token },
          autoConnect: false,
          reconnection: false,
        });
        const connected = new Promise<void>((resolve, reject) => {
          remote!.once('battle.snapshot.v1', () => resolve());
          remote!.once('connect_error', reject);
        });
        remote.connect();
        await connected;
        const subscribed = new Promise<void>((resolve) =>
          remote!.once('realtime.resync_required.v1', () => resolve()),
        );
        vi.stubEnv('NODE_ENV', 'development');
        try {
          replica.get(RealtimeSubscriberService).onModuleInit();
        } finally {
          vi.stubEnv('NODE_ENV', 'test');
        }
        await subscribed;
        const deliveredToReplica: unknown[] = [];
        const version = (BigInt(saved.body.version) + 1n).toString();
        remote.on('overlay.settings.updated.v1', (event) => {
          if (
            event.aggregateType === 'alert-widget' &&
            event.aggregateVersion === version
          )
            deliveredToReplica.push(event.payload);
        });
        await request(http)
          .put(path)
          .set('Cookie', cookie)
          .send({
            version: saved.body.version,
            document: { ...document, groups: [document.groups[1]] },
          })
          .expect(200);
        const unrelated = await db
          .select({ id: outboxEvents.id })
          .from(outboxEvents)
          .where(
            and(
              isNull(outboxEvents.publishedAt),
              notInArray(outboxEvents.streamerId, seededIds),
            ),
          )
          .limit(1);
        expect(unrelated, 'Unrelated pending test events').toHaveLength(0);
        const workerPath = pathToFileURL(
          resolve(process.cwd(), '../worker/src/outbox-publisher.service.ts'),
        ).href;
        const worker = await import(workerPath);
        publisher = new worker.OutboxPublisherService();
        vi.stubEnv('NODE_ENV', 'development');
        try {
          await publisher!.onModuleInit();
        } finally {
          vi.stubEnv('NODE_ENV', 'test');
        }
        await vi.waitFor(
          () =>
            expect(deliveredToReplica).toEqual([{ kind: 'alerts', version }]),
          { timeout: 5000 },
        );
        const replicaHttp = replica.getHttpServer();
        await request(replicaHttp).get(`${sourcePath}?group=first`).expect(404);
        const surviving = await request(replicaHttp)
          .get(sourcePath)
          .expect(200);
        expect(surviving.body.alertWidget.document.groups).toEqual([
          document.groups[1],
        ]);
      } finally {
        remote?.disconnect();
        if (publisher) await publisher.onApplicationShutdown();
        publisher = undefined;
        await replica.close();
      }
    } finally {
      for (const client of clients) client.disconnect();
    }
  }, 30000);

  it('restores missed weekly damage exactly once after the source disconnects', async () => {
    const http = app.getHttpServer();
    const cookie = `bb_session=${otherToken}`;
    await request(http)
      .post('/api/v1/bosses')
      .set('Cookie', cookie)
      .send(input)
      .expect(201);
    const key = await request(http)
      .post('/api/v1/overlay-keys/leaderboard/rotate')
      .set('Cookie', cookie)
      .expect(201);
    const path = `/api/v1/overlay/${key.body.token}/leaderboard?widgetId=weekly`;
    const initial = await request(http).get(path).expect(200);
    const battleId = initial.body.snapshot.battle.id;
    const source = io(`${await app.getUrl()}/realtime`, {
      transports: ['websocket'],
      auth: { token: initial.body.realtime.token },
      autoConnect: false,
      reconnection: false,
    });
    type RankingSnapshot = {
      battle: { currentHp: string };
      leaderboard: { entries: unknown[] };
    };
    function connectWithSnapshot() {
      const snapshot = new Promise<RankingSnapshot>((resolve) =>
        source.once('battle.snapshot.v1', resolve),
      );
      source.connect();
      return snapshot;
    }
    try {
      expect((await connectWithSnapshot()).leaderboard.entries).toEqual([]);
      source.disconnect();
      const hit = (
        viewer: string,
        damage: string,
        providerEventId = randomUUID(),
      ) =>
        request(http)
          .post(`/api/v1/dev/battles/${battleId}/hits`)
          .send({
            twitchUserId: viewer,
            displayName: viewer,
            providerEventId,
            attemptedDamage: damage,
            occurredAt: new Date().toISOString(),
            source: 'channel_points',
          })
          .expect(201);
      const eventId = randomUUID();
      await hit('Alpha', '125', eventId);
      await hit('Beta', '200');
      await hit('Alpha', '100');
      expect((await hit('Alpha', '125', eventId)).body.kind).toBe('duplicate');
      const fresh = await request(http).get(path).expect(200);
      source.auth = { token: fresh.body.realtime.token };
      const restored = await connectWithSnapshot();
      expect(restored.battle.currentHp).toBe('575');
      expect(restored.leaderboard.entries).toHaveLength(2);
      expect(restored.leaderboard.entries).toMatchObject([
        { rank: 1, displayName: 'Alpha', effectiveDamage: '225', hitCount: 2 },
        { rank: 2, displayName: 'Beta', effectiveDamage: '200', hitCount: 1 },
      ]);
      expect(restored.leaderboard).toEqual(fresh.body.snapshot.leaderboard);
    } finally {
      source.disconnect();
    }
  }, 15000);

  function receive(
    eventName: string,
    matches: (event: { eventId?: string; payload: unknown }) => boolean = () =>
      true,
  ): Promise<{ payload: unknown }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket?.off(eventName, handler);
        reject(new Error(`No ${eventName} received`));
      }, 5000);
      const handler = (event: { eventId?: string; payload: unknown }) => {
        if (!matches(event)) return;
        socket?.off(eventName, handler);
        clearTimeout(timer);
        resolve(event);
      };
      socket!.on(eventName, handler);
    });
  }
});
