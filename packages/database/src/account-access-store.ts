import { randomUUID, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull, or, sql, desc, lt } from 'drizzle-orm';
import type { Database } from './client.js';
import { hashSecret } from './auth-store.js';
import type { AccountRole } from './auth-store.js';
import {
  accountAccess,
  streamerInvites,
  serviceInviteAudit,
  streamers,
  serviceStaffAudit,
  serviceUserStatusAudit,
  dashboardSessions,
} from './schema.js';
import {
  hasServiceStaffPermission,
  isServiceStaffRole,
  type ServiceStaffRole,
} from '@boss-battle/domain';

export class ServiceUserAccessError extends Error {
  public constructor() {
    super('service_users_read_required');
  }
}
export class ServiceInviteError extends Error {
  public constructor(
    public readonly code:
      | 'invite_owner_required'
      | 'invite_not_found'
      | 'invite_already_redeemed'
      | 'invite_expired',
  ) {
    super(code);
  }
}
export class ServiceUserStatusError extends Error {
  public constructor(
    public readonly code:
      | 'user_owner_required'
      | 'user_target_not_found'
      | 'user_status_version_conflict'
      | 'user_target_closed'
      | 'user_last_owner'
      | 'user_self_status_change',
  ) {
    super(code);
  }
}
function hasControlCharacters(value: string) {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}
export function serviceUserSearchInput(q: unknown, after?: unknown) {
  if (
    typeof q !== 'string' ||
    q.trim().length < 3 ||
    q.trim().length > 64 ||
    hasControlCharacters(q)
  )
    throw new RangeError('Search must contain 3 to 64 characters.');
  if (
    after !== undefined &&
    (typeof after !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        after,
      ))
  )
    throw new RangeError('Invalid account cursor.');
  return {
    q: q.trim(),
    ...(after === undefined ? {} : { after: after.toLowerCase() }),
  };
}

export type InviteRedemption =
  | Readonly<{ status: 'redeemed'; role: 'streamer' }>
  | Readonly<{ status: 'already_streamer'; role: AccountRole }>
  | Readonly<{ status: 'invalid' }>;

export class ServiceStaffChangeError extends Error {
  public constructor(
    public readonly code:
      | 'staff_owner_required'
      | 'staff_target_not_found'
      | 'staff_version_conflict'
      | 'staff_last_owner'
      | 'staff_target_inactive',
  ) {
    super(code);
  }
}

export class AccountAccessStore {
  public constructor(private readonly db: Database) {}

