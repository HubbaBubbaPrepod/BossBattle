import 'reflect-metadata';
import { UnauthorizedException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ServiceCommunityBossAccessError } from '@boss-battle/database';
import type { ServiceStaffRole } from '@boss-battle/domain';
import { AuthService } from './auth.service.js';
import { DatabaseService } from './database.service.js';
import { DashboardSessionGuard, ServiceStaffGuard } from './session-auth.js';
import { ServiceCommunityBossesController } from './service-community-bosses.controller.js';

describe('service content queue HTTP', () => {
  let app: INestApplication;
  const grants = new Map<string, ServiceStaffRole>();
  const list = vi.fn();
  const id = '00000000-0000-4000-8000-000000000001';
  const before = { submittedAt: '2026-10-11T00:00:00.000Z', id };
  const cursor = Buffer.from(JSON.stringify(before)).toString('base64url');
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ServiceCommunityBossesController],
      providers: [
        DashboardSessionGuard,
        ServiceStaffGuard,
        {
          provide: DatabaseService,
          useValue: {
            communityBossStore: { listServicePending: list },
            accountAccessStore: {
              getServiceStaffRole: (id: string) => grants.get(id),
            },
          },
        },
        {
          provide: AuthService,
          useValue: {
            getSession: (token?: string) => {
              if (!token) throw new UnauthorizedException();
              return {
                streamerId: token,
                accessRole: token === 'operator' ? 'operator' : 'member',
              };
            },
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    grants.clear();
    list.mockReset().mockResolvedValue({ items: [], nextCursor: null });
  });
  it.each(['owner', 'content'] as const)(
    'allows %s, serializes exact HP/version and uses session actor',
    async (role) => {
      grants.set('actor', role);
      list.mockResolvedValue({
        items: [
          { id, baseMaximumHp: 9007199254740993n, version: 9007199254740994n },
        ],
        nextCursor: before,
      });
      const response = await request(app.getHttpServer())
        .get(
          `/api/v1/admin/community-bosses?cursor=${cursor}&actorAccountId=forged`,
        )
        .set('Cookie', 'bb_session=actor')
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.items[0].baseMaximumHp).toBe('9007199254740993');
      expect(response.body.items[0].version).toBe('9007199254740994');
      expect(response.body.nextCursor).toBe(cursor);
      expect(list).toHaveBeenCalledWith({ actorAccountId: 'actor', before });
    },
  );
  it.each(['support', 'analyst', 'operator', 'streamer', 'member'])(
    'denies %s without calling the queue',
    async (role) => {
      if (role === 'support' || role === 'analyst') grants.set(role, role);
      await request(app.getHttpServer())
        .get('/api/v1/admin/community-bosses')
        .set('Cookie', `bb_session=${role}`)
        .expect(403);
      expect(list).not.toHaveBeenCalled();
    },
  );
  it('denies anonymous access', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/community-bosses')
      .expect(401);
    expect(list).not.toHaveBeenCalled();
  });
  it('preserves PostgreSQL cursor microseconds and normalizes display timestamps', async () => {
    grants.set('actor', 'content');
    const native = { ...before, submittedAt: '2026-10-11 00:00:00.123456+00' };
    const nativeCursor = Buffer.from(JSON.stringify(native)).toString(
      'base64url',
    );
    list.mockResolvedValue({
      items: [
        {
          id,
          baseMaximumHp: 100n,
          version: 1n,
          submittedAt: native.submittedAt,
        },
      ],
      nextCursor: native,
    });
    const response = await request(app.getHttpServer())
      .get(`/api/v1/admin/community-bosses?cursor=${nativeCursor}`)
      .set('Cookie', 'bb_session=actor')
      .expect(200);
    expect(list).toHaveBeenCalledWith({
      actorAccountId: 'actor',
      before: native,
    });
    expect(response.body.nextCursor).toBe(nativeCursor);
    expect(response.body.items[0].submittedAt).toBe('2026-10-11T00:00:00.123Z');
  });
  it('rechecks a removed grant and maps transactional revocation to 403', async () => {
    grants.set('actor', 'content');
    list.mockRejectedValueOnce(new ServiceCommunityBossAccessError());
    await request(app.getHttpServer())
      .get('/api/v1/admin/community-bosses')
      .set('Cookie', 'bb_session=actor')
      .expect(403);
    grants.delete('actor');
    list.mockClear();
    await request(app.getHttpServer())
      .get('/api/v1/admin/community-bosses')
      .set('Cookie', 'bb_session=actor')
      .expect(403);
    expect(list).not.toHaveBeenCalled();
  });
  it.each([
    '',
    '!',
    'a'.repeat(513),
    Buffer.from('null').toString('base64url'),
    Buffer.from(JSON.stringify({ ...before, id: 'invalid' })).toString(
      'base64url',
    ),
    Buffer.from(
      JSON.stringify({ ...before, submittedAt: 'not a date' }),
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({ ...before, submittedAt: '2026-02-30T00:00:00Z' }),
    ).toString('base64url'),
    Buffer.from(
      JSON.stringify({ ...before, submittedAt: '2026-10-11T24:00:00Z' }),
    ).toString('base64url'),
    Buffer.from(JSON.stringify({ ...before, actor: 'forged' })).toString(
      'base64url',
    ),
    `${cursor}&cursor=${cursor}`,
  ])('rejects malformed/repeated cursor %s', async (value) => {
    grants.set('actor', 'content');
    await request(app.getHttpServer())
      .get(`/api/v1/admin/community-bosses?cursor=${value}`)
      .set('Cookie', 'bb_session=actor')
      .expect(400);
    expect(list).not.toHaveBeenCalled();
  });
});
