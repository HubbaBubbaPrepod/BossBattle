import 'reflect-metadata';
import {
  Controller,
  Get,
  UnauthorizedException,
  UseGuards,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ServiceStaffRole } from '@boss-battle/domain';
import {
  ServiceStaffChangeError,
  ServiceReportAccessError,
  ServiceUserAccessError,
  ServiceUserStatusError,
  ServiceInviteError,
} from '@boss-battle/database';
import { AuthService } from './auth.service.js';
import { DatabaseService } from './database.service.js';
import {
  DashboardSessionGuard,
  RequireServiceStaffPermission,
  ServiceStaffGuard,
} from './session-auth.js';
import { ServiceStaffController } from './service-staff.controller.js';
import { ServiceReportsController } from './service-reports.controller.js';

@Controller('test/admin/reports')
@UseGuards(DashboardSessionGuard, ServiceStaffGuard)
class ReportTestController {
  @Get()
  @RequireServiceStaffPermission('reports:read')
  get() {
    return { report: true };
  }
}
@Controller('test/admin/unscoped')
@UseGuards(DashboardSessionGuard, ServiceStaffGuard)
class UnscopedTestController {
  @Get()
  get() {
    return { shouldNotBeVisible: true };
  }
}

describe('service staff HTTP authorization', () => {
  let app: INestApplication;
  const grants = new Map<string, ServiceStaffRole>();
  const searchUsers = vi
    .fn()
    .mockResolvedValue({ items: [], nextCursor: null });
  const overview = vi.fn().mockResolvedValue({
    daily: [],
    financials: { mode: 'disabled', moneyMovementEnabled: false },
  });
  const getRole = vi.fn(async (id: string) => grants.get(id));
  const listInvites = vi
    .fn()
    .mockResolvedValue({ items: [], nextCursor: null });
  const targetId = '00000000-0000-4000-8000-000000000001';
  const listInviteAudit = vi
    .fn()
    .mockResolvedValue({ items: [], nextCursor: null });
  const createInvite = vi.fn().mockResolvedValue({
    id: targetId,
    code: 'BB-DEMO-ONLY',
    createdAt: '2026-10-10T00:00:00Z',
    expiresAt: '2026-10-17T00:00:00Z',
  });
  const revokeInvite = vi.fn().mockResolvedValue({
    id: targetId,
    revokedAt: '2026-10-10T00:00:00Z',
    changed: true,
  });
  const getUserStatus = vi.fn().mockResolvedValue({
    accountId: targetId,
    displayName: 'Account',
    publicSlug: 'account',
    accountStatus: 'active',
    version: 0n,
  });
  const changeUserStatus = vi
    .fn()
    .mockResolvedValue({ status: 'suspended', version: 1n, changed: true });
  const listStatusAudit = vi.fn().mockResolvedValue({
    items: [
      {
        id: targetId,
        actorAccountId: targetId,
        targetAccountId: targetId,
        previousStatus: 'active',
        nextStatus: 'suspended',
        previousVersion: 9007199254740993n,
        nextVersion: 9007199254740994n,
        reason: 'verified report',
        createdAt: '2026-10-10T00:00:00Z',
      },
    ],
    nextCursor: targetId,
  });
  const listAudit = vi.fn().mockResolvedValue({
    items: [
      {
        id: targetId,
        actorAccountId: 'owner',
        targetAccountId: targetId,
        previousRole: null,
        nextRole: 'support',
        previousVersion: 0n,
        nextVersion: 1n,
        reason: 'onboarding',
        createdAt: '2026-10-03T09:00:00Z',
      },
    ],
    nextCursor: null,
  });
  const changeRole = vi
    .fn()
    .mockResolvedValue({ role: 'support', version: 1n, changed: true });
  const getAccount = vi.fn().mockResolvedValue({
    accountId: targetId,
    displayName: 'Account',
    publicSlug: 'account',
    accountStatus: 'active',
    role: null,
    version: 0n,
  });
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        ServiceStaffController,
        ServiceReportsController,
        ReportTestController,
        UnscopedTestController,
      ],
      providers: [
        DashboardSessionGuard,
        ServiceStaffGuard,
        {
          provide: DatabaseService,
          useValue: {
            serviceReportStore: { overview },
            accountAccessStore: {
              getServiceStaffRole: getRole,
              listServiceInvites: listInvites,
              listServiceInviteAudit: listInviteAudit,
              createServiceInvite: createInvite,
              revokeServiceInvite: revokeInvite,
              changeServiceStaffRole: changeRole,
              getServiceStaffAccount: getAccount,
              listServiceStaffAudit: listAudit,
              searchServiceUsers: searchUsers,
              getServiceUserStatus: getUserStatus,
              changeServiceUserStatus: changeUserStatus,
              listServiceUserStatusAudit: listStatusAudit,
            },
          },
        },
        {
          provide: AuthService,
          useValue: {
            getSession: (token: string | undefined) => {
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
  it('creates and revokes using session actor, exact origin, explicit confirmation and trimmed reason', async () => {
    grants.set('invite-mutator', 'owner');
    createInvite.mockClear();
    revokeInvite.mockClear();
    const created = await request(app.getHttpServer())
      .post('/api/v1/admin/invites')
      .set('Cookie', 'bb_session=invite-mutator')
      .set('Origin', 'http://localhost:3000')
      .send({
        confirmed: true,
        reason: '  beta  ',
        lifetimeDays: 7,
        actorAccountId: 'forged',
        code: 'forged',
      })
      .expect(201);
    expect(created.headers['cache-control']).toBe('no-store');
    expect(created.body.code).toBe('BB-DEMO-ONLY');
    expect(createInvite).toHaveBeenCalledWith({
      actorAccountId: 'invite-mutator',
      reason: 'beta',
      lifetimeDays: 7,
    });
    const revoked = await request(app.getHttpServer())
      .post(`/api/v1/admin/invites/${targetId}/revoke`)
      .set('Cookie', 'bb_session=invite-mutator')
      .set('Origin', 'http://localhost:3000')
      .send({ confirmed: true, reason: '  cancel  ', actorAccountId: 'forged' })
      .expect(201);
    expect(revoked.headers['cache-control']).toBe('no-store');
    expect(revoked.body.code).toBeUndefined();
    expect(revokeInvite).toHaveBeenCalledWith({
      actorAccountId: 'invite-mutator',
      inviteId: targetId,
      reason: 'cancel',
    });
  });
  it.each(['support', 'content', 'analyst', 'member', 'operator'])(
    'denies invite mutations for %s',
    async (role) => {
      if (role === 'support' || role === 'content' || role === 'analyst')
        grants.set(`invite-write-${role}`, role);
      createInvite.mockClear();
      revokeInvite.mockClear();
      for (const path of [
        '/api/v1/admin/invites',
        `/api/v1/admin/invites/${targetId}/revoke`,
      ])
        await request(app.getHttpServer())
          .post(path)
          .set('Cookie', `bb_session=invite-write-${role}`)
          .set('Origin', 'http://localhost:3000')
          .send({ confirmed: true, reason: 'beta', lifetimeDays: 7 })
          .expect(403);
      expect(createInvite).not.toHaveBeenCalled();
      expect(revokeInvite).not.toHaveBeenCalled();
    },
  );
  it.each([undefined, 'null', 'https://evil.example'])(
    'rejects mutation origin %s',
    async (origin) => {
      grants.set('invite-origin', 'owner');
      createInvite.mockClear();
      revokeInvite.mockClear();
      for (const path of [
        '/api/v1/admin/invites',
        `/api/v1/admin/invites/${targetId}/revoke`,
      ]) {
        const call = request(app.getHttpServer())
          .post(path)
          .set('Cookie', 'bb_session=invite-origin');
        if (origin !== undefined) call.set('Origin', origin);
        await call
          .send({ confirmed: true, reason: 'beta', lifetimeDays: 7 })
          .expect(403);
      }
      expect(createInvite).not.toHaveBeenCalled();
      expect(revokeInvite).not.toHaveBeenCalled();
    },
  );
  it.each([
    {},
    [],
    { confirmed: false, reason: 'beta', lifetimeDays: 7 },
    { confirmed: true, reason: '' },
    { confirmed: true, reason: 'x'.repeat(1001) },
  ])('rejects malformed invite mutation body %j', async (body) => {
    grants.set('invite-body', 'owner');
    createInvite.mockClear();
    revokeInvite.mockClear();
    for (const path of [
      '/api/v1/admin/invites',
      `/api/v1/admin/invites/${targetId}/revoke`,
    ])
      await request(app.getHttpServer())
        .post(path)
        .set('Cookie', 'bb_session=invite-body')
        .set('Origin', 'http://localhost:3000')
        .send(body)
        .expect(400);
    expect(createInvite).not.toHaveBeenCalled();
    expect(revokeInvite).not.toHaveBeenCalled();
  });
  it.each([0, 366, 1.5, '7', null])(
    'rejects invalid invite lifetime %j',
    async (lifetimeDays) => {
      grants.set('invite-lifetime', 'owner');
      createInvite.mockClear();
      await request(app.getHttpServer())
        .post('/api/v1/admin/invites')
        .set('Cookie', 'bb_session=invite-lifetime')
        .set('Origin', 'http://localhost:3000')
        .send({ confirmed: true, reason: 'beta', lifetimeDays })
        .expect(400);
      expect(createInvite).not.toHaveBeenCalled();
    },
  );
  it.each([
    ['invite_owner_required', 403],
    ['invite_not_found', 404],
    ['invite_already_redeemed', 409],
    ['invite_expired', 409],
  ] as const)('maps invite mutation error %s', async (code, status) => {
    grants.set('invite-error', 'owner');
    revokeInvite.mockRejectedValueOnce(new ServiceInviteError(code));
    const response = await request(app.getHttpServer())
      .post(`/api/v1/admin/invites/${targetId}/revoke`)
      .set('Cookie', 'bb_session=invite-error')
      .set('Origin', 'http://localhost:3000')
      .send({ confirmed: true, reason: 'cancel' })
      .expect(status);
    expect(response.body.code).toBe(code);
  });
  it('denies anonymous mutations and malformed target IDs without touching storage', async () => {
    createInvite.mockClear();
    revokeInvite.mockClear();
    await request(app.getHttpServer())
      .post('/api/v1/admin/invites')
      .send({ confirmed: true, reason: 'beta', lifetimeDays: 7 })
      .expect(401);
    grants.set('invite-target', 'owner');
    await request(app.getHttpServer())
      .post('/api/v1/admin/invites/bad/revoke')
      .set('Cookie', 'bb_session=invite-target')
      .set('Origin', 'http://localhost:3000')
      .send({ confirmed: true, reason: 'cancel' })
      .expect(400);
    expect(createInvite).not.toHaveBeenCalled();
    expect(revokeInvite).not.toHaveBeenCalled();
  });
  it('lists invitation metadata with session-derived owner and no-store', async () => {
    grants.set('invite-owner', 'owner');
    listInvites.mockClear();
    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/invites?actorAccountId=forged')
      .set('Cookie', 'bb_session=invite-owner')
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(listInvites).toHaveBeenCalledWith({
      actorAccountId: 'invite-owner',
    });
    await request(app.getHttpServer())
      .get(`/api/v1/admin/invites?after=${targetId}`)
      .set('Cookie', 'bb_session=invite-owner')
      .expect(200);
    expect(listInvites).toHaveBeenLastCalledWith({
      actorAccountId: 'invite-owner',
      after: targetId,
    });
  });
  it.each(['support', 'content', 'analyst', 'operator', 'member'])(
    'denies invitation listing to %s',
    async (role) => {
      if (role === 'support' || role === 'content' || role === 'analyst')
        grants.set(`invite-${role}`, role);
      listInvites.mockClear();
      await request(app.getHttpServer())
        .get('/api/v1/admin/invites')
        .set('Cookie', `bb_session=invite-${role}`)
        .expect(403);
      expect(listInvites).not.toHaveBeenCalled();
    },
  );
  it('rejects anonymous, invalid/duplicate cursor and revoked store access', async () => {
    grants.set('invite-query', 'owner');
    listInvites.mockClear();
    await request(app.getHttpServer()).get('/api/v1/admin/invites').expect(401);
    for (const query of ['after=bad', `after=${targetId}&after=${targetId}`])
      await request(app.getHttpServer())
        .get(`/api/v1/admin/invites?${query}`)
        .set('Cookie', 'bb_session=invite-query')
        .expect(400);
    expect(listInvites).not.toHaveBeenCalled();
    listInvites.mockRejectedValueOnce(
      new ServiceUserStatusError('user_owner_required'),
    );
    await request(app.getHttpServer())
      .get('/api/v1/admin/invites')
      .set('Cookie', 'bb_session=invite-query')
      .expect(403);
  });

  it('reads invite audit with session identity, defaults, filter and no-store', async () => {
    grants.set('invite-audit-owner', 'owner');
    listInviteAudit.mockClear();
    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/invite-audit?actorAccountId=forged')
      .set('Cookie', 'bb_session=invite-audit-owner')
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(listInviteAudit).toHaveBeenLastCalledWith({
      actorAccountId: 'invite-audit-owner',
      limit: 25,
    });
    await request(app.getHttpServer())
      .get(
        `/api/v1/admin/invite-audit?limit=100&before=${targetId}&inviteId=${targetId}`,
      )
      .set('Cookie', 'bb_session=invite-audit-owner')
      .expect(200);
    expect(listInviteAudit).toHaveBeenLastCalledWith({
      actorAccountId: 'invite-audit-owner',
      limit: 100,
      before: targetId,
      inviteId: targetId,
    });
  });
  it.each(['support', 'content', 'analyst', 'member', 'operator'])(
    'denies invite audit to %s',
    async (role) => {
      if (role === 'support' || role === 'content' || role === 'analyst')
        grants.set(`invite-audit-${role}`, role);
      listInviteAudit.mockClear();
      await request(app.getHttpServer())
        .get('/api/v1/admin/invite-audit')
        .set('Cookie', `bb_session=invite-audit-${role}`)
        .expect(403);
      expect(listInviteAudit).not.toHaveBeenCalled();
    },
  );
  it.each([
    'limit=0',
    'limit=101',
    'limit=1.5',
    'limit=01',
    'limit=25&limit=50',
    'before=bad',
    `before=${targetId}&before=${targetId}`,
    'inviteId=bad',
    `inviteId=${targetId}&inviteId=${targetId}`,
  ])('rejects invalid invite audit query %s', async (query) => {
    grants.set('invite-audit-query', 'owner');
    listInviteAudit.mockClear();
    await request(app.getHttpServer())
      .get(`/api/v1/admin/invite-audit?${query}`)
      .set('Cookie', 'bb_session=invite-audit-query')
      .expect(400);
    expect(listInviteAudit).not.toHaveBeenCalled();
  });
  it('denies anonymous and transaction-revoked invite audit and maps missing cursors', async () => {
    listInviteAudit.mockClear();
    await request(app.getHttpServer())
      .get('/api/v1/admin/invite-audit')
      .expect(401);
    expect(listInviteAudit).not.toHaveBeenCalled();
    grants.set('invite-audit-errors', 'owner');
    listInviteAudit.mockRejectedValueOnce(
      new ServiceInviteError('invite_owner_required'),
    );
    await request(app.getHttpServer())
      .get('/api/v1/admin/invite-audit')
      .set('Cookie', 'bb_session=invite-audit-errors')
      .expect(403);
    listInviteAudit.mockRejectedValueOnce(
      new RangeError('Invalid invite audit cursor.'),
    );
    await request(app.getHttpServer())
      .get(`/api/v1/admin/invite-audit?before=${targetId}`)
      .set('Cookie', 'bb_session=invite-audit-errors')
      .expect(400);
  });
  it('reads status audit as owner with session identity, bounded defaults and exact decimal versions', async () => {
    grants.set('status-audit-owner', 'owner');
    listStatusAudit.mockClear();
    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/user-status-audit?actorAccountId=forged')
      .set('Cookie', 'bb_session=status-audit-owner')
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.items[0].previousVersion).toBe('9007199254740993');
    expect(response.body.items[0].nextVersion).toBe('9007199254740994');
    expect(listStatusAudit).toHaveBeenCalledWith({
      actorAccountId: 'status-audit-owner',
      limit: 25,
    });
    await request(app.getHttpServer())
      .get(
        `/api/v1/admin/user-status-audit?limit=100&before=${targetId}&targetAccountId=${targetId}`,
      )
      .set('Cookie', 'bb_session=status-audit-owner')
      .expect(200);
    expect(listStatusAudit).toHaveBeenLastCalledWith({
      actorAccountId: 'status-audit-owner',
      limit: 100,
      before: targetId,
      targetAccountId: targetId,
    });
  });
  it.each(['support', 'content', 'analyst', 'member', 'operator'])(
    'denies status audit to %s before store access',
    async (role) => {
      if (role === 'support' || role === 'content' || role === 'analyst')
        grants.set(`status-audit-${role}`, role);
      listStatusAudit.mockClear();
      await request(app.getHttpServer())
        .get('/api/v1/admin/user-status-audit')
        .set('Cookie', `bb_session=status-audit-${role}`)
        .expect(403);
      expect(listStatusAudit).not.toHaveBeenCalled();
    },
  );
  it('denies anonymous status audit', async () => {
    listStatusAudit.mockClear();
    await request(app.getHttpServer())
      .get('/api/v1/admin/user-status-audit')
      .expect(401);
    expect(listStatusAudit).not.toHaveBeenCalled();
  });
  it.each([
    'limit=0',
    'limit=101',
    'limit=1.5',
    'limit=01',
    'limit=25&limit=50',
    'before=bad',
    `before=${targetId}&before=${targetId}`,
    'targetAccountId=bad',
    `targetAccountId=${targetId}&targetAccountId=${targetId}`,
  ])('rejects malformed audit query %s', async (query) => {
    grants.set('status-audit-query', 'owner');
    listStatusAudit.mockClear();
    await request(app.getHttpServer())
      .get(`/api/v1/admin/user-status-audit?${query}`)
      .set('Cookie', 'bb_session=status-audit-query')
      .expect(400);
    expect(listStatusAudit).not.toHaveBeenCalled();
  });
  it('maps revoked audit permission and invalid cursor without leaking rows', async () => {
    grants.set('status-audit-error', 'owner');
    listStatusAudit.mockRejectedValueOnce(
      new ServiceUserStatusError('user_owner_required'),
    );
    await request(app.getHttpServer())
      .get('/api/v1/admin/user-status-audit')
      .set('Cookie', 'bb_session=status-audit-error')
      .expect(403);
    listStatusAudit.mockRejectedValueOnce(
      new RangeError('Invalid audit cursor.'),
    );
    await request(app.getHttpServer())
      .get(`/api/v1/admin/user-status-audit?before=${targetId}`)
      .set('Cookie', 'bb_session=status-audit-error')
      .expect(400);
  });

  it.each(['owner', 'support'] as const)(
    'permits status read for %s with session identity and no-store',
    async (role) => {
      grants.set(`status-read-${role}`, role);
      getUserStatus.mockClear();
      const response = await request(app.getHttpServer())
        .get(`/api/v1/admin/users/${targetId}/status?actorAccountId=forged`)
        .set('Cookie', `bb_session=status-read-${role}`)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.version).toBe('0');
      expect(getUserStatus).toHaveBeenCalledWith({
        actorAccountId: `status-read-${role}`,
        targetAccountId: targetId,
      });
    },
  );
  it.each(['support', 'analyst', 'content', 'operator', 'member'])(
    'denies status mutation for %s',
    async (role) => {
      if (role === 'support' || role === 'analyst' || role === 'content')
        grants.set(`status-denied-${role}`, role);
      changeUserStatus.mockClear();
      await request(app.getHttpServer())
        .patch(`/api/v1/admin/users/${targetId}/status`)
        .set('Cookie', `bb_session=status-denied-${role}`)
        .set('Origin', 'http://localhost:3000')
        .send({
          status: 'suspended',
          reason: 'Report',
          confirmed: true,
          expectedVersion: '0',
        })
        .expect(403);
      expect(changeUserStatus).not.toHaveBeenCalled();
    },
  );
  it('denies anonymous status read and mutation', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/admin/users/${targetId}/status`)
      .expect(401);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${targetId}/status`)
      .expect(401);
  });
  it.each(['active', 'suspended'] as const)(
    'permits owner status = %s with trimmed reason and authoritative actor',
    async (status) => {
      grants.set('status-owner', 'owner');
      changeUserStatus.mockClear();
      changeUserStatus.mockResolvedValueOnce({
        status,
        version: 9_007_199_254_740_993n,
        changed: true,
      });
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/admin/users/${targetId}/status`)
        .set('Cookie', 'bb_session=status-owner')
        .set('Origin', 'http://localhost:3000')
        .send({
          status,
          reason: '  Decision  ',
          expectedVersion: '9007199254740992',
          confirmed: true,
          actorAccountId: 'forged',
        })
        .expect(200);
      expect(response.body.version).toBe('9007199254740993');
      expect(response.headers['cache-control']).toBe('no-store');
      expect(changeUserStatus).toHaveBeenCalledWith({
        actorAccountId: 'status-owner',
        targetAccountId: targetId,
        status,
        reason: 'Decision',
        expectedVersion: 9_007_199_254_740_992n,
      });
    },
  );
  it.each([undefined, 'https://evil.example', 'null'])(
    'rejects mutation Origin %s',
    async (origin) => {
      grants.set('status-origin', 'owner');
      changeUserStatus.mockClear();
      const call = request(app.getHttpServer())
        .patch(`/api/v1/admin/users/${targetId}/status`)
        .set('Cookie', 'bb_session=status-origin');
      if (origin !== undefined) call.set('Origin', origin);
      await call
        .send({
          status: 'suspended',
          reason: 'Decision',
          confirmed: true,
          expectedVersion: '0',
        })
        .expect(403);
      expect(changeUserStatus).not.toHaveBeenCalled();
    },
  );
  it.each([
    { confirmed: false },
    { confirmed: 'true' },
    { status: 'closed' },
    { status: 'restricted' },
    { reason: ' ' },
    { reason: 'a'.repeat(1001) },
    { expectedVersion: 0 },
    { expectedVersion: '-1' },
    { expectedVersion: '01' },
    { expectedVersion: '1e2' },
    { expectedVersion: '9'.repeat(20) },
  ])('rejects malformed confirmed status input %j', async (override) => {
    grants.set('status-body', 'owner');
    changeUserStatus.mockClear();
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${targetId}/status`)
      .set('Cookie', 'bb_session=status-body')
      .set('Origin', 'http://localhost:3000')
      .send({
        status: 'suspended',
        reason: 'Decision',
        confirmed: true,
        expectedVersion: '0',
        ...override,
      })
      .expect(400);
    expect(changeUserStatus).not.toHaveBeenCalled();
  });
  it.each([
    ['user_owner_required', 403],
    ['user_target_not_found', 404],
    ['user_status_version_conflict', 409],
    ['user_last_owner', 409],
    ['user_self_status_change', 409],
    ['user_target_closed', 409],
  ] as const)('maps transaction failure %s to %s', async (code, expected) => {
    grants.set('status-error', 'owner');
    changeUserStatus.mockRejectedValueOnce(new ServiceUserStatusError(code));
    const response = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${targetId}/status`)
      .set('Cookie', 'bb_session=status-error')
      .set('Origin', 'http://localhost:3000')
      .send({
        status: 'suspended',
        reason: 'Decision',
        confirmed: true,
        expectedVersion: '0',
      })
      .expect(expected);
    expect(response.body.code).toBe(code);
  });
  it('returns 404 for a missing status target and 403 for a revoked read grant', async () => {
    grants.set('status-target', 'support');
    getUserStatus.mockResolvedValueOnce(undefined);
    await request(app.getHttpServer())
      .get(`/api/v1/admin/users/${targetId}/status`)
      .set('Cookie', 'bb_session=status-target')
      .expect(404);
    getUserStatus.mockRejectedValueOnce(new ServiceUserAccessError());
    await request(app.getHttpServer())
      .get(`/api/v1/admin/users/${targetId}/status`)
      .set('Cookie', 'bb_session=status-target')
      .expect(403);
  });
  it('rejects malformed status target UUID before accessing the store', async () => {
    grants.set('status-id', 'owner');
    getUserStatus.mockClear();
    changeUserStatus.mockClear();
    await request(app.getHttpServer())
      .get('/api/v1/admin/users/bad/status')
      .set('Cookie', 'bb_session=status-id')
      .expect(400);
    await request(app.getHttpServer())
      .patch('/api/v1/admin/users/bad/status')
      .set('Cookie', 'bb_session=status-id')
      .set('Origin', 'http://localhost:3000')
      .expect(400);
    expect(getUserStatus).not.toHaveBeenCalled();
    expect(changeUserStatus).not.toHaveBeenCalled();
  });

  it.each(['owner', 'support'] as const)(
    'permits minimal user search for %s',
    async (role) => {
      grants.set(`users-${role}`, role);
      searchUsers.mockClear();
      const response = await request(app.getHttpServer())
        .get('/api/v1/admin/users?q=ZXc&actorAccountId=forged')
        .set('Cookie', `bb_session=users-${role}`)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(searchUsers).toHaveBeenCalledWith({
        actorAccountId: `users-${role}`,
        q: 'ZXc',
      });
    },
  );
  it.each(['analyst', 'content', 'member', 'operator'])(
    'denies user search for %s',
    async (role) => {
      if (role === 'analyst' || role === 'content')
        grants.set(`users-${role}`, role);
      searchUsers.mockClear();
      await request(app.getHttpServer())
        .get('/api/v1/admin/users?q=demo')
        .set('Cookie', `bb_session=users-${role}`)
        .expect(403);
      expect(searchUsers).not.toHaveBeenCalled();
    },
  );
  it('denies anonymous user search', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/users?q=demo')
      .expect(401);
  });
  it.each([
    '',
    '?q=ab',
    '?q=a&q=b',
    '?q=' + 'a'.repeat(65),
    '?q=demo&after=invalid',
    '?q=demo&after=' + targetId + '&after=' + targetId,
  ])('rejects malformed user queries %s', async (query) => {
    grants.set('users-valid', 'owner');
    searchUsers.mockClear();
    await request(app.getHttpServer())
      .get('/api/v1/admin/users' + query)
      .set('Cookie', 'bb_session=users-valid')
      .expect(400);
    expect(searchUsers).not.toHaveBeenCalled();
  });
  it('fails closed after transaction rechecks a revoked users grant', async () => {
    grants.set('users-revoked', 'support');
    searchUsers.mockRejectedValueOnce(new ServiceUserAccessError());
    await request(app.getHttpServer())
      .get('/api/v1/admin/users?q=demo')
      .set('Cookie', 'bb_session=users-revoked')
      .expect(403);
  });

  it.each(['owner', 'analyst'] as const)(
    'serves aggregate reports to %s without requiring streamer access',
    async (role) => {
      grants.set(`report-${role}`, role);
      overview.mockClear();
      const response = await request(app.getHttpServer())
        .get(
          '/api/v1/admin/reports/overview?from=2026-10-01&through=2026-10-03&actorAccountId=forged',
        )
        .set('Cookie', `bb_session=report-${role}`)
        .expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body.financials.moneyMovementEnabled).toBe(false);
      expect(overview).toHaveBeenCalledWith({
        actorAccountId: `report-${role}`,
        from: '2026-10-01',
        through: '2026-10-03',
      });
    },
  );
  it.each(['support', 'content', 'member', 'operator'])(
    'denies reports to %s before data queries',
    async (role) => {
      if (role === 'support' || role === 'content')
        grants.set(`report-${role}`, role);
      overview.mockClear();
      await request(app.getHttpServer())
        .get(
          '/api/v1/admin/reports/overview?from=2026-10-01&through=2026-10-03',
        )
        .set('Cookie', `bb_session=report-${role}`)
        .expect(403);
      expect(overview).not.toHaveBeenCalled();
    },
  );
  it('denies anonymous report reads', async () => {
    overview.mockClear();
    await request(app.getHttpServer())
      .get('/api/v1/admin/reports/overview?from=2026-10-01&through=2026-10-03')
      .expect(401);
    expect(overview).not.toHaveBeenCalled();
  });
  it.each([
    '',
    '?from=2026-10-01',
    '?from=2026-02-30&through=2026-03-01',
    '?from=2026-01-01&through=2026-04-01',
    '?from=2026-10-03&through=2026-10-01',
    '?from=2026-10-01&from=2026-10-02&through=2026-10-03',
    '?from=2026-10-01&through=2026-10-03&through=2026-10-04',
    '?from=0000-01-01&through=0000-01-01',
  ])('rejects invalid report bounds %s without a data query', async (query) => {
    grants.set('report-owner', 'owner');
    overview.mockClear();
    await request(app.getHttpServer())
      .get(`/api/v1/admin/reports/overview${query}`)
      .set('Cookie', 'bb_session=report-owner')
      .expect(400);
    expect(overview).not.toHaveBeenCalled();
  });
  it('denies a report when transactional authorization finds a revoked grant', async () => {
    grants.set('report-owner', 'owner');
    overview.mockRejectedValueOnce(new ServiceReportAccessError());
    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/reports/overview?from=2026-10-01&through=2026-10-03')
      .set('Cookie', 'bb_session=report-owner')
      .expect(403);
    expect(response.body.code).toBe('service_report_access_required');
  });

  it('denies anonymous access without reading grants', async () => {
    getRole.mockClear();
    await request(app.getHttpServer()).get('/api/v1/admin/access').expect(401);
    expect(getRole).not.toHaveBeenCalled();
  });
  it.each(['member', 'streamer', 'operator', 'channel-moderator'])(
    'does not infer staff rights from %s',
    async (token) => {
      await request(app.getHttpServer())
        .get('/api/v1/admin/access')
        .set('Cookie', `bb_session=${token}`)
        .set('X-Staff-Role', 'owner')
        .expect(403);
    },
  );
  it.each(['owner', 'support', 'content', 'analyst'] as const)(
    'returns only current %s permissions',
    async (role) => {
      grants.set(role, role);
      const result = await request(app.getHttpServer())
        .get('/api/v1/admin/access')
        .set('Cookie', `bb_session=${role}`)
        .expect(200);
      expect(result.headers['cache-control']).toBe('no-store');
      expect(result.body.role).toBe(role);
      expect(result.body.permissions).toContain('access:read');
      if (role !== 'owner')
        expect(result.body.permissions).not.toContain('staff:manage');
    },
  );
  it.each([
    ['owner', 200],
    ['analyst', 200],
    ['support', 403],
    ['content', 403],
  ] as const)('enforces report scope for %s', async (role, status) => {
    grants.set(role, role);
    await request(app.getHttpServer())
      .get('/test/admin/reports')
      .set('Cookie', `bb_session=${role}`)
      .expect(status);
  });
  it('revokes access immediately for the same saved session cookie', async () => {
    grants.set('revoked', 'owner');
    await request(app.getHttpServer())
      .get('/api/v1/admin/access')
      .set('Cookie', 'bb_session=revoked')
      .expect(200);
    grants.delete('revoked');
    await request(app.getHttpServer())
      .get('/api/v1/admin/access')
      .set('Cookie', 'bb_session=revoked')
      .expect(403);
  });
  it('denies even owners when route permission metadata is missing', async () => {
    grants.set('owner', 'owner');
    await request(app.getHttpServer())
      .get('/test/admin/unscoped')
      .set('Cookie', 'bb_session=owner')
      .expect(403);
  });

  it('exposes target version only to owners without private account data', async () => {
    grants.set('owner', 'owner');
    const result = await request(app.getHttpServer())
      .get(`/api/v1/admin/staff/${targetId}`)
      .set('Cookie', 'bb_session=owner')
      .expect(200);
    expect(result.body.version).toBe('0');
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).not.toHaveProperty('email');
    expect(result.body).not.toHaveProperty('token');
  });
  const valid = {
    role: 'support',
    expectedVersion: '0',
    reason: '  onboarding  ',
    confirmed: true,
  };

  it('returns a bounded owner audit page with serialized versions', async () => {
    grants.set('owner', 'owner');
    listAudit.mockClear();
    const result = await request(app.getHttpServer())
      .get('/api/v1/admin/staff-audit')
      .set('Cookie', 'bb_session=owner')
      .expect(200);
    expect(listAudit).toHaveBeenCalledWith({
      actorAccountId: 'owner',
      limit: 25,
    });
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body.items[0]).toMatchObject({
      previousVersion: '0',
      nextVersion: '1',
    });
    expect(result.body.nextCursor).toBeNull();
  });
  it('passes validated audit cursor and target filter to the owner-scoped read', async () => {
    grants.set('owner', 'owner');
    listAudit.mockClear();
    await request(app.getHttpServer())
      .get(
        `/api/v1/admin/staff-audit?limit=100&before=${targetId}&targetAccountId=${targetId}`,
      )
      .set('Cookie', 'bb_session=owner')
      .expect(200);
    expect(listAudit).toHaveBeenCalledWith({
      actorAccountId: 'owner',
      limit: 100,
      before: targetId,
      targetAccountId: targetId,
    });
  });
  it.each(['support', 'content', 'analyst', 'operator'])(
    'denies audit to %s',
    async (role) => {
      if (role !== 'operator') grants.set(role, role as ServiceStaffRole);
      listAudit.mockClear();
      await request(app.getHttpServer())
        .get('/api/v1/admin/staff-audit')
        .set('Cookie', `bb_session=${role}`)
        .expect(403);
      expect(listAudit).not.toHaveBeenCalled();
    },
  );
  it.each([
    'limit=0',
    'limit=101',
    'limit=-1',
    'limit=1.5',
    'limit=1&limit=2',
    'before=invalid',
    'targetAccountId=invalid',
    `before=${targetId}&before=${targetId}`,
  ])('rejects invalid audit query %s', async (query) => {
    grants.set('owner', 'owner');
    listAudit.mockClear();
    await request(app.getHttpServer())
      .get(`/api/v1/admin/staff-audit?${query}`)
      .set('Cookie', 'bb_session=owner')
      .expect(400);
    expect(listAudit).not.toHaveBeenCalled();
  });
  it('passes confirmed owner changes and the real session actor to the transaction', async () => {
    grants.set('owner', 'owner');
    changeRole.mockClear();
    const result = await request(app.getHttpServer())
      .patch(`/api/v1/admin/staff/${targetId}`)
      .set('Cookie', 'bb_session=owner')
      .set('Origin', 'http://localhost:3000')
      .send({ ...valid, actorAccountId: 'forged' })
      .expect(200);
    expect(result.body).toEqual({
      role: 'support',
      version: '1',
      changed: true,
    });
    expect(changeRole).toHaveBeenCalledWith({
      actorAccountId: 'owner',
      targetAccountId: targetId,
      role: 'support',
      expectedVersion: 0n,
      reason: 'onboarding',
    });
  });
  it.each(['support', 'content', 'analyst', 'operator'])(
    'denies staff management to %s',
    async (role) => {
      if (role !== 'operator') grants.set(role, role as ServiceStaffRole);
      changeRole.mockClear();
      await request(app.getHttpServer())
        .patch(`/api/v1/admin/staff/${targetId}`)
        .set('Cookie', `bb_session=${role}`)
        .set('Origin', 'http://localhost:3000')
        .send(valid)
        .expect(403);
      expect(changeRole).not.toHaveBeenCalled();
    },
  );
  it.each([undefined, 'https://untrusted.example'])(
    'denies mutation from origin %s',
    async (origin) => {
      grants.set('owner', 'owner');
      changeRole.mockClear();
      const req = request(app.getHttpServer())
        .patch(`/api/v1/admin/staff/${targetId}`)
        .set('Cookie', 'bb_session=owner');
      if (origin) req.set('Origin', origin);
      await req.send(valid).expect(403);
      expect(changeRole).not.toHaveBeenCalled();
    },
  );
  it.each([
    {},
    { ...valid, confirmed: false },
    { ...valid, role: 'operator' },
    { ...valid, reason: '   ' },
    { ...valid, reason: 'x'.repeat(1001) },
    { ...valid, expectedVersion: '-1' },
    { ...valid, expectedVersion: 0 },
  ])('validates mutation input %j', async (body) => {
    grants.set('owner', 'owner');
    changeRole.mockClear();
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/staff/${targetId}`)
      .set('Cookie', 'bb_session=owner')
      .set('Origin', 'http://localhost:3000')
      .send(body)
      .expect(400);
    expect(changeRole).not.toHaveBeenCalled();
  });
  it.each([
    ['staff_owner_required', 403],
    ['staff_target_not_found', 404],
    ['staff_version_conflict', 409],
    ['staff_last_owner', 409],
    ['staff_target_inactive', 409],
  ] as const)('maps transactional refusal %s', async (code, status) => {
    grants.set('owner', 'owner');
    changeRole.mockRejectedValueOnce(new ServiceStaffChangeError(code));
    const result = await request(app.getHttpServer())
      .patch(`/api/v1/admin/staff/${targetId}`)
      .set('Cookie', 'bb_session=owner')
      .set('Origin', 'http://localhost:3000')
      .send(valid)
      .expect(status);
    expect(result.body.code).toBe(code);
  });
});
