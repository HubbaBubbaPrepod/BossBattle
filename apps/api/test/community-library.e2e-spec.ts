import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AuthStore,
  accountAccess,
  communityBosses,
  battles,
  bossProgress,
  bossTemplates,
  damageProfiles,
  streamerDamageProfiles,
  serviceCommunityBossAudit,
  createDatabase,
  streamers,
} from '@boss-battle/database';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_library_acceptance_test';

describe('community library permissions and publication (e2e)', () => {
  const { client, db } = createDatabase(databaseUrl);
  const actors = {
    author: { id: randomUUID(), token: randomUUID(), role: 'member' },
    stranger: { id: randomUUID(), token: randomUUID(), role: 'member' },
    content: { id: randomUUID(), token: randomUUID(), role: 'member' },
    operator: { id: randomUUID(), token: randomUUID(), role: 'operator' },
    importer: { id: randomUUID(), token: randomUUID(), role: 'streamer' },
  } as const;
  const input = {
    name: 'Library acceptance boss',
    description: 'Author-owned draft',
    baseMaximumHp: '5000',
    progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
    appearance: {
      accentColor: '#35d998',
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
        canvas: { aspectRatio: '16:9', safeArea: 0.05 },
        layers: [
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
        ],
        animations: {
          criticalHit: {},
          heal: {},
          hit: { kind: 'flash', durationMs: 300 },
          death: { kind: 'fade', durationMs: 1200 },
        },
        accessibility: { highContrast: false, reducedMotionFallback: false },
      },
    },
  };
  let app: INestApplication;
  const cookie = (actor: keyof typeof actors) =>
    `bb_session=${actors[actor].token}`;
  beforeAll(async () => {
    if (
      !new URL(databaseUrl).pathname.endsWith('_test') ||
      databaseUrl === process.env.DATABASE_URL
    )
      throw new Error('Use a separate _test database.');
    vi.stubEnv('DATABASE_URL', databaseUrl);
    const auth = new AuthStore(db);
    for (const [name, actor] of Object.entries(actors)) {
      await db
        .insert(streamers)
        .values({ id: actor.id, publicSlug: `library-${actor.id}` });
      await db.insert(accountAccess).values({
        streamerId: actor.id,
        role: actor.role,
        ...(name === 'content' ? { serviceStaffRole: 'content' } : {}),
      });
      await auth.createSession({
        sessionToken: actor.token,
        streamerId: actor.id,
        now: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 300000).toISOString(),
      });
    }
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
  }, 30000);
  afterAll(async () => {
    await app?.close();
    const ids = Object.values(actors).map((actor) => actor.id);
    await db
      .delete(serviceCommunityBossAudit)
      .where(inArray(serviceCommunityBossAudit.actorAccountId, ids));
    await db
      .delete(communityBosses)
      .where(inArray(communityBosses.authorStreamerId, ids));
    await db.delete(battles).where(inArray(battles.streamerId, ids));
    await db
      .delete(bossProgress)
      .where(
        inArray(
          bossProgress.bossTemplateId,
          db
            .select({ id: bossTemplates.id })
            .from(bossTemplates)
            .where(inArray(bossTemplates.streamerId, ids)),
        ),
      );
    await db
      .delete(bossTemplates)
      .where(inArray(bossTemplates.streamerId, ids));
    await db
      .delete(streamerDamageProfiles)
      .where(inArray(streamerDamageProfiles.streamerId, ids));
    await db
      .delete(damageProfiles)
      .where(inArray(damageProfiles.streamerId, ids));
    await db.delete(streamers).where(inArray(streamers.id, ids));
    await client.end();
    vi.unstubAllEnvs();
  });

  async function pendingDraft() {
    const created = await request(app.getHttpServer())
      .post('/api/v1/community-bosses')
      .set('Cookie', cookie('author'))
      .send(input)
      .expect(201);
    return request(app.getHttpServer())
      .post(`/api/v1/community-bosses/${created.body.id}/submit`)
      .set('Cookie', cookie('author'))
      .send({ expectedVersion: created.body.version })
      .expect(201);
  }

  it('keeps an imported personal boss independent of the published original and preserves battle HP on editing', async () => {
    const http = app.getHttpServer();
    const pending = await pendingDraft();
    await request(http)
      .post(`/api/v1/operator/community-bosses/${pending.body.id}/moderate`)
      .set('Cookie', cookie('content'))
      .send({ decision: 'approve', expectedVersion: pending.body.version })
      .expect(201);
    const original = await request(http)
      .get(`/api/v1/community-bosses/${pending.body.id}`)
      .set('Cookie', cookie('importer'))
      .expect(200);
    expect(original.body.permissions.canImport).toBe(true);
    const { name, description, baseMaximumHp, progressionPolicy, appearance } =
      original.body;
    const copiedInput = {
      name,
      description,
      baseMaximumHp,
      progressionPolicy,
      appearance,
    };
    const copy = await request(http)
      .post('/api/v1/bosses')
      .set('Cookie', cookie('importer'))
      .send(copiedInput)
      .expect(201);
    expect(copy.body.id).not.toBe(original.body.id);
    const initialCopy = await request(http)
      .get(`/api/v1/bosses/${copy.body.id}`)
      .set('Cookie', cookie('importer'))
      .expect(200);
    expect(initialCopy.body).toMatchObject({ ...input, version: '1' });
    await db
      .update(battles)
      .set({ currentHp: 4321n })
      .where(eq(battles.streamerId, actors.importer.id));
    const before = await db
      .select()
      .from(battles)
      .where(eq(battles.streamerId, actors.importer.id));
    const edited = await request(http)
      .patch(`/api/v1/bosses/${copy.body.id}`)
      .set('Cookie', cookie('importer'))
      .send({
        ...copiedInput,
        name: 'Personal revision',
        appearance: { ...appearance, accentColor: '#985bff' },
        expectedVersion: copy.body.version,
      })
      .expect(200);
    expect(edited.body).toMatchObject({
      name: 'Personal revision',
      version: '2',
      appearance: { accentColor: '#985bff' },
    });
    const reread = await request(http)
      .get(`/api/v1/community-bosses/${original.body.id}`)
      .set('Cookie', cookie('importer'))
      .expect(200);
    expect(reread.body).toEqual(original.body);
    const storedCopy = await request(http)
      .get(`/api/v1/bosses/${copy.body.id}`)
      .set('Cookie', cookie('importer'))
      .expect(200);
    expect(storedCopy.body).toEqual(edited.body);
    const after = await db
      .select()
      .from(battles)
      .where(eq(battles.streamerId, actors.importer.id));
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({
      id: before[0]?.id,
      currentHp: 4321n,
      maximumHp: 5000n,
    });
    await request(http)
      .get(`/api/v1/bosses/${copy.body.id}`)
      .set('Cookie', cookie('author'))
      .expect(403);
    await request(http)
      .get(`/api/v1/bosses/${copy.body.id}`)
      .set('Cookie', cookie('operator'))
      .expect(404);
  });

  it('lets current content staff review and publish a member submission', async () => {
    const pending = await pendingDraft();
    const id = pending.body.id as string;
    const queue = await request(app.getHttpServer())
      .get('/api/v1/operator/community-bosses')
      .set('Cookie', cookie('content'))
      .expect(200);
    expect(queue.body.items.map((item: { id: string }) => item.id)).toContain(
      id,
    );
    await request(app.getHttpServer())
      .get(`/api/v1/community-bosses/${id}`)
      .expect(401);
    await request(app.getHttpServer())
      .get(`/api/v1/community-bosses/${id}`)
      .set('Cookie', cookie('stranger'))
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/community-bosses/${id}`)
      .set('Cookie', cookie('stranger'))
      .send({ ...input, expectedVersion: pending.body.version })
      .expect(404);
    const review = await request(app.getHttpServer())
      .get(`/api/v1/community-bosses/${id}`)
      .set('Cookie', cookie('content'))
      .expect(200);
    expect(review.body.permissions.canModerate).toBe(true);
    const approved = await request(app.getHttpServer())
      .post(`/api/v1/operator/community-bosses/${id}/moderate`)
      .set('Cookie', cookie('content'))
      .send({ decision: 'approve', expectedVersion: pending.body.version })
      .expect(201);
    expect(approved.body).toMatchObject({
      status: 'approved',
      authorStreamerId: actors.author.id,
    });
    const publicRead = await request(app.getHttpServer())
      .get(`/api/v1/community-bosses/${id}`)
      .set('Cookie', cookie('stranger'))
      .expect(200);
    expect(publicRead.body.appearance).toEqual(input.appearance);
  });

  it('denies legacy operator privileges and revoked content access', async () => {
    const pending = await pendingDraft();
    const path = `/api/v1/operator/community-bosses/${pending.body.id}/moderate`;
    const decision = {
      decision: 'approve',
      expectedVersion: pending.body.version,
    };
    await request(app.getHttpServer())
      .get('/api/v1/operator/community-bosses')
      .set('Cookie', cookie('operator'))
      .expect(403);
    await request(app.getHttpServer())
      .post(path)
      .set('Cookie', cookie('operator'))
      .send(decision)
      .expect(403);
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, actors.content.id));
    try {
      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', cookie('content'))
        .send(decision)
        .expect(403);
      const current = await request(app.getHttpServer())
        .get(`/api/v1/community-bosses/${pending.body.id}`)
        .set('Cookie', cookie('author'))
        .expect(200);
      expect(current.body).toMatchObject({
        status: 'pending',
        version: pending.body.version,
      });
    } finally {
      await db
        .update(accountAccess)
        .set({ serviceStaffRole: 'content' })
        .where(eq(accountAccess.streamerId, actors.content.id));
    }
  });

  it('returns a rejection to the author and publishes only the resubmitted revision', async () => {
    const http = app.getHttpServer();
    const pending = await pendingDraft();
    const path = `/api/v1/community-bosses/${pending.body.id}`;
    const reviewPath = `/api/v1/operator/community-bosses/${pending.body.id}/moderate`;
    await request(http)
      .post(reviewPath)
      .set('Cookie', cookie('author'))
      .send({ decision: 'approve', expectedVersion: pending.body.version })
      .expect(403);
    await request(http)
      .post(reviewPath)
      .set('Cookie', cookie('content'))
      .send({ decision: 'reject', expectedVersion: pending.body.version })
      .expect(400);
    const rejected = await request(http)
      .post(reviewPath)
      .set('Cookie', cookie('content'))
      .send({
        decision: 'reject',
        note: 'Уточните описание',
        expectedVersion: pending.body.version,
      })
      .expect(201);
    expect(rejected.body).toMatchObject({
      status: 'rejected',
      moderationNote: 'Уточните описание',
    });
    await request(http).get(path).set('Cookie', cookie('stranger')).expect(404);
    await request(http)
      .patch(path)
      .set('Cookie', cookie('author'))
      .send({ ...input, expectedVersion: pending.body.version })
      .expect(409);
    const revised = await request(http)
      .patch(path)
      .set('Cookie', cookie('author'))
      .send({
        ...input,
        description: 'Revised description',
        expectedVersion: rejected.body.version,
      })
      .expect(200);
    expect(revised.body).toMatchObject({
      status: 'draft',
      moderationNote: null,
    });
    const resubmitted = await request(http)
      .post(`${path}/submit`)
      .set('Cookie', cookie('author'))
      .send({ expectedVersion: revised.body.version })
      .expect(201);
    const approved = await request(http)
      .post(reviewPath)
      .set('Cookie', cookie('content'))
      .send({ decision: 'approve', expectedVersion: resubmitted.body.version })
      .expect(201);
    expect(approved.body).toMatchObject({
      status: 'approved',
      description: 'Revised description',
      version: '6',
    });
    const catalog = await request(http)
      .get('/api/v1/community-bosses?search=Revised')
      .set('Cookie', cookie('stranger'))
      .expect(200);
    expect(catalog.body.items.map((item: { id: string }) => item.id)).toContain(
      pending.body.id,
    );
    const historyPath = `/api/v1/admin/community-bosses/${pending.body.id}/history`;
    await request(http).get(historyPath).expect(401);
    for (const actor of ['author', 'stranger', 'operator'] as const)
      await request(http)
        .get(historyPath)
        .set('Cookie', cookie(actor))
        .expect(403);
    const history = await request(http)
      .get(historyPath)
      .set('Cookie', cookie('content'))
      .expect(200);
    expect(history.headers['cache-control']).toBe('no-store');
    expect(history.body.items).toMatchObject([
      {
        decision: 'approve',
        previousVersion: '5',
        nextVersion: '6',
        actorAccountId: actors.content.id,
        authorAccountId: actors.author.id,
        note: null,
        submission: {
          description: 'Revised description',
          baseMaximumHp: '5000',
        },
      },
      {
        decision: 'reject',
        previousVersion: '2',
        nextVersion: '3',
        note: 'Уточните описание',
        submission: { description: 'Author-owned draft' },
      },
    ]);
    expect(history.body.nextCursor).toBeNull();
    await request(http)
      .get(`${historyPath}?cursor=invalid`)
      .set('Cookie', cookie('content'))
      .expect(400);
  });
});
