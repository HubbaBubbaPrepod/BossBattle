import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { DatabaseService } from './database.service.js';

describe('session HTTP reads and logout', () => {
  let app: INestApplication;
  const sessions = new Map<string, { streamerId: string }>();
  const getSession = vi.fn(async (token: string) => sessions.get(token));
  const deleteSession = vi.fn(async (token: string) => {
    sessions.delete(token);
  });

  beforeEach(async () => {
    vi.stubEnv('WEB_ORIGIN', 'https://app.boss-battle.test/');
    vi.stubEnv('NODE_ENV', 'production');
    sessions.clear();
    sessions.set('test-session', { streamerId: 'test-account' });
    sessions.set('other-session', { streamerId: 'test-account' });
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        AuthService,
        {
          provide: DatabaseService,
          useValue: { authStore: { getSession, deleteSession } },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useLogger(false);
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  it('reads without caching, logs out and refuses reuse of the same session', async () => {
    const before = await request(app.getHttpServer())
      .get('/api/v1/session')
      .set('Cookie', 'bb_session=test-session');
    expect(before.status).toBe(200);
    expect(before.headers['cache-control']).toBe('no-store');
    expect(before.body).toEqual({ streamerId: 'test-account' });

    const logout = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Origin', 'https://app.boss-battle.test')
      .set('Cookie', 'bb_session=test-session');
    expect(logout.status).toBe(204);
    expect(logout.text).toBe('');
    expect(logout.headers['cache-control']).toBe('no-store');
    expect(logout.headers['set-cookie']).toEqual([
      expect.stringMatching(
        /^bb_session=; Path=\/; Expires=.*; HttpOnly; Secure; SameSite=Lax$/,
      ),
    ]);
    expect(deleteSession).toHaveBeenCalledExactlyOnceWith('test-session');
    const after = await request(app.getHttpServer())
      .get('/api/v1/session')
      .set('Cookie', 'bb_session=test-session');
    expect(after.status).toBe(401);
    expect(after.body.code).toBe('not_authenticated');
    expect(after.headers['cache-control']).toBe('no-store');
    // Logout is this session, not every login on every device.
    expect(sessions.has('other-session')).toBe(true);
  });

  it.each([
    undefined,
    'null',
    'https://attacker.test',
    'https://app.boss-battle.test.attacker.test',
    'http://app.boss-battle.test',
    'https://app.boss-battle.test:444',
    'https://app.boss-battle.test/',
    'https://app.boss-battle.test, https://attacker.test',
  ])(
    'rejects untrusted origin %s before any session deletion',
    async (origin) => {
      const call = request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', 'bb_session=test-session');
      if (origin !== undefined) call.set('Origin', origin);
      const response = await call;
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('origin_not_allowed');
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(deleteSession).not.toHaveBeenCalled();
      expect(sessions.has('test-session')).toBe(true);
    },
  );

  it('supports the default local web origin and idempotent anonymous logout', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    delete process.env.WEB_ORIGIN;
    const response = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Origin', 'http://localhost:3000');
    expect(response.status).toBe(204);
    expect(deleteSession).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toEqual([
      expect.stringMatching(
        /^bb_session=; Path=\/; Expires=.*; HttpOnly; SameSite=Lax$/,
      ),
    ]);
  });

  it('does not clear the cookie or return success when session deletion fails', async () => {
    deleteSession.mockRejectedValueOnce(new Error('private database error'));
    const response = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Origin', 'https://app.boss-battle.test')
      .set('Cookie', 'bb_session=test-session');
    expect(response.status).toBe(500);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).not.toContain('private database error');
    expect(sessions.has('test-session')).toBe(true);
  });
});
