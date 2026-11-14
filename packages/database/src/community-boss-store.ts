import { randomUUID } from 'node:crypto';
import {
  calculateMaximumHp,
  type ProgressionPolicy,
} from '@boss-battle/domain';
import { and, desc, eq, ilike, lt, or, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  accountAccess,
  communityBosses,
  serviceCommunityBossAudit,
  streamers,
  type StoredBossAppearance,
} from './schema.js';
import {
  restoreProgressionPolicy,
  storeProgressionPolicy,
} from './serialization.js';

export type CommunityBossStatus = 'draft' | 'pending' | 'approved' | 'rejected';

export type CommunityBoss = Readonly<{
  id: string;
  authorStreamerId: string;
  authorDisplayName: string;
  name: string;
  description: string;
  baseMaximumHp: bigint;
  progressionPolicy: ProgressionPolicy;
  appearance: StoredBossAppearance;
  status: CommunityBossStatus;
  moderationNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}>;

export type CommunityBossCatalogPage = Readonly<{
  items: readonly CommunityBoss[];
  nextCursor: Readonly<{ publishedAt: string; id: string }> | null;
}>;

export type CommunityBossModerationPage = Readonly<{
  items: readonly CommunityBoss[];
  nextCursor: Readonly<{ submittedAt: string; id: string }> | null;
}>;

export type ServiceCommunityBossPage = Readonly<{
  items: readonly Readonly<{
    id: string;
    authorStreamerId: string;
    authorDisplayName: string;
    name: string;
    description: string;
    baseMaximumHp: bigint;
    version: bigint;
    submittedAt: string | null;
  }>[];
  nextCursor: Readonly<{ submittedAt: string; id: string }> | null;
}>;

export class ServiceCommunityBossAccessError extends Error {
  public constructor() {
    super('Service content access is no longer available.');
    this.name = 'ServiceCommunityBossAccessError';
  }
}

export class CommunityBossNotFoundError extends Error {
  public constructor() {
    super('Community boss was not found.');
    this.name = 'CommunityBossNotFoundError';
  }
}

export class CommunityBossStateError extends Error {
  public constructor(public readonly status: CommunityBossStatus) {
    super(`Community boss cannot be changed from the ${status} state.`);
    this.name = 'CommunityBossStateError';
  }
}

export class CommunityBossVersionConflictError extends Error {
  public constructor(public readonly currentVersion: bigint) {
    super('Community boss version does not match the expected version.');
    this.name = 'CommunityBossVersionConflictError';
  }
}

export class CommunityBossStore {
  public constructor(private readonly db: Database) {}