  public async createServiceInvite(input: {
    actorAccountId: string;
    lifetimeDays: number;
    reason: string;
  }) {
    const reason = input.reason.trim();
    if (
      !reason ||
      reason.length > 1000 ||
      !Number.isInteger(input.lifetimeDays) ||
      input.lifetimeDays < 1 ||
      input.lifetimeDays > 365
    )
      throw new RangeError('Invalid invitation creation.');
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (actor?.role !== 'owner')
        throw new ServiceInviteError('invite_owner_required');
      const code = `BB-${randomBytes(24)
        .toString('hex')
        .toUpperCase()
        .match(/.{1,6}/g)!
        .join('-')}`;
      const id = randomUUID();
      const [invite] = await tx
        .insert(streamerInvites)
        .values({
          id,
          codeHash: hashSecret(code),
          expiresAt: sql`clock_timestamp() + (${input.lifetimeDays} * interval '1 day')`,
        })
        .returning({
          id: streamerInvites.id,
          createdAt: streamerInvites.createdAt,
          expiresAt: streamerInvites.expiresAt,
        });
      await tx.insert(serviceInviteAudit).values({
        id: randomUUID(),
        actorAccountId: input.actorAccountId,
        inviteId: id,
        action: 'created',
        reason,
        expiresAt: invite!.expiresAt,
      });
      return {
        id: invite!.id,
        createdAt: new Date(invite!.createdAt).toISOString(),
        expiresAt: new Date(invite!.expiresAt!).toISOString(),
        code,
      };
    });
  }

  public async revokeServiceInvite(input: {
    actorAccountId: string;
    inviteId: string;
    reason: string;
  }) {
    const reason = input.reason.trim();
    if (
      !reason ||
      reason.length > 1000 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        input.inviteId,
      )
    )
      throw new RangeError('Invalid invitation revocation.');
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (actor?.role !== 'owner')
        throw new ServiceInviteError('invite_owner_required');
      const [invite] = await tx
        .select({
          id: streamerInvites.id,
          redeemedAt: streamerInvites.redeemedAt,
          revokedAt: streamerInvites.revokedAt,
          expiresAt: streamerInvites.expiresAt,
        })
        .from(streamerInvites)
        .where(eq(streamerInvites.id, input.inviteId))
        .for('update');
      if (!invite) throw new ServiceInviteError('invite_not_found');
      if (invite.revokedAt !== null)
        return {
          id: invite.id,
          revokedAt: new Date(invite.revokedAt).toISOString(),
          changed: false,
        };
      if (invite.redeemedAt !== null)
        throw new ServiceInviteError('invite_already_redeemed');
      const [clock] = await tx
        .select({ now: sql<string>`clock_timestamp()::text` })
        .from(streamerInvites)
        .where(eq(streamerInvites.id, invite.id));
      const now = new Date(clock!.now).toISOString();
      if (
        invite.expiresAt !== null &&
        Date.parse(invite.expiresAt) <= Date.parse(now)
      )
        throw new ServiceInviteError('invite_expired');
      await tx
        .update(streamerInvites)
        .set({ revokedAt: now, updatedAt: now })
        .where(eq(streamerInvites.id, invite.id));
      await tx.insert(serviceInviteAudit).values({
        id: randomUUID(),
        actorAccountId: input.actorAccountId,
        inviteId: invite.id,
        action: 'revoked',
        reason,
        expiresAt: invite.expiresAt,
      });
      return { id: invite.id, revokedAt: now, changed: true };
    });
  }

  public async listServiceInvites(input: {
    actorAccountId: string;
    after?: string;
  }) {
    if (
      input.after !== undefined &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        input.after,
      )
    )
      throw new RangeError('Invalid invite cursor.');
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (actor?.role !== 'owner')
        throw new ServiceUserStatusError('user_owner_required');
      const rows = await tx
        .select({
          id: streamerInvites.id,
          createdAt: streamerInvites.createdAt,
          expiresAt: streamerInvites.expiresAt,
          redeemedAt: streamerInvites.redeemedAt,
          redeemedByAccountId: streamerInvites.redeemedByStreamerId,
          revokedAt: streamerInvites.revokedAt,
          status: sql<'active' | 'redeemed' | 'revoked' | 'expired'>`case
          when ${streamerInvites.revokedAt} is not null then 'revoked'
          when ${streamerInvites.redeemedAt} is not null then 'redeemed'
          when ${streamerInvites.expiresAt} is not null and ${streamerInvites.expiresAt} <= current_timestamp then 'expired'
          else 'active' end`,
        })
        .from(streamerInvites)
        .where(
          input.after === undefined
            ? undefined
            : gt(streamerInvites.id, input.after),
        )
        .orderBy(streamerInvites.id)
        .limit(26);
      const items = rows.slice(0, 25);
      return { items, nextCursor: rows.length > 25 ? items.at(-1)!.id : null };
    });
  }

  public async listServiceInviteAudit(input: {
    actorAccountId: string;
    limit: number;
    before?: string;
    inviteId?: string;
  }) {
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100)
      throw new RangeError('Invalid invite audit limit.');
    if (
      (input.before !== undefined && !uuid.test(input.before)) ||
      (input.inviteId !== undefined && !uuid.test(input.inviteId))
    )
      throw new RangeError('Invalid invite audit identifier.');
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (actor?.role !== 'owner')
        throw new ServiceInviteError('invite_owner_required');
      const cursor =
        input.before === undefined
          ? undefined
          : (
              await tx
                .select({
                  id: serviceInviteAudit.id,
                  inviteId: serviceInviteAudit.inviteId,
                  createdAt: serviceInviteAudit.createdAt,
                })
                .from(serviceInviteAudit)
                .where(eq(serviceInviteAudit.id, input.before))
            )[0];
      if (
        input.before !== undefined &&
        (!cursor ||
          (input.inviteId !== undefined &&
            cursor.inviteId !== input.inviteId.toLowerCase()))
      )
        throw new RangeError('Invalid invite audit cursor.');
      const rows = await tx
        .select({
          id: serviceInviteAudit.id,
          actorAccountId: serviceInviteAudit.actorAccountId,
          inviteId: serviceInviteAudit.inviteId,
          action: serviceInviteAudit.action,
          reason: serviceInviteAudit.reason,
          expiresAt: serviceInviteAudit.expiresAt,
          createdAt: serviceInviteAudit.createdAt,
        })
        .from(serviceInviteAudit)
        .where(
          and(
            input.inviteId === undefined
              ? undefined
              : eq(serviceInviteAudit.inviteId, input.inviteId),
            cursor === undefined
              ? undefined
              : or(
                  lt(serviceInviteAudit.createdAt, cursor.createdAt),
                  and(
                    eq(serviceInviteAudit.createdAt, cursor.createdAt),
                    lt(serviceInviteAudit.id, cursor.id),
                  ),
                ),
          ),
        )
        .orderBy(
          desc(serviceInviteAudit.createdAt),
          desc(serviceInviteAudit.id),
        )
        .limit(input.limit + 1);
      const items = rows.slice(0, input.limit);
      return {
        items,
        nextCursor: rows.length > input.limit ? items.at(-1)!.id : null,
      };
    });
  }

  public async listServiceUserStatusAudit(input: {
    actorAccountId: string;
    limit: number;
    before?: string;
    targetAccountId?: string;
  }) {
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100)
      throw new RangeError('Invalid audit page limit.');
    if (
      (input.before !== undefined && !uuid.test(input.before)) ||
      (input.targetAccountId !== undefined && !uuid.test(input.targetAccountId))
    )
      throw new RangeError('Invalid audit identifier.');
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (actor?.role !== 'owner')
        throw new ServiceUserStatusError('user_owner_required');
      const cursor =
        input.before === undefined
          ? undefined
          : (
              await tx
                .select()
                .from(serviceUserStatusAudit)
                .where(eq(serviceUserStatusAudit.id, input.before))
            )[0];
      if (
        input.before !== undefined &&
        (!cursor ||
          (input.targetAccountId !== undefined &&
            cursor.targetAccountId !== input.targetAccountId.toLowerCase()))
      )
        throw new RangeError('Invalid audit cursor.');
      const rows = await tx
        .select()
        .from(serviceUserStatusAudit)
        .where(
          and(
            input.targetAccountId === undefined
              ? undefined
              : eq(
                  serviceUserStatusAudit.targetAccountId,
                  input.targetAccountId,
                ),
            cursor === undefined
              ? undefined
              : or(
                  lt(serviceUserStatusAudit.createdAt, cursor.createdAt),
                  and(
                    eq(serviceUserStatusAudit.createdAt, cursor.createdAt),
                    lt(serviceUserStatusAudit.id, cursor.id),
                  ),
                ),
          ),
        )
        .orderBy(
          desc(serviceUserStatusAudit.createdAt),
          desc(serviceUserStatusAudit.id),
        )
        .limit(input.limit + 1);
      const items = rows.slice(0, input.limit);
      return {
        items,
        nextCursor: rows.length > input.limit ? items.at(-1)!.id : null,
      };
    });
  }

  public async getServiceUserStatus(input: {
    actorAccountId: string;
    targetAccountId: string;
  }) {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (
        !isServiceStaffRole(actor?.role) ||
        !hasServiceStaffPermission(actor.role, 'users:read')
      )
        throw new ServiceUserAccessError();
      const [target] = await tx
        .select({
          accountId: streamers.id,
          displayName: streamers.displayName,
          publicSlug: streamers.publicSlug,
          accountStatus: streamers.accountStatus,
          version: streamers.accountStatusVersion,
        })
        .from(streamers)
        .where(eq(streamers.id, input.targetAccountId));
      return target;
    });
  }

  public async changeServiceUserStatus(input: {
    actorAccountId: string;
    targetAccountId: string;
    status: 'active' | 'suspended';
    expectedVersion: bigint;
    reason: string;
  }) {
    const reason = input.reason.trim();
    if (
      !reason ||
      reason.length > 1000 ||
      input.expectedVersion < 0n ||
      (input.status !== 'active' && input.status !== 'suspended')
    )
      throw new RangeError('Invalid account status change.');
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      // Same lock as staff mutations, across all API instances.
      await tx.execute(sql`select pg_advisory_xact_lock(71842, 1)`);
      const owners = await tx
        .select({ id: accountAccess.streamerId })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.serviceStaffRole, 'owner'),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('update');
      if (!owners.some((owner) => owner.id === input.actorAccountId))
        throw new ServiceUserStatusError('user_owner_required');
      const [target] = await tx
        .select({
          status: streamers.accountStatus,
          version: streamers.accountStatusVersion,
        })
        .from(streamers)
        .where(eq(streamers.id, input.targetAccountId))
        .for('update');
      if (!target) throw new ServiceUserStatusError('user_target_not_found');
      if (target.version !== input.expectedVersion)
        throw new ServiceUserStatusError('user_status_version_conflict');
      if (target.status === 'closed')
        throw new ServiceUserStatusError('user_target_closed');
      if (
        input.status !== 'active' &&
        owners.length === 1 &&
        owners[0]!.id === input.targetAccountId
      )
        throw new ServiceUserStatusError('user_last_owner');
      if (input.actorAccountId === input.targetAccountId)
        throw new ServiceUserStatusError('user_self_status_change');
      if (target.status === input.status)
        return {
          status: target.status,
          version: target.version,
          changed: false,
        };
      const version = target.version + 1n;
      await tx
        .update(streamers)
        .set({
          accountStatus: input.status,
          accountStatusVersion: version,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(streamers.id, input.targetAccountId));
      // Delete on both suspend and restore: no old token may revive later.
      await tx
        .delete(dashboardSessions)
        .where(eq(dashboardSessions.streamerId, input.targetAccountId));
      await tx.insert(serviceUserStatusAudit).values({
        id: randomUUID(),
        actorAccountId: input.actorAccountId,
        targetAccountId: input.targetAccountId,
        previousStatus: target.status,
        nextStatus: input.status,
        previousVersion: target.version,
        nextVersion: version,
        reason,
      });
      return { status: input.status, version, changed: true };
    });
  }

  public async searchServiceUsers(input: {
    actorAccountId: string;
    q: string;
    after?: string;
  }) {
    const query = serviceUserSearchInput(input.q, input.after);
    const exactId =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        query.q,
      );
    // Escape LIKE metacharacters: support search is literal prefix matching,
    // never an unbounded wildcard query supplied by the browser.
    const prefix = query.q.replace(/[\\%_]/g, '\\$&') + '%';
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (
        !isServiceStaffRole(actor?.role) ||
        !hasServiceStaffPermission(actor.role, 'users:read')
      )
        throw new ServiceUserAccessError();
      const rows = await tx
        .select({
          accountId: streamers.id,
          displayName: streamers.displayName,
          publicSlug: streamers.publicSlug,
          twitchLogin: streamers.twitchLogin,
          accountStatus: streamers.accountStatus,
          accessRole: accountAccess.role,
        })
        .from(streamers)
        .leftJoin(accountAccess, eq(accountAccess.streamerId, streamers.id))
        .where(
          and(
            exactId
              ? eq(streamers.id, query.q)
              : or(
                  sql`${streamers.displayName} ilike ${prefix} escape '\\'`,
                  sql`${streamers.publicSlug} ilike ${prefix} escape '\\'`,
                  sql`${streamers.twitchLogin} ilike ${prefix} escape '\\'`,
                ),
            query.after === undefined
              ? undefined
              : gt(streamers.id, query.after),
          ),
        )
        .orderBy(streamers.id)
        .limit(26);
      const items = rows.slice(0, 25);
      return {
        items,
        nextCursor: rows.length > 25 ? items.at(-1)!.accountId : null,
      };
    });
  }

  public async listServiceStaffAudit(input: {
    actorAccountId: string;
    limit: number;
    before?: string;
    targetAccountId?: string;
  }) {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100)
      throw new RangeError('Invalid audit page limit.');
    return this.db.transaction(async (tx) => {
      const [actor] = await tx
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.actorAccountId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (actor?.role !== 'owner')
        throw new ServiceStaffChangeError('staff_owner_required');
      const cursor =
        input.before === undefined
          ? undefined
          : (
              await tx
                .select()
                .from(serviceStaffAudit)
                .where(eq(serviceStaffAudit.id, input.before))
            )[0];
      if (
        input.before !== undefined &&
        (cursor === undefined ||
          (input.targetAccountId !== undefined &&
            cursor.targetAccountId !== input.targetAccountId))
      )
        throw new RangeError('Invalid audit cursor.');
      const rows = await tx
        .select()
        .from(serviceStaffAudit)
        .where(
          and(
            input.targetAccountId === undefined
              ? undefined
              : eq(serviceStaffAudit.targetAccountId, input.targetAccountId),
            cursor === undefined
              ? undefined
              : or(
                  lt(serviceStaffAudit.createdAt, cursor.createdAt),
                  and(
                    eq(serviceStaffAudit.createdAt, cursor.createdAt),
                    lt(serviceStaffAudit.id, cursor.id),
                  ),
                ),
          ),
        )
        .orderBy(desc(serviceStaffAudit.createdAt), desc(serviceStaffAudit.id))
        .limit(input.limit + 1);
      const items = rows.slice(0, input.limit);
      return {
        items,
        nextCursor: rows.length > input.limit ? items.at(-1)!.id : null,
      };
    });
  }

  public async getServiceStaffAccount(accountId: string) {
    const [row] = await this.db
      .select({
        accountId: accountAccess.streamerId,
        displayName: streamers.displayName,
        publicSlug: streamers.publicSlug,
        accountStatus: streamers.accountStatus,
        role: accountAccess.serviceStaffRole,
        version: accountAccess.serviceStaffVersion,
      })
      .from(accountAccess)
      .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
      .where(eq(accountAccess.streamerId, accountId));
    return row;
  }

  public async changeServiceStaffRole(input: {
    actorAccountId: string;
    targetAccountId: string;
    role: ServiceStaffRole | null;
    expectedVersion: bigint;
    reason: string;
  }) {
    const reason = input.reason.trim();
    if (
      reason.length < 1 ||
      reason.length > 1000 ||
      input.expectedVersion < 0n ||
      (input.role !== null && !isServiceStaffRole(input.role))
    )
      throw new RangeError('Invalid staff change input.');
    return this.db.transaction(async (tx) => {
      // Shared across API replicas; serialize owner-set mutations and lock active
      // owners against concurrent account-status changes until commit.
      await tx.execute(sql`select pg_advisory_xact_lock(71842, 1)`);
      const owners = await tx
        .select({ id: accountAccess.streamerId })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.serviceStaffRole, 'owner'),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('update');
      if (!owners.some((owner) => owner.id === input.actorAccountId))
        throw new ServiceStaffChangeError('staff_owner_required');
      const [target] = await tx
        .select({
          role: accountAccess.serviceStaffRole,
          version: accountAccess.serviceStaffVersion,
          status: streamers.accountStatus,
        })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(eq(accountAccess.streamerId, input.targetAccountId))
        .for('update');
      if (target === undefined)
        throw new ServiceStaffChangeError('staff_target_not_found');
      if (target.version !== input.expectedVersion)
        throw new ServiceStaffChangeError('staff_version_conflict');
      if (input.role !== null && target.status !== 'active')
        throw new ServiceStaffChangeError('staff_target_inactive');
      if (
        target.role === 'owner' &&
        target.status === 'active' &&
        input.role !== 'owner' &&
        owners.length <= 1
      )
        throw new ServiceStaffChangeError('staff_last_owner');
      if (target.role === input.role)
        return { role: input.role, version: target.version, changed: false };
      const version = target.version + 1n;
      await tx
        .update(accountAccess)
        .set({
          serviceStaffRole: input.role,
          serviceStaffVersion: version,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(accountAccess.streamerId, input.targetAccountId));
      await tx.insert(serviceStaffAudit).values({
        id: randomUUID(),
        actorAccountId: input.actorAccountId,
        targetAccountId: input.targetAccountId,
        previousRole: target.role,
        nextRole: input.role,
        previousVersion: target.version,
        nextVersion: version,
        reason,
      });
      return { role: input.role, version, changed: true };
    });
  }

  public async getServiceStaffRole(
    accountId: string,
  ): Promise<ServiceStaffRole | undefined> {
    const [row] = await this.db
      .select({ role: accountAccess.serviceStaffRole })
      .from(accountAccess)
      .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
      .where(
        and(
          eq(accountAccess.streamerId, accountId),
          eq(streamers.accountStatus, 'active'),
        ),
      );
    return isServiceStaffRole(row?.role) ? row.role : undefined;
  }

  public async ensureMember(streamerId: string, now: string): Promise<void> {
    await this.db
      .insert(accountAccess)
      .values({ streamerId, role: 'member', createdAt: now, updatedAt: now })
      .onConflictDoNothing({ target: accountAccess.streamerId });
  }

  public async redeemStreamerInvite(input: {
    streamerId: string;
    code: string;
    now: string;
  }): Promise<InviteRedemption> {
    return this.db.transaction(async (transaction) => {
      const [current] = await transaction
        .select({ role: accountAccess.role })
        .from(accountAccess)
        .where(eq(accountAccess.streamerId, input.streamerId));
      if (current?.role === 'streamer' || current?.role === 'operator') {
        return { status: 'already_streamer', role: current.role };
      }

      const [invite] = await transaction
        .update(streamerInvites)
        .set({
          redeemedByStreamerId: input.streamerId,
          redeemedAt: input.now,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(streamerInvites.codeHash, hashSecret(input.code)),
            isNull(streamerInvites.redeemedAt),
            isNull(streamerInvites.revokedAt),
            or(
              isNull(streamerInvites.expiresAt),
              gt(streamerInvites.expiresAt, input.now),
            ),
          ),
        )
        .returning({ id: streamerInvites.id });
      if (invite === undefined) return { status: 'invalid' };

      await transaction
        .insert(accountAccess)
        .values({
          streamerId: input.streamerId,
          role: 'streamer',
          streamerGrantedAt: input.now,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoUpdate({
          target: accountAccess.streamerId,
          set: {
            role: 'streamer',
            streamerGrantedAt: input.now,
            updatedAt: input.now,
          },
        });
      return { status: 'redeemed', role: 'streamer' };
    });
  }

  public async createStreamerInvite(input: {
    code: string;
    expiresAt?: string;
    now: string;
  }): Promise<string> {
    const id = randomUUID();
    await this.db.insert(streamerInvites).values({
      id,
      codeHash: hashSecret(input.code),
      expiresAt: input.expiresAt,
      createdAt: input.now,
      updatedAt: input.now,
    });
    return id;
  }
}
