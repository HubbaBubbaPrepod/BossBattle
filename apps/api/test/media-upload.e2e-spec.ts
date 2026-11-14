import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  accountAccess,
  AuthStore,
  createDatabase,
  MediaAssetStore,
  streamers,
  battles,
  bossProgress,
  bossTemplates,
  damageProfiles,
  streamerDamageProfiles,
} from '@boss-battle/database';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { eq, inArray } from 'drizzle-orm';
import { createClient } from 'redis';
import request from 'supertest';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
const testBucket = 'boss-battle-media-e2e';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/BWsAAAAASUVORK5CYII=',
  'base64',
);

describe('media upload (e2e)', () => {
  const streamerId = randomUUID();
  const sessionToken = randomUUID();
  const bossStreamerId = randomUUID();
  const bossSessionToken = randomUUID();
  const assetIds: string[] = [];
  const quotaDays = new Set<string>();
  const { client, db } = createDatabase(testDatabaseUrl);
  const assets = new MediaAssetStore(db);
  const auth = new AuthStore(db);
  let app: INestApplication;

  beforeAll(async () => {
    if (!new URL(testDatabaseUrl).pathname.endsWith('_test'))
      throw new Error('Use a dedicated _test database.');
    const originalDatabaseUrl = process.env.DATABASE_URL;
    if (
      originalDatabaseUrl !== undefined &&
      new URL(originalDatabaseUrl).toString() ===
        new URL(testDatabaseUrl).toString()
    ) {
      throw new Error(
        'Test database must differ from the development database.',
      );
    }
    vi.stubEnv('DATABASE_URL', testDatabaseUrl);
    vi.stubEnv('S3_BUCKET', testBucket);
    await db.insert(streamers).values({
      id: streamerId,
      publicSlug: `media-e2e-${streamerId}`,
    });
    await db.insert(accountAccess).values({ streamerId, role: 'member' });
    await auth.createSession({
      sessionToken,
      streamerId,
      now: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    await db.insert(streamers).values({
      id: bossStreamerId,
      publicSlug: `media-boss-${bossStreamerId}`,
    });
    await db
      .insert(accountAccess)
      .values({ streamerId: bossStreamerId, role: 'streamer' });
    await auth.createSession({
      sessionToken: bossSessionToken,
      streamerId: bossStreamerId,
      now: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    app = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    if (app) await app.close();
    const storage = new S3Client({
      endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
      region: process.env.S3_REGION ?? 'us-east-1',
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY ?? 'boss_battle',
        secretAccessKey: process.env.S3_SECRET_KEY ?? 'boss_battle_dev_secret',
      },
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    });
    try {
      for (const assetId of assetIds) {
        await storage.send(
          new DeleteObjectCommand({ Bucket: testBucket, Key: assetId }),
        );
      }
    } finally {
      storage.destroy();
      const ids = [streamerId, bossStreamerId];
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
      if (quotaDays.size > 0) {
        const redis = createClient({
          url: process.env.REDIS_URL ?? 'redis://localhost:6379',
        });
        await redis.connect();
        try {
          for (const day of quotaDays) {
            for (const id of ids)
              await redis.del(`boss-battle:media-upload-quota:v1:${id}:${day}`);
          }
        } finally {
          await redis.quit();
        }
      }
      vi.unstubAllEnvs();
    }
  });

  it('preserves uploaded state images and sounds through saving, OBS bootstrap and remote hit/death tests', async () => {
    const http = app.getHttpServer();
    const cookie = `bb_session=${bossSessionToken}`;
    const gif = Buffer.from(
      'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      'base64',
    );
    // A decodable 100 ms PCM WAV, rather than a header-only signature fixture.
    const wav = Buffer.alloc(44 + 800, 128);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(8000, 28);
    wav.writeUInt16LE(1, 32);
    wav.writeUInt16LE(8, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(800, 40);
    async function upload(
      bytes: Buffer,
      filename: string,
      contentType: string,
    ) {
      quotaDays.add(new Date().toISOString().slice(0, 10));
      const result = await request(http)
        .post('/api/v1/boss-media')
        .set('Cookie', cookie)
        .attach('file', bytes, { filename, contentType })
        .expect(201);
      assetIds.push(result.body.assetId);
      const served = await request(http).get(result.body.url).expect(200);
      expect(served.body).toEqual(bytes);
      expect(served.headers['cache-control']).toContain('immutable');
      return result.body.url as string;
    }
    const idle = await upload(png, 'idle.png', 'image/png');
    const hit = await upload(gif, 'hit.gif', 'image/gif');
    const death = await upload(png, 'death.png', 'image/png');
    const sound = await upload(wav, 'reaction.wav', 'audio/x-wav');
    const appearance = {
      accentColor: '#35d998',
      images: { idle, hit, death },
      sounds: { spawn: sound, hit: sound, death: sound },
    };
    const created = await request(http)
      .post('/api/v1/bosses')
      .set('Cookie', cookie)
      .send({
        name: 'Media lifecycle boss',
        description: '',
        baseMaximumHp: '5000',
        progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
        appearance,
      })
      .expect(201);
    const reread = await request(http)
      .get(`/api/v1/bosses/${created.body.id}`)
      .set('Cookie', cookie)
      .expect(200);
    expect(reread.body.appearance).toEqual(appearance);
    const key = await request(http)
      .post('/api/v1/overlay-keys/boss-bar/rotate')
      .set('Cookie', cookie)
      .expect(201);
    const overlayPath = `/api/v1/overlay/${key.body.token}/boss-bar`;
    const bootstrap = await request(http).get(overlayPath).expect(200);
    expect(bootstrap.body.snapshot.battle.boss.appearance).toEqual(appearance);
    let socket: Socket | undefined;
    function receive(name: string) {
      return new Promise<{ payload: unknown }>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Missing ${name}`)),
          3000,
        );
        socket!.once(name, (value) => {
          clearTimeout(timer);
          resolve(value);
        });
      });
    }
    try {
      socket = io(`${await app.getUrl()}/realtime`, {
        transports: ['websocket'],
        auth: { token: bootstrap.body.realtime.token },
        autoConnect: false,
        reconnection: false,
      });
      const connected = receive('battle.snapshot.v1');
      socket.connect();
      await connected;
      for (const kind of ['hit', 'death']) {
        const incoming = receive('overlay.boss.test.v1');
        const sent = await request(http)
          .post('/api/v1/overlay-keys/boss-bar/test')
          .set('Cookie', cookie)
          .send({ kind, name: 'Media lifecycle boss', appearance })
          .expect(201);
        expect(sent.body.delivered).toBe(1);
        expect((await incoming).payload).toEqual({
          kind,
          name: 'Media lifecycle boss',
          appearance,
        });
      }
      const after = await request(http).get(overlayPath).expect(200);
      expect(after.body.snapshot.battle).toEqual(
        bootstrap.body.snapshot.battle,
      );
    } finally {
      socket?.disconnect();
    }
  }, 15000);

  it('checks access, persists ownership and serves the uploaded bytes', async () => {
    const cookie = `bb_session=${sessionToken}`;
    quotaDays.add(new Date().toISOString().slice(0, 10));
    const uploaded = await request(app.getHttpServer())
      .post('/api/v1/boss-media')
      .set('Cookie', cookie)
      .attach('file', png, { filename: 'boss.png', contentType: 'image/png' });
    expect(uploaded.status).toBe(201);
    assetIds.push(uploaded.body.assetId);
    expect(uploaded.body).toMatchObject({
      contentType: 'image/png',
      size: png.length,
    });
    expect(await assets.listOwned(streamerId)).toMatchObject([
      { assetId: uploaded.body.assetId, sizeBytes: String(png.length) },
    ]);

    const publicFile = await request(app.getHttpServer()).get(
      uploaded.body.url,
    );
    expect(publicFile.status).toBe(200);
    expect(publicFile.headers['content-type']).toMatch(/^image\/png/);
    expect(publicFile.headers['x-content-type-options']).toBe('nosniff');
    expect(publicFile.body).toEqual(png);

    const mismatched = await request(app.getHttpServer())
      .post('/api/v1/boss-media')
      .set('Cookie', cookie)
      .attach('file', png, { filename: 'fake.jpg', contentType: 'image/jpeg' });
    expect(mismatched.status).toBe(400);
    expect(await assets.listOwned(streamerId)).toHaveLength(1);

    const streamerOnly = await request(app.getHttpServer())
      .post('/api/v1/streamer-page/media')
      .set('Cookie', cookie)
      .attach('file', png, { filename: 'page.png', contentType: 'image/png' });
    expect(streamerOnly.status).toBe(403);

    await db
      .update(accountAccess)
      .set({ role: 'streamer' })
      .where(eq(accountAccess.streamerId, streamerId));
    quotaDays.add(new Date().toISOString().slice(0, 10));
    const pageUpload = await request(app.getHttpServer())
      .post('/api/v1/streamer-page/media')
      .set('Cookie', cookie)
      .attach('file', png, { filename: 'page.png', contentType: 'image/png' });
    expect(pageUpload.status).toBe(201);
    assetIds.push(pageUpload.body.assetId);
    expect(await assets.listOwned(streamerId)).toHaveLength(2);
  });
});