  public async listServiceDecisionHistory(input: {
    actorAccountId: string;
    bossId: string;
    beforeVersion?: bigint;
  }) {
    if (
      input.beforeVersion !== undefined &&
      (input.beforeVersion < 1n || input.beforeVersion > 9223372036854775807n)
    )
      throw new RangeError('Invalid decision history cursor.');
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
      if (actor?.role !== 'owner' && actor?.role !== 'content')
        throw new ServiceCommunityBossAccessError();
      const rows = await tx
        .select()
        .from(serviceCommunityBossAudit)
        .where(
          and(
            eq(serviceCommunityBossAudit.bossId, input.bossId),
            input.beforeVersion === undefined
              ? undefined
              : lt(
                  serviceCommunityBossAudit.previousVersion,
                  input.beforeVersion,
                ),
          ),
        )
        .orderBy(desc(serviceCommunityBossAudit.previousVersion))
        .limit(26);
      const items = rows.slice(0, 25);
      return {
        items,
        nextCursor: rows.length > 25 ? items.at(-1)!.previousVersion : null,
      };
    });
  }

  public async listServicePending(input: {
    actorAccountId: string;
    before?: Readonly<{ submittedAt: string; id: string }>;
  }): Promise<ServiceCommunityBossPage> {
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
      if (actor?.role !== 'owner' && actor?.role !== 'content')
        throw new ServiceCommunityBossAccessError();

      const conditions = [eq(communityBosses.status, 'pending')];
      if (input.before)
        conditions.push(
          or(
            lt(communityBosses.submittedAt, input.before.submittedAt),
            and(
              eq(communityBosses.submittedAt, input.before.submittedAt),
              lt(communityBosses.id, input.before.id),
            ),
          )!,
        );
      const rows = await tx
        .select({
          id: communityBosses.id,
          authorStreamerId: communityBosses.authorStreamerId,
          authorDisplayName: streamers.displayName,
          name: communityBosses.name,
          description: communityBosses.description,
          baseMaximumHp: communityBosses.baseMaximumHp,
          version: communityBosses.version,
          submittedAt: communityBosses.submittedAt,
        })
        .from(communityBosses)
        .innerJoin(
          streamers,
          eq(streamers.id, communityBosses.authorStreamerId),
        )
        .where(and(...conditions))
        .orderBy(desc(communityBosses.submittedAt), desc(communityBosses.id))
        .limit(26);
      const items = rows.slice(0, 25);
      const last = items.at(-1);
      return {
        items,
        nextCursor:
          rows.length > 25 && last?.submittedAt
            ? { submittedAt: last.submittedAt, id: last.id }
            : null,
      };
    });
  }

  public async listCatalog(input: {
    search?: string;
    limit: number;
    before?: Readonly<{ publishedAt: string; id: string }>;
  }): Promise<CommunityBossCatalogPage> {
    const limit = Math.max(1, Math.min(input.limit, 50));
    const search = input.search?.trim().slice(0, 80);
    const conditions = [eq(communityBosses.status, 'approved')];
    if (search) {
      conditions.push(
        or(
          ilike(communityBosses.name, `%${search}%`),
          ilike(communityBosses.description, `%${search}%`),
        )!,
      );
    }
    if (input.before !== undefined) {
      conditions.push(
        or(
          lt(communityBosses.publishedAt, input.before.publishedAt),
          and(
            eq(communityBosses.publishedAt, input.before.publishedAt),
            lt(communityBosses.id, input.before.id),
          ),
        )!,
      );
    }

    const rows = await this.db
      .select(selection)
      .from(communityBosses)
      .innerJoin(streamers, eq(streamers.id, communityBosses.authorStreamerId))
      .where(and(...conditions))
      .orderBy(desc(communityBosses.publishedAt), desc(communityBosses.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows.at(-1);
    return {
      items: pageRows.map(mapCommunityBoss),
      nextCursor:
        hasMore && last?.publishedAt
          ? { publishedAt: last.publishedAt, id: last.id }
          : null,
    };
  }

  public async listOwned(
    authorStreamerId: string,
  ): Promise<readonly CommunityBoss[]> {
    const rows = await this.db
      .select(selection)
      .from(communityBosses)
      .innerJoin(streamers, eq(streamers.id, communityBosses.authorStreamerId))
      .where(eq(communityBosses.authorStreamerId, authorStreamerId))
      .orderBy(desc(communityBosses.updatedAt), desc(communityBosses.id));
    return rows.map(mapCommunityBoss);
  }

  public async getVisible(input: {
    id: string;
    requesterStreamerId: string;
    canModerate: boolean;
  }): Promise<CommunityBoss> {
    const [row] = await this.db
      .select(selection)
      .from(communityBosses)
      .innerJoin(streamers, eq(streamers.id, communityBosses.authorStreamerId))
      .where(
        and(
          eq(communityBosses.id, input.id),
          input.canModerate
            ? undefined
            : or(
                eq(communityBosses.status, 'approved'),
                eq(communityBosses.authorStreamerId, input.requesterStreamerId),
              ),
        ),
      );
    if (row === undefined) throw new CommunityBossNotFoundError();
    return mapCommunityBoss(row);
  }

  public async listPending(input: {
    limit: number;
    before?: Readonly<{ submittedAt: string; id: string }>;
  }): Promise<CommunityBossModerationPage> {
    const limit = Math.max(1, Math.min(input.limit, 50));
    const conditions = [eq(communityBosses.status, 'pending')];
    if (input.before !== undefined) {
      conditions.push(
        or(
          lt(communityBosses.submittedAt, input.before.submittedAt),
          and(
            eq(communityBosses.submittedAt, input.before.submittedAt),
            lt(communityBosses.id, input.before.id),
          ),
        )!,
      );
    }
    const rows = await this.db
      .select(selection)
      .from(communityBosses)
      .innerJoin(streamers, eq(streamers.id, communityBosses.authorStreamerId))
      .where(and(...conditions))
      .orderBy(desc(communityBosses.submittedAt), desc(communityBosses.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows.at(-1);
    return {
      items: pageRows.map(mapCommunityBoss),
      nextCursor:
        hasMore && last?.submittedAt
          ? { submittedAt: last.submittedAt, id: last.id }
          : null,
    };
  }

  public async createDraft(input: {
    authorStreamerId: string;
    name: string;
    description?: string;
    baseMaximumHp: bigint;
    progressionPolicy: ProgressionPolicy;
    appearance?: StoredBossAppearance;
    now: string;
  }): Promise<CommunityBoss> {
    validateContent(input);
    const id = randomUUID();
    await this.db.insert(communityBosses).values({
      id,
      authorStreamerId: input.authorStreamerId,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      baseMaximumHp: input.baseMaximumHp,
      progressionPolicy: storeProgressionPolicy(input.progressionPolicy),
      appearance: input.appearance,
      createdAt: input.now,
      updatedAt: input.now,
    });
    return this.requireOwned(id, input.authorStreamerId);
  }

  public async updateDraft(input: {
    id: string;
    authorStreamerId: string;
    name: string;
    description?: string;
    baseMaximumHp: bigint;
    progressionPolicy: ProgressionPolicy;
    appearance?: StoredBossAppearance;
    expectedVersion: bigint;
    now: string;
  }): Promise<CommunityBoss> {
    validateContent(input);
    return this.db.transaction(async (transaction) => {
      const current = await lockOwned(
        transaction,
        input.id,
        input.authorStreamerId,
      );
      assertVersion(current.version, input.expectedVersion);
      const status = readStatus(current.status);
      if (status !== 'draft' && status !== 'rejected') {
        throw new CommunityBossStateError(status);
      }
      await transaction
        .update(communityBosses)
        .set({
          name: input.name.trim(),
          description: input.description?.trim() ?? '',
          baseMaximumHp: input.baseMaximumHp,
          progressionPolicy: storeProgressionPolicy(input.progressionPolicy),
          ...(input.appearance === undefined
            ? {}
            : { appearance: input.appearance }),
          status: 'draft',
          moderationNote: null,
          submittedAt: null,
          reviewedAt: null,
          publishedAt: null,
          reviewedByStreamerId: null,
          version: current.version + 1n,
          updatedAt: input.now,
        })
        .where(eq(communityBosses.id, input.id));
      return requireOwned(transaction, input.id, input.authorStreamerId);
    });
  }

  public async submit(input: {
    id: string;
    authorStreamerId: string;
    expectedVersion: bigint;
    now: string;
  }): Promise<CommunityBoss> {
    return this.db.transaction(async (transaction) => {
      const current = await lockOwned(
        transaction,
        input.id,
        input.authorStreamerId,
      );
      assertVersion(current.version, input.expectedVersion);
      const status = readStatus(current.status);
      if (status !== 'draft' && status !== 'rejected') {
        throw new CommunityBossStateError(status);
      }
      await transaction
        .update(communityBosses)
        .set({
          status: 'pending',
          moderationNote: null,
          submittedAt: input.now,
          reviewedAt: null,
          publishedAt: null,
          reviewedByStreamerId: null,
          version: current.version + 1n,
          updatedAt: input.now,
        })
        .where(eq(communityBosses.id, input.id));
      return requireOwned(transaction, input.id, input.authorStreamerId);
    });
  }

  public async moderate(input: {
    id: string;
    reviewerStreamerId: string;
    decision: 'approve' | 'reject';
    note?: string;
    expectedVersion: bigint;
    now: string;
  }): Promise<CommunityBoss> {
    const note = input.note?.trim() ?? '';
    if (note.length > 1_000) {
      throw new RangeError(
        'Moderation note may contain at most 1000 characters.',
      );
    }
    if (input.decision === 'reject' && note.length === 0) {
      throw new RangeError(
        'A moderation note is required when rejecting a boss.',
      );
    }
    return this.db.transaction(async (transaction) => {
      await transaction.execute(sql`set local statement_timeout = '5s'`);
      const [actor] = await transaction
        .select({ role: accountAccess.serviceStaffRole })
        .from(accountAccess)
        .innerJoin(streamers, eq(streamers.id, accountAccess.streamerId))
        .where(
          and(
            eq(accountAccess.streamerId, input.reviewerStreamerId),
            eq(streamers.accountStatus, 'active'),
          ),
        )
        .for('share');
      if (actor?.role !== 'owner' && actor?.role !== 'content')
        throw new ServiceCommunityBossAccessError();
      const [current] = await transaction
        .select()
        .from(communityBosses)
        .where(eq(communityBosses.id, input.id))
        .for('update');
      if (current === undefined) throw new CommunityBossNotFoundError();
      assertVersion(current.version, input.expectedVersion);
      const status = readStatus(current.status);
      if (status !== 'pending') throw new CommunityBossStateError(status);

      await transaction
        .update(communityBosses)
        .set({
          status: input.decision === 'approve' ? 'approved' : 'rejected',
          moderationNote: note || null,
          reviewedAt: input.now,
          publishedAt: input.decision === 'approve' ? input.now : null,
          reviewedByStreamerId: input.reviewerStreamerId,
          version: current.version + 1n,
          updatedAt: input.now,
        })
        .where(eq(communityBosses.id, input.id));
      await transaction.insert(serviceCommunityBossAudit).values({
        id: randomUUID(),
        bossId: current.id,
        actorAccountId: input.reviewerStreamerId,
        authorAccountId: current.authorStreamerId,
        decision: input.decision,
        note: note || null,
        previousVersion: current.version,
        nextVersion: current.version + 1n,
        submission: {
          name: current.name,
          description: current.description,
          baseMaximumHp: current.baseMaximumHp.toString(),
          progressionPolicy: current.progressionPolicy,
          appearance: current.appearance,
          submittedAt: current.submittedAt,
        },
        createdAt: input.now,
      });
      return requireAny(transaction, input.id);
    });
  }

  private requireOwned(
    id: string,
    authorStreamerId: string,
  ): Promise<CommunityBoss> {
    return requireOwned(this.db, id, authorStreamerId);
  }
}

const selection = {
  id: communityBosses.id,
  authorStreamerId: communityBosses.authorStreamerId,
  authorDisplayName: streamers.displayName,
  name: communityBosses.name,
  description: communityBosses.description,
  baseMaximumHp: communityBosses.baseMaximumHp,
  progressionPolicy: communityBosses.progressionPolicy,
  appearance: communityBosses.appearance,
  status: communityBosses.status,
  moderationNote: communityBosses.moderationNote,
  submittedAt: communityBosses.submittedAt,
  reviewedAt: communityBosses.reviewedAt,
  publishedAt: communityBosses.publishedAt,
  version: communityBosses.version,
  createdAt: communityBosses.createdAt,
  updatedAt: communityBosses.updatedAt,
};

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Queryable = Database | Transaction;

async function lockOwned(
  transaction: Transaction,
  id: string,
  authorStreamerId: string,
) {
  const [row] = await transaction
    .select()
    .from(communityBosses)
    .where(
      and(
        eq(communityBosses.id, id),
        eq(communityBosses.authorStreamerId, authorStreamerId),
      ),
    )
    .for('update');
  if (row === undefined) throw new CommunityBossNotFoundError();
  return row;
}

async function requireOwned(
  queryable: Queryable,
  id: string,
  authorStreamerId: string,
): Promise<CommunityBoss> {
  const [row] = await queryable
    .select(selection)
    .from(communityBosses)
    .innerJoin(streamers, eq(streamers.id, communityBosses.authorStreamerId))
    .where(
      and(
        eq(communityBosses.id, id),
        eq(communityBosses.authorStreamerId, authorStreamerId),
      ),
    );
  if (row === undefined) throw new CommunityBossNotFoundError();
  return mapCommunityBoss(row);
}

async function requireAny(
  queryable: Queryable,
  id: string,
): Promise<CommunityBoss> {
  const [row] = await queryable
    .select(selection)
    .from(communityBosses)
    .innerJoin(streamers, eq(streamers.id, communityBosses.authorStreamerId))
    .where(eq(communityBosses.id, id));
  if (row === undefined) throw new CommunityBossNotFoundError();
  return mapCommunityBoss(row);
}

type CommunityBossRow = Pick<
  typeof communityBosses.$inferSelect,
  | 'id'
  | 'authorStreamerId'
  | 'name'
  | 'description'
  | 'baseMaximumHp'
  | 'progressionPolicy'
  | 'appearance'
  | 'status'
  | 'moderationNote'
  | 'submittedAt'
  | 'reviewedAt'
  | 'publishedAt'
  | 'version'
  | 'createdAt'
  | 'updatedAt'
> & { authorDisplayName: string };

function mapCommunityBoss(row: CommunityBossRow): CommunityBoss {
  return {
    ...row,
    progressionPolicy: restoreProgressionPolicy(row.progressionPolicy),
    status: readStatus(row.status),
  };
}

function validateContent(input: {
  name: string;
  description?: string;
  baseMaximumHp: bigint;
  progressionPolicy: ProgressionPolicy;
}): void {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) {
    throw new RangeError('Boss name must contain between 2 and 80 characters.');
  }
  if ((input.description?.trim().length ?? 0) > 1_000) {
    throw new RangeError(
      'Boss description may contain at most 1000 characters.',
    );
  }
  calculateMaximumHp(input.baseMaximumHp, 1, input.progressionPolicy);
}

function assertVersion(current: bigint, expected: bigint): void {
  if (current !== expected) {
    throw new CommunityBossVersionConflictError(current);
  }
}

function readStatus(value: string): CommunityBossStatus {
  if (
    value === 'draft' ||
    value === 'pending' ||
    value === 'approved' ||
    value === 'rejected'
  ) {
    return value;
  }
  throw new TypeError(`Unsupported community boss status: ${value}.`);
}
