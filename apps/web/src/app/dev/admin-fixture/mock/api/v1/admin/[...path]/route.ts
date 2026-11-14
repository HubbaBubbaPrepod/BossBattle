// Isolated UI fixture. No database imports, sessions, grants or external fetches.
import {
  isAccountId,
  staffRoles,
} from '../../../../../../../admin/staff-contract';
import {
  overviewLabels,
  overviewPeriod,
  type OverviewCounts,
} from '../../../../../../../admin/service-overview-contract';

type Context = { params: Promise<{ path: string[] }> };
const target = '10000000-0000-4000-8000-000000000001';
const actor = '20000000-0000-4000-8000-000000000001';
const invites = Array.from({ length: 27 }, (_, index) => ({
  id: `50000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  createdAt: '2026-10-10T00:00:00Z',
  expiresAt: index % 4 === 3 ? '2000-01-01T00:00:00Z' : '2999-01-01T00:00:00Z',
  redeemedAt: index % 4 === 1 ? '2026-10-10T01:00:00Z' : null,
  redeemedByAccountId: index % 4 === 1 ? target : null,
  revokedAt: index % 4 === 2 ? '2026-10-10T02:00:00Z' : null,
  status: ['active', 'redeemed', 'revoked', 'expired'][index % 4],
}));
const users = Array.from({ length: 27 }, (_, index) => ({
  accountId: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  displayName:
    index === 0 ? 'Демо-сотрудник <test>' : `Демо-зритель ${index + 1}`,
  publicSlug: index === 0 ? 'demo-staff' : `demo-viewer-${index + 1}`,
  twitchLogin: index % 2 === 0 ? `demo_twitch_${index + 1}` : null,
  accountStatus: ['active', 'restricted', 'suspended', 'closed'][index % 4],
  accessRole: ['member', 'streamer', null][index % 3],
}));
function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  });
}
export async function GET(request: Request, context: Context) {
  if (process.env.NODE_ENV !== 'development') return reply({}, 404);
  const { path } = await context.params;
  if (path.join('/') === 'invite-audit') {
    const query = new URL(request.url).searchParams;
    const before = query.get('before'),
      inviteId = query.get('inviteId'),
      limit = query.get('limit') ?? '25';
    if (
      query.getAll('before').length > 1 ||
      query.getAll('inviteId').length > 1 ||
      query.getAll('limit').length > 1 ||
      !/^(?:[1-9]\d?|100)$/.test(limit) ||
      (before !== null && !isAccountId(before)) ||
      (inviteId !== null && !isAccountId(inviteId))
    )
      return reply({}, 400);
    const rows = Array.from({ length: 27 }, (_, index) => ({
      id: `60000000-0000-4000-8000-${String(27 - index).padStart(12, '0')}`,
      actorAccountId: actor,
      inviteId: invites[index % 2]!.id,
      action: index % 2 ? 'revoked' : 'created',
      reason:
        index === 0
          ? '<script>literal demo reason</script>'
          : `Демо решение ${index + 1}`,
      expiresAt: '2026-10-17T00:00:00Z',
      createdAt: '2026-10-10T00:00:00Z',
    }));
    if (
      before !== null &&
      !rows.some(
        (row) =>
          row.id === before.toLowerCase() &&
          (inviteId === null || row.inviteId === inviteId.toLowerCase()),
      )
    )
      return reply({}, 400);
    const matching = rows.filter(
      (row) =>
        (inviteId === null || row.inviteId === inviteId.toLowerCase()) &&
        (before === null || row.id < before.toLowerCase()),
    );
    const items = matching.slice(0, Number(limit));
    return reply({
      items,
      nextCursor: matching.length > Number(limit) ? items.at(-1)!.id : null,
    });
  }
  if (path.join('/') === 'invites') {
    const query = new URL(request.url).searchParams;
    const after = query.get('after');
    if (
      query.getAll('after').length > 1 ||
      (after !== null && !isAccountId(after))
    )
      return reply({}, 400);
    const rows = invites.filter(
      (row) => after === null || row.id > after.toLowerCase(),
    );
    const items = rows.slice(0, 25);
    return reply({
      items,
      nextCursor: rows.length > 25 ? items.at(-1)!.id : null,
    });
  }
  if (path.join('/') === 'access')
    return reply({
      role: 'owner',
      permissions: [
        'access:read',
        'staff:manage',
        'reports:read',
        'users:read',
        'users:manage',
      ],
    });
  if (path.join('/') === 'users') {
    const query = new URL(request.url).searchParams;
    const q = (query.get('q') ?? '').trim();
    const after = query.get('after');
    if (
      query.getAll('q').length !== 1 ||
      query.getAll('after').length > 1 ||
      q.length < 3 ||
      q.length > 64 ||
      Array.from(q).some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      }) ||
      (after !== null && !isAccountId(after))
    )
      return reply({}, 400);
    const lower = q.toLowerCase();
    const matching = users.filter(
      (user) =>
        (after === null || user.accountId > after.toLowerCase()) &&
        (isAccountId(q)
          ? user.accountId === lower
          : [user.displayName, user.publicSlug, user.twitchLogin].some(
              (value) => value?.toLowerCase().startsWith(lower),
            )),
    );
    const items = matching.slice(0, 25);
    return reply({
      items,
      nextCursor: matching.length > 25 ? items.at(-1)!.accountId : null,
    });
  }
  if (path.length === 3 && path[0] === 'users' && path[2] === 'status') {
    if (!isAccountId(path[1])) return reply({}, 400);
    const user = users.find((row) => row.accountId === path[1].toLowerCase());
    return user
      ? reply({
          accountId: user.accountId,
          displayName: user.displayName,
          publicSlug: user.publicSlug,
          accountStatus: user.accountStatus,
          version: '0',
        })
      : reply({ code: 'user_target_not_found' }, 404);
  }
  if (path.join('/') === 'reports/overview') {
    try {
      const query = new URL(request.url).searchParams;
      if (
        query.getAll('from').length !== 1 ||
        query.getAll('through').length !== 1
      )
        return reply({}, 400);
      const period = overviewPeriod(
        query.get('from') ?? '',
        query.get('through') ?? '',
      );
      const daily = Array.from({ length: period.days }, (_, index) => ({
        day: new Date(Date.parse(period.startAt) + index * 86400000)
          .toISOString()
          .slice(0, 10),
        registeredAccounts: String(index % 3),
        receivedEvents: '6',
        twitchEvents: '3',
        simulatorEvents: '2',
        otherSourceEvents: '1',
        pendingEvents: '1',
        processedEvents: '5',
        otherStatusEvents: '0',
        appliedEvents: '2',
        ignoredEvents: '1',
        erroredPendingEvents: '1',
        retriedEvents: '2',
      }));
      const totals = Object.fromEntries(
        Object.keys(overviewLabels).map((key) => [
          key,
          daily
            .reduce(
              (sum, day) => sum + BigInt(day[key as keyof OverviewCounts]),
              0n,
            )
            .toString(),
        ]),
      );
      return reply({
        period,
        generatedAt: new Date().toISOString(),
        current: {
          retainedAccounts: '100',
          activeAccounts: '80',
          activeStreamerAccounts: '20',
          activeBattles: '12',
        },
        daily,
        totals,
        financials: { mode: 'disabled', moneyMovementEnabled: false },
      });
    } catch {
      return reply({}, 400);
    }
  }
  if (path.length === 2 && path[0] === 'staff' && isAccountId(path[1]))
    return path[1] === target
      ? reply({
          accountId: target,
          displayName: 'Демо-сотрудник <test>',
          publicSlug: 'demo-staff',
          accountStatus: 'active',
          role: null,
          version: '0',
        })
      : reply({ code: 'staff_target_not_found' }, 404);
  if (path.join('/') === 'user-status-audit') {
    const query = new URL(request.url).searchParams;
    const before = query.get('before');
    const filter = query.get('targetAccountId');
    if (
      query.getAll('before').length > 1 ||
      query.getAll('targetAccountId').length > 1 ||
      (filter !== null && !isAccountId(filter)) ||
      (before !== null && !isAccountId(before))
    )
      return reply({}, 400);
    if (filter && filter !== target)
      return reply({ items: [], nextCursor: null });
    const cursor = '40000000-0000-4000-8000-000000000101';
    if (before !== null && before !== cursor) return reply({}, 400);
    const items = Array.from({ length: before ? 1 : 25 }, (_, i) => ({
      id: `40000000-0000-4000-8000-${String(before ? 100 : 125 - i).padStart(12, '0')}`,
      actorAccountId: actor,
      targetAccountId: target,
      previousStatus: 'active',
      nextStatus: 'suspended',
      previousVersion: '0',
      nextVersion: '1',
      reason: 'Демо решения. <script>Это простой текст.</script>',
      createdAt: `2026-10-10T12:${String(before ? 0 : 30 - i).padStart(2, '0')}:00Z`,
    }));
    return reply({ items, nextCursor: before ? null : items.at(-1)!.id });
  }
  if (path.join('/') === 'staff-audit') {
    const query = new URL(request.url).searchParams;
    if (query.get('targetAccountId') && query.get('targetAccountId') !== target)
      return reply({ items: [], nextCursor: null });
    const earlier = query.has('before');
    const items = Array.from({ length: earlier ? 1 : 25 }, (_, i) => ({
      id: `30000000-0000-4000-8000-${String(earlier ? 99 : 125 - i).padStart(12, '0')}`,
      actorAccountId: actor,
      targetAccountId: target,
      previousRole: null,
      nextRole: 'support',
      previousVersion: '0',
      nextVersion: '1',
      reason:
        'Демонстрация журнала. <script>Этот текст не исполняется.</script>',
      createdAt: `2026-10-03T12:${String(earlier ? 0 : 30 - i).padStart(2, '0')}:00Z`,
    }));
    return reply({ items, nextCursor: earlier ? null : items.at(-1)!.id });
  }
  return reply({}, 404);
}
export async function POST(request: Request, context: Context) {
  if (process.env.NODE_ENV !== 'development') return reply({}, 404);
  const { path } = await context.params;
  const create = path.join('/') === 'invites';
  const revoke =
    path.length === 3 && path[0] === 'invites' && path[2] === 'revoke';
  if (!create && !revoke) return reply({}, 404);
  const value: unknown = await request.json().catch(() => null);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return reply({}, 400);
  const body = value as Record<string, unknown>;
  if (
    body.confirmed !== true ||
    typeof body.reason !== 'string' ||
    !body.reason.trim() ||
    body.reason.trim().length > 1000
  )
    return reply({}, 400);
  if (body.reason === 'test-revoked')
    return reply({ code: 'invite_owner_required' }, 403);
  if (body.reason === 'test-uncertain') return reply({}, 503);
  if (create) {
    if (
      typeof body.lifetimeDays !== 'number' ||
      !Number.isInteger(body.lifetimeDays) ||
      body.lifetimeDays < 1 ||
      body.lifetimeDays > 365
    )
      return reply({}, 400);
    return reply(
      {
        id: '50000000-0000-4000-8000-000000000099',
        code: `BB-${Array(8).fill('ABCDEF').join('-')}`,
        createdAt: '2026-10-10T00:00:00Z',
        expiresAt: new Date(
          Date.parse('2026-10-10T00:00:00Z') + body.lifetimeDays * 86400000,
        ).toISOString(),
      },
      201,
    );
  }
  if (!isAccountId(path[1])) return reply({}, 400);
  const invite = invites.find((row) => row.id === path[1].toLowerCase());
  if (!invite) return reply({ code: 'invite_not_found' }, 404);
  if (invite.status === 'redeemed' || body.reason === 'test-version-conflict')
    return reply({ code: 'invite_already_redeemed' }, 409);
  if (invite.status === 'expired')
    return reply({ code: 'invite_expired' }, 409);
  return reply(
    {
      id: invite.id,
      revokedAt: invite.revokedAt ?? '2026-10-10T03:00:00Z',
      changed: invite.status !== 'revoked',
    },
    201,
  );
}
export async function PATCH(request: Request, context: Context) {
  if (process.env.NODE_ENV !== 'development') return reply({}, 404);
  const { path } = await context.params;
  if (path.length === 3 && path[0] === 'users' && path[2] === 'status') {
    if (!isAccountId(path[1])) return reply({}, 400);
    const user = users.find((row) => row.accountId === path[1].toLowerCase());
    if (!user) return reply({ code: 'user_target_not_found' }, 404);
    const body: unknown = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return reply({}, 400);
    const change = body as Record<string, unknown>;
    if (
      change.confirmed !== true ||
      (change.status !== 'active' && change.status !== 'suspended') ||
      typeof change.reason !== 'string' ||
      !change.reason.trim() ||
      change.reason.trim().length > 1000 ||
      typeof change.expectedVersion !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(change.expectedVersion)
    )
      return reply({}, 400);
    if (change.reason === 'test-revoked')
      return reply({ code: 'user_owner_required' }, 403);
    if (
      change.reason === 'test-version-conflict' ||
      change.expectedVersion !== '0'
    )
      return reply({ code: 'user_status_version_conflict' }, 409);
    if (user.accountStatus === 'closed')
      return reply({ code: 'user_target_closed' }, 409);
    const changed = user.accountStatus !== change.status;
    // Stateless acknowledgement only: neither sessions nor real accounts are touched.
    return reply({
      status: change.status,
      version: changed ? '1' : '0',
      changed,
    });
  }
  if (path.join('/') !== `staff/${target}`) return reply({}, 404);
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (body?.reason === 'test-version-conflict')
    return reply({ code: 'staff_version_conflict' }, 409);
  if (body?.reason === 'test-revoked')
    return reply({ code: 'staff_owner_required' }, 403);
  if (
    !body ||
    body.confirmed !== true ||
    typeof body.reason !== 'string' ||
    !body.reason.trim() ||
    typeof body.expectedVersion !== 'string' ||
    !/^(0|[1-9]\d{0,18})$/.test(body.expectedVersion) ||
    (body.role !== null && !staffRoles.some((role) => role === body.role))
  )
    return reply({}, 400);
  return reply({
    role: body.role,
    version: (BigInt(body.expectedVersion) + 1n).toString(),
    changed: true,
  });
}
