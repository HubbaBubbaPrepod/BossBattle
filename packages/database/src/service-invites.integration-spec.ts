import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountAccessStore } from './account-access-store.js';
import { createDatabase } from './client.js';
import {
  accountAccess,
  streamerInvites,
  streamers,
  serviceInviteAudit,
} from './schema.js';
import { hashSecret } from './auth-store.js';
const url =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
if (!new URL(url).pathname.endsWith('_test'))
  throw new Error('Disposable *_test database required.');
const { db, client } = createDatabase(url);
const store = new AccountAccessStore(db);
async function actor(role: string | null = 'owner', status = 'active') {
  const id = randomUUID();
  await db
    .insert(streamers)
    .values({ id, publicSlug: id, accountStatus: status });
  await db
    .insert(accountAccess)
    .values({ streamerId: id, serviceStaffRole: role });
  return id;
}
describe('service invitation directory', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table streamers, streamer_invites, service_invite_audit cascade`,
    );
  });
  afterAll(async () => {
    await client.end();
  });
  it('creates high-entropy one-time codes, stores only the hash and audits create/revoke atomically', async () => {
    const owner = await actor();
    const first = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 7,
      reason: '  closed beta  ',
    });
    const second = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 1,
      reason: 'second',
    });
    expect(first.code).toMatch(/^BB-(?:[0-9A-F]{6}-){7}[0-9A-F]{6}$/);
    expect(second.code).not.toBe(first.code);
    const [stored] = await db
      .select()
      .from(streamerInvites)
      .where(eq(streamerInvites.id, first.id));
    expect(stored!.codeHash).toBe(hashSecret(first.code));
    expect(JSON.stringify(stored)).not.toContain(first.code);
    expect(
      Date.parse(first.expiresAt) - Date.parse(first.createdAt),
    ).toBeGreaterThanOrEqual(7 * 86400000 - 1000);
    const revoke = await store.revokeServiceInvite({
      actorAccountId: owner,
      inviteId: first.id,
      reason: '  wrong recipient  ',
    });
    expect(revoke.changed).toBe(true);
    expect(
      await store.revokeServiceInvite({
        actorAccountId: owner,
        inviteId: first.id,
        reason: 'retry',
      }),
    ).toEqual({ ...revoke, changed: false });
    const audit = await db
      .select()
      .from(serviceInviteAudit)
      .where(eq(serviceInviteAudit.inviteId, first.id));
    expect(audit.map((row) => row.action).sort()).toEqual([
      'created',
      'revoked',
    ]);
    expect(audit.find((row) => row.action === 'created')!.reason).toBe(
      'closed beta',
    );
    expect(audit.find((row) => row.action === 'revoked')!.reason).toBe(
      'wrong recipient',
    );
    expect(JSON.stringify(audit)).not.toContain(first.code);
    await db.delete(streamers).where(eq(streamers.id, owner));
    expect(
      await db
        .select()
        .from(serviceInviteAudit)
        .where(eq(serviceInviteAudit.inviteId, first.id)),
    ).toHaveLength(2);
  });
  it.each([null, 'support', 'content', 'analyst'])(
    'denies invite issuance and revoke for %s',
    async (role) => {
      const owner = await actor(),
        forbidden = await actor(role);
      const invite = await store.createServiceInvite({
        actorAccountId: owner,
        lifetimeDays: 7,
        reason: 'beta',
      });
      await expect(
        store.createServiceInvite({
          actorAccountId: forbidden,
          lifetimeDays: 7,
          reason: 'beta',
        }),
      ).rejects.toThrow('invite_owner_required');
      await expect(
        store.revokeServiceInvite({
          actorAccountId: forbidden,
          inviteId: invite.id,
          reason: 'beta',
        }),
      ).rejects.toThrow('invite_owner_required');
      expect(await db.select().from(serviceInviteAudit)).toHaveLength(1);
    },
  );
  it('rechecks inactive and revoked mutation actors', async () => {
    const owner = await actor();
    const invite = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 7,
      reason: 'beta',
    });
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, owner));
    await expect(
      store.createServiceInvite({
        actorAccountId: owner,
        lifetimeDays: 7,
        reason: 'beta',
      }),
    ).rejects.toThrow('invite_owner_required');
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'owner' })
      .where(eq(accountAccess.streamerId, owner));
    await db
      .update(streamers)
      .set({ accountStatus: 'suspended' })
      .where(eq(streamers.id, owner));
    await expect(
      store.revokeServiceInvite({
        actorAccountId: owner,
        inviteId: invite.id,
        reason: 'beta',
      }),
    ).rejects.toThrow('invite_owner_required');
  });
  it('rejects missing, expired and used invites without revoking streamer access', async () => {
    const owner = await actor(),
      viewer = await actor(null);
    const used = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 7,
      reason: 'beta',
    });
    expect(
      await store.redeemStreamerInvite({
        streamerId: viewer,
        code: used.code,
        now: new Date().toISOString(),
      }),
    ).toEqual({ status: 'redeemed', role: 'streamer' });
    await expect(
      store.revokeServiceInvite({
        actorAccountId: owner,
        inviteId: used.id,
        reason: 'cancel',
      }),
    ).rejects.toThrow('invite_already_redeemed');
    expect(
      (
        await db
          .select()
          .from(accountAccess)
          .where(eq(accountAccess.streamerId, viewer))
      )[0]!.role,
    ).toBe('streamer');
    await expect(
      store.revokeServiceInvite({
        actorAccountId: owner,
        inviteId: randomUUID(),
        reason: 'cancel',
      }),
    ).rejects.toThrow('invite_not_found');
    const expired = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 7,
      reason: 'beta',
    });
    await db
      .update(streamerInvites)
      .set({ expiresAt: '2000-01-01T00:00:00Z' })
      .where(eq(streamerInvites.id, expired.id));
    await expect(
      store.revokeServiceInvite({
        actorAccountId: owner,
        inviteId: expired.id,
        reason: 'cancel',
      }),
    ).rejects.toThrow('invite_expired');
    expect(
      (await db.select().from(serviceInviteAudit)).every(
        (row) => row.action === 'created',
      ),
    ).toBe(true);
  });
  it('serializes revocation against redemption so exactly one can win', async () => {
    const owner = await actor(),
      viewer = await actor(null);
    const invite = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 7,
      reason: 'beta',
    });
    const [revoke, redeem] = await Promise.allSettled([
      store.revokeServiceInvite({
        actorAccountId: owner,
        inviteId: invite.id,
        reason: 'cancel',
      }),
      store.redeemStreamerInvite({
        streamerId: viewer,
        code: invite.code,
        now: new Date().toISOString(),
      }),
    ]);
    const [row] = await db
      .select()
      .from(streamerInvites)
      .where(eq(streamerInvites.id, invite.id));
    expect(row!.revokedAt !== null).not.toBe(row!.redeemedAt !== null);
    if (row!.revokedAt) {
      expect(revoke.status).toBe('fulfilled');
      expect(redeem).toMatchObject({
        status: 'fulfilled',
        value: { status: 'invalid' },
      });
    } else {
      expect(redeem).toMatchObject({
        status: 'fulfilled',
        value: { status: 'redeemed' },
      });
      expect(revoke.status).toBe('rejected');
    }
  });
  it('records only one decision for concurrent duplicate revocations and prevents later redemption', async () => {
    const owner = await actor(),
      viewer = await actor(null);
    const invite = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 365,
      reason: 'beta',
    });
    const results = await Promise.all(
      [1, 2].map(() =>
        store.revokeServiceInvite({
          actorAccountId: owner,
          inviteId: invite.id,
          reason: 'cancel',
        }),
      ),
    );
    expect(
      results.map((row) => row.changed).sort((a, b) => Number(a) - Number(b)),
    ).toEqual([false, true]);
    expect(results[0]!.revokedAt).toBe(results[1]!.revokedAt);
    expect(
      await store.redeemStreamerInvite({
        streamerId: viewer,
        code: invite.code,
        now: new Date().toISOString(),
      }),
    ).toEqual({ status: 'invalid' });
    expect(
      (await db.select().from(serviceInviteAudit)).filter(
        (row) => row.action === 'revoked',
      ),
    ).toHaveLength(1);
  });
  it('rolls back both creation and revocation when the audit write fails', async () => {
    const owner = await actor();
    const invite = await store.createServiceInvite({
      actorAccountId: owner,
      lifetimeDays: 7,
      reason: 'beta',
    });
    await db.execute(
      sql`alter table service_invite_audit add constraint test_invite_audit_failure check (reason <> 'force failure')`,
    );
    try {
      await expect(
        store.createServiceInvite({
          actorAccountId: owner,
          lifetimeDays: 7,
          reason: 'force failure',
        }),
      ).rejects.toThrow();
      await expect(
        store.revokeServiceInvite({
          actorAccountId: owner,
          inviteId: invite.id,
          reason: 'force failure',
        }),
      ).rejects.toThrow();
      expect(await db.select().from(streamerInvites)).toHaveLength(1);
      expect(
        (await db.select().from(streamerInvites))[0]!.revokedAt,
      ).toBeNull();
      expect(await db.select().from(serviceInviteAudit)).toHaveLength(1);
    } finally {
      await db.execute(
        sql`alter table service_invite_audit drop constraint test_invite_audit_failure`,
      );
    }
  });
  it.each([0, 366, 1.5])(
    'rejects invalid lifetime %s',
    async (lifetimeDays) => {
      await expect(
        store.createServiceInvite({
          actorAccountId: randomUUID(),
          lifetimeDays,
          reason: 'beta',
        }),
      ).rejects.toBeInstanceOf(RangeError);
    },
  );
  it.each(['', 'x'.repeat(1001)])(
    'rejects empty/oversized mutation reason',
    async (reason) => {
      await expect(
        store.createServiceInvite({
          actorAccountId: randomUUID(),
          lifetimeDays: 7,
          reason,
        }),
      ).rejects.toBeInstanceOf(RangeError);
      await expect(
        store.revokeServiceInvite({
          actorAccountId: randomUUID(),
          inviteId: randomUUID(),
          reason,
        }),
      ).rejects.toBeInstanceOf(RangeError);
    },
  );
  it('paginates minimal metadata without codes/hashes and classifies lifecycle with database time', async () => {
    const owner = await actor(),
      viewer = await actor(null);
    for (let index = 0; index < 27; index++) {
      const id = `50000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
      await db.insert(streamerInvites).values({
        id,
        codeHash: String(index + 1).padStart(64, '0'),
        expiresAt:
          index === 1
            ? '2000-01-01T00:00:00Z'
            : index === 4
              ? '2999-01-01T00:00:00Z'
              : null,
        redeemedAt: index === 2 ? '2000-01-01T00:00:00Z' : null,
        redeemedByStreamerId: index === 2 ? viewer : null,
        revokedAt: index === 3 ? '2000-01-01T00:00:00Z' : null,
      });
    }
    const first = await store.listServiceInvites({ actorAccountId: owner });
    const last = await store.listServiceInvites({
      actorAccountId: owner,
      after: first.nextCursor!,
    });
    expect(first.items).toHaveLength(25);
    expect(last.items).toHaveLength(2);
    expect(last.nextCursor).toBeNull();
    expect(
      new Set([...first.items, ...last.items].map((row) => row.id)).size,
    ).toBe(27);
    expect(first.items.slice(0, 5).map((row) => row.status)).toEqual([
      'active',
      'expired',
      'redeemed',
      'revoked',
      'active',
    ]);
    expect(Object.keys(first.items[0]!).sort()).toEqual(
      [
        'id',
        'createdAt',
        'expiresAt',
        'redeemedAt',
        'redeemedByAccountId',
        'revokedAt',
        'status',
      ].sort(),
    );
    await db.delete(streamers).where(eq(streamers.id, viewer));
    const reloaded = await store.listServiceInvites({ actorAccountId: owner });
    expect(reloaded.items[2]!.status).toBe('redeemed');
    expect(reloaded.items[2]!.redeemedByAccountId).toBeNull();
  });
  it.each([null, 'support', 'content', 'analyst'])(
    'denies invitation metadata for %s',
    async (role) => {
      await expect(
        store.listServiceInvites({ actorAccountId: await actor(role) }),
      ).rejects.toThrow('user_owner_required');
    },
  );
  it('rechecks inactive and revoked owners and handles empty lists', async () => {
    const owner = await actor();
    expect(await store.listServiceInvites({ actorAccountId: owner })).toEqual({
      items: [],
      nextCursor: null,
    });
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, owner));
    await expect(
      store.listServiceInvites({ actorAccountId: owner }),
    ).rejects.toThrow('user_owner_required');
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'owner' })
      .where(eq(accountAccess.streamerId, owner));
    await db
      .update(streamers)
      .set({ accountStatus: 'suspended' })
      .where(eq(streamers.id, owner));
    await expect(
      store.listServiceInvites({ actorAccountId: owner }),
    ).rejects.toThrow('user_owner_required');
  });
  it('pages invite audit with tied timestamps, filters and retained history without secrets', async () => {
    const owner = await actor();
    const inviteId = randomUUID(),
      otherId = randomUUID();
    await db.insert(serviceInviteAudit).values(
      Array.from({ length: 27 }, (_, index) => ({
        id: `60000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        actorAccountId: owner,
        inviteId: index === 0 ? otherId : inviteId,
        action: index % 2 ? 'created' : 'revoked',
        reason: '<literal reason>',
        expiresAt: null,
        createdAt: '2026-10-10T00:00:00Z',
      })),
    );
    const first = await store.listServiceInviteAudit({
      actorAccountId: owner,
      limit: 25,
    });
    const last = await store.listServiceInviteAudit({
      actorAccountId: owner,
      limit: 25,
      before: first.nextCursor!,
    });
    expect(first.items).toHaveLength(25);
    expect(last.items).toHaveLength(2);
    expect(last.nextCursor).toBeNull();
    expect(
      new Set([...first.items, ...last.items].map((row) => row.id)).size,
    ).toBe(27);
    expect(first.items[0]!.id).toBe('60000000-0000-4000-8000-000000000027');
    expect(Object.keys(first.items[0]!).sort()).toEqual(
      [
        'id',
        'actorAccountId',
        'inviteId',
        'action',
        'reason',
        'expiresAt',
        'createdAt',
      ].sort(),
    );
    const filtered = await store.listServiceInviteAudit({
      actorAccountId: owner,
      limit: 100,
      inviteId: inviteId.toUpperCase(),
    });
    expect(filtered.items).toHaveLength(26);
    await expect(
      store.listServiceInviteAudit({
        actorAccountId: owner,
        limit: 25,
        before: last.items.at(-1)!.id,
        inviteId,
      }),
    ).rejects.toThrow('Invalid invite audit cursor.');
    const replacement = await actor();
    await db.delete(streamers).where(eq(streamers.id, owner));
    expect(
      (
        await store.listServiceInviteAudit({
          actorAccountId: replacement,
          limit: 100,
        })
      ).items,
    ).toHaveLength(27);
  });
  it.each([null, 'support', 'content', 'analyst'])(
    'denies invite audit for %s',
    async (role) => {
      await expect(
        store.listServiceInviteAudit({
          actorAccountId: await actor(role),
          limit: 25,
        }),
      ).rejects.toThrow('invite_owner_required');
    },
  );
  it('rechecks inactive/revoked audit owners and rejects invalid identifiers and limits', async () => {
    const owner = await actor();
    expect(
      await store.listServiceInviteAudit({ actorAccountId: owner, limit: 25 }),
    ).toEqual({ items: [], nextCursor: null });
    for (const limit of [0, 101, 1.5])
      await expect(
        store.listServiceInviteAudit({ actorAccountId: owner, limit }),
      ).rejects.toBeInstanceOf(RangeError);
    for (const input of [
      { before: 'bad' },
      { inviteId: 'bad' },
      { before: randomUUID() },
    ])
      await expect(
        store.listServiceInviteAudit({
          actorAccountId: owner,
          limit: 25,
          ...input,
        }),
      ).rejects.toBeInstanceOf(RangeError);
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, owner));
    await expect(
      store.listServiceInviteAudit({ actorAccountId: owner, limit: 25 }),
    ).rejects.toThrow('invite_owner_required');
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'owner' })
      .where(eq(accountAccess.streamerId, owner));
    await db
      .update(streamers)
      .set({ accountStatus: 'suspended' })
      .where(eq(streamers.id, owner));
    await expect(
      store.listServiceInviteAudit({ actorAccountId: owner, limit: 25 }),
    ).rejects.toThrow('invite_owner_required');
  });
  it('rejects invalid cursor before a query', async () => {
    await expect(
      store.listServiceInvites({ actorAccountId: randomUUID(), after: 'bad' }),
    ).rejects.toBeInstanceOf(RangeError);
  });
});
