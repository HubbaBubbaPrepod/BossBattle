import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET, PATCH, POST } from './mock/api/v1/admin/[...path]/route';
import {
  readServiceInvites,
  readCreatedInvite,
  readRevokedInvite,
} from '../../admin/service-invites';
import { readStaffAccount, readStaffAudit } from '../../admin/staff-contract';
import { readServiceOverview } from '../../admin/service-overview-contract';
import { readServiceUsers } from '../../admin/service-users';
import { readStatusAudit } from '../../admin/service-status-audit';
import { readInviteAudit } from '../../admin/service-invite-audit';
import {
  readUserStatus,
  readUserStatusChange,
} from '../../admin/service-user-status';

const id = '10000000-0000-4000-8000-000000000001';
const context = (path: string[]) => ({ params: Promise.resolve({ path }) });
afterEach(() => vi.unstubAllEnvs());
describe('isolated admin browser fixture', () => {
  it('provides bounded invitation audit pages/filters and is disabled in production', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const get = (query = '') =>
      GET(
        new Request(`http://localhost/mock/invite-audit${query}`),
        context(['invite-audit']),
      );
    const first = readInviteAudit(await (await get()).json());
    expect(first.items).toHaveLength(25);
    const last = readInviteAudit(
      await (await get(`?before=${first.nextCursor}`)).json(),
      '',
      first.nextCursor!,
    );
    expect(last.items).toHaveLength(2);
    expect(last.nextCursor).toBeNull();
    const invite = first.items[0]!.inviteId;
    expect(
      readInviteAudit(await (await get(`?inviteId=${invite}`)).json(), invite)
        .items,
    ).toHaveLength(14);
    expect((await get('?limit=25&limit=50')).status).toBe(400);
    expect((await get('?before=bad')).status).toBe(400);
    vi.stubEnv('NODE_ENV', 'production');
    expect((await get()).status).toBe(404);
  });
  it('supports isolated invitation paging, issuance and revoke without persistence', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const get = (query = '') =>
      GET(
        new Request(`http://localhost/mock/invites${query}`),
        context(['invites']),
      );
    const first = readServiceInvites(await (await get()).json());
    expect(first.items).toHaveLength(25);
    const last = readServiceInvites(
      await (await get(`?after=${first.nextCursor}`)).json(),
      first.nextCursor!,
    );
    expect(last.items).toHaveLength(2);
    expect(last.nextCursor).toBeNull();
    const request = () =>
      new Request('http://localhost/mock/invites', {
        method: 'POST',
        body: JSON.stringify({
          confirmed: true,
          reason: 'demo',
          lifetimeDays: 7,
        }),
      });
    const created = await POST(request(), context(['invites']));
    expect(created.status).toBe(201);
    expect(readCreatedInvite(await created.json()).id).toContain(
      '000000000099',
    );
    const target = first.items[0]!.id;
    const revoked = await POST(
      request(),
      context(['invites', target, 'revoke']),
    );
    expect(readRevokedInvite(await revoked.json(), target).changed).toBe(true);
    expect(
      readServiceInvites(await (await get()).json()).items[0]!.status,
    ).toBe('active');
    vi.stubEnv('NODE_ENV', 'production');
    expect((await get()).status).toBe(404);
    expect((await POST(request(), context(['invites']))).status).toBe(404);
  });
  it('serves two bounded synthetic status-audit pages with matching filters', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const first = readStatusAudit(
      await (
        await GET(
          new Request(
            `http://localhost/mock/user-status-audit?targetAccountId=${id}`,
          ),
          context(['user-status-audit']),
        )
      ).json(),
      id,
    );
    expect(first.items).toHaveLength(25);
    const last = readStatusAudit(
      await (
        await GET(
          new Request(
            `http://localhost/mock/user-status-audit?targetAccountId=${id}&before=${first.nextCursor}`,
          ),
          context(['user-status-audit']),
        )
      ).json(),
      id,
    );
    expect(last.items).toHaveLength(1);
    expect(last.nextCursor).toBeNull();
    expect(
      new Set([...first.items, ...last.items].map((row) => row.id)).size,
    ).toBe(26);
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      (
        await GET(
          new Request('http://localhost/mock/user-status-audit'),
          context(['user-status-audit']),
        )
      ).status,
    ).toBe(404);
  });
  const statusContext = () => context(['users', id, 'status']);
  const changeRequest = (overrides: Record<string, unknown> = {}) =>
    new Request('http://localhost/mock/status', {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'suspended',
        reason: 'demo',
        expectedVersion: '0',
        confirmed: true,
        ...overrides,
      }),
    });
  it('loads a minimal status, acknowledges a synthetic change and never persists it', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const response = await GET(
      new Request('http://localhost/mock/status'),
      statusContext(),
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(
      [
        'accountId',
        'displayName',
        'publicSlug',
        'accountStatus',
        'version',
      ].sort(),
    );
    const before = readUserStatus(body, id);
    const changed = await PATCH(changeRequest(), statusContext());
    expect(changed.status).toBe(200);
    readUserStatusChange(await changed.json(), before, 'suspended');
    const reloaded = readUserStatus(
      await (
        await GET(new Request('http://localhost/mock/status'), statusContext())
      ).json(),
      id,
    );
    expect(reloaded).toEqual(before);
  });
  it.each([
    [{ confirmed: false }, 400],
    [{ reason: '' }, 400],
    [{ reason: 'x'.repeat(1001) }, 400],
    [{ status: 'closed' }, 400],
    [{ expectedVersion: '01' }, 400],
    [{ expectedVersion: '1' }, 409],
    [{ reason: 'test-version-conflict' }, 409],
    [{ reason: 'test-revoked' }, 403],
  ])(
    'rejects invalid or conflicting synthetic changes %j',
    async (body, status) => {
      vi.stubEnv('NODE_ENV', 'development');
      expect((await PATCH(changeRequest(body), statusContext())).status).toBe(
        status,
      );
    },
  );
  it('rejects unknown and closed targets and reports a no-op accurately', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(
      (
        await PATCH(
          changeRequest(),
          context(['users', '10000000-0000-4000-8000-000000000099', 'status']),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await PATCH(
          changeRequest(),
          context(['users', '10000000-0000-4000-8000-000000000004', 'status']),
        )
      ).status,
    ).toBe(409);
    expect(
      await (
        await PATCH(changeRequest({ status: 'active' }), statusContext())
      ).json(),
    ).toEqual({ status: 'active', version: '0', changed: false });
  });
  it('disables status reads and changes outside development', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      (await GET(new Request('http://localhost/mock/status'), statusContext()))
        .status,
    ).toBe(404);
    expect((await PATCH(changeRequest(), statusContext())).status).toBe(404);
  });
  it('serves 25 + 2 synthetic users, with no duplicates or extra private fields', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const firstResponse = await GET(
      new Request('http://localhost/mock/users?q=Демо'),
      context(['users']),
    );
    expect(firstResponse.headers.get('cache-control')).toBe('no-store');
    const firstBody = await firstResponse.json();
    const first = readServiceUsers(firstBody);
    expect(first.items).toHaveLength(25);
    expect(first.items[0]!.accountId).toBe(id);
    expect(Object.keys(firstBody.items[0]).sort()).toEqual(
      [
        'accountId',
        'displayName',
        'publicSlug',
        'twitchLogin',
        'accountStatus',
        'accessRole',
      ].sort(),
    );
    const second = readServiceUsers(
      await (
        await GET(
          new Request(
            `http://localhost/mock/users?q=Демо&after=${first.nextCursor}`,
          ),
          context(['users']),
        )
      ).json(),
    );
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    expect(
      new Set([...first.items, ...second.items].map((row) => row.accountId))
        .size,
    ).toBe(27);
    const account = readStaffAccount(
      await (
        await GET(
          new Request(`http://localhost/mock/staff/${id}`),
          context(['staff', id]),
        )
      ).json(),
      id,
    );
    expect(account.displayName).toBe(first.items[0]!.displayName);
    expect(account.role).toBeNull();
  });
  it.each(['demo-staff', 'demo_twitch_1', id.toUpperCase()])(
    'supports slug, Twitch prefix and exact UUID: %s',
    async (q) => {
      vi.stubEnv('NODE_ENV', 'development');
      const page = readServiceUsers(
        await (
          await GET(
            new Request(
              `http://localhost/mock/users?${new URLSearchParams({ q })}`,
            ),
            context(['users']),
          )
        ).json(),
      );
      expect(page.items[0]!.accountId).toBe(id);
    },
  );
  it.each(['absent', '%__'])(
    'returns an honest empty result for %s',
    async (q) => {
      vi.stubEnv('NODE_ENV', 'development');
      expect(
        await (
          await GET(
            new Request(`http://localhost/mock/users?q=${q}`),
            context(['users']),
          )
        ).json(),
      ).toEqual({ items: [], nextCursor: null });
    },
  );
  it.each([
    '',
    '?q=ab',
    '?q=demo&q=other',
    '?q=demo&after=bad',
    `?q=demo&after=${id}&after=${id}`,
    '?q=de%00mo',
    `?q=${'a'.repeat(65)}`,
  ])('rejects malformed user search: %s', async (query) => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(
      (
        await GET(
          new Request(`http://localhost/mock/users${query}`),
          context(['users']),
        )
      ).status,
    ).toBe(400);
  });
  it('does not expose synthetic users in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      (
        await GET(
          new Request('http://localhost/mock/users?q=demo'),
          context(['users']),
        )
      ).status,
    ).toBe(404);
  });
  it('returns a bounded, internally consistent synthetic report without money movement', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const response = await GET(
      new Request(
        'http://localhost/mock/reports/overview?from=2026-10-01&through=2026-10-03',
      ),
      context(['reports', 'overview']),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    const report = readServiceOverview(body, '2026-10-01', '2026-10-03');
    expect(report.daily).toHaveLength(3);
    expect(report.totals.receivedEvents).toBe('18');
    expect(report.totals.simulatorEvents).toBe('6');
    expect(body.financials).toEqual({
      mode: 'disabled',
      moneyMovementEnabled: false,
    });
  });
  it.each([
    '',
    '?from=2026-10-01&from=2026-10-02&through=2026-10-03',
    '?from=2026-10-01&through=2026-10-03&through=2026-10-04',
    '?from=2026-02-30&through=2026-03-01',
    '?from=2026-01-01&through=2026-04-01',
  ])('rejects invalid report queries: %s', async (query) => {
    vi.stubEnv('NODE_ENV', 'development');
    const response = await GET(
      new Request(`http://localhost/mock/reports/overview${query}`),
      context(['reports', 'overview']),
    );
    expect(response.status).toBe(400);
  });
  it('does not expose reports outside development', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const response = await GET(
      new Request(
        'http://localhost/mock/reports/overview?from=2026-10-01&through=2026-10-03',
      ),
      context(['reports', 'overview']),
    );
    expect(response.status).toBe(404);
  });
  it('disables every fake API handler outside development', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      (
        await GET(
          new Request('http://localhost/mock/access'),
          context(['access']),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await PATCH(
          new Request('http://localhost/mock/staff', { method: 'PATCH' }),
          context(['staff', id]),
        )
      ).status,
    ).toBe(404);
  });
  it('serves a synthetic account and bounded two-page audit without database access', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const account = await GET(
      new Request('http://localhost/mock/staff'),
      context(['staff', id]),
    );
    expect(readStaffAccount(await account.json(), id).displayName).toContain(
      'Демо',
    );
    const first = readStaffAudit(
      await (
        await GET(
          new Request('http://localhost/mock/staff-audit'),
          context(['staff-audit']),
        )
      ).json(),
    );
    expect(first.items).toHaveLength(25);
    const last = readStaffAudit(
      await (
        await GET(
          new Request(
            `http://localhost/mock/staff-audit?before=${first.nextCursor}`,
          ),
          context(['staff-audit']),
        )
      ).json(),
    );
    expect(last.items).toHaveLength(1);
    expect(last.nextCursor).toBeNull();
  });
  it('acknowledges only a synthetic change and never persists it', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const result = await PATCH(
      new Request('http://localhost/mock/staff', {
        method: 'PATCH',
        body: JSON.stringify({
          role: 'support',
          reason: 'demo',
          expectedVersion: '0',
          confirmed: true,
        }),
      }),
      context(['staff', id]),
    );
    expect(await result.json()).toEqual({
      role: 'support',
      version: '1',
      changed: true,
    });
    const reloaded = await GET(
      new Request('http://localhost/mock/staff'),
      context(['staff', id]),
    );
    expect((await reloaded.json()).role).toBeNull();
  });
});
