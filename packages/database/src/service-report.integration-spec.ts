import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase } from './client.js';
import { accountAccess, inboundEvents, streamers } from './schema.js';
import {
  ServiceReportAccessError,
  ServiceReportStore,
} from './service-report-store.js';

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle_test';
if (!new URL(testDatabaseUrl).pathname.endsWith('_test'))
  throw new Error('A named disposable *_test database is required.');
const { db, client } = createDatabase(testDatabaseUrl);
const store = new ServiceReportStore(db);
const range = { from: '2026-10-01', through: '2026-10-03' };
async function account(
  input: {
    createdAt?: string;
    status?: string;
    role?: string;
    staff?: string;
  } = {},
) {
  const id = randomUUID();
  await db.insert(streamers).values({
    id,
    publicSlug: id,
    createdAt: input.createdAt ?? '2026-09-01T00:00:00Z',
    accountStatus: input.status ?? 'active',
  });
  await db.insert(accountAccess).values({
    streamerId: id,
    role: input.role ?? 'member',
    serviceStaffRole: input.staff ?? null,
  });
  return id;
}
describe('service report PostgreSQL aggregates', () => {
  beforeEach(async () => {
    await db.execute(
      sql`truncate table streamers, service_staff_audit cascade`,
    );
  });
  afterAll(async () => {
    await client.end();
  });

  it('aggregates receipt-date cohorts, distinguishes simulations and returns no private payloads', async () => {
    const actorAccountId = await account({ staff: 'owner' });
    const channel = await account({
      createdAt: '2026-10-01T23:00:00Z',
      role: 'streamer',
    });
    await account({
      createdAt: '2026-10-01T00:15:00+03:00',
      role: 'streamer',
      status: 'suspended',
    });
    await account({ createdAt: '2026-10-02T01:00:00Z', status: 'restricted' });
    await account({ createdAt: '2026-10-04T00:00:00Z' });
    const inputs = [
      {
        receivedAt: '2026-10-01T00:00:00Z',
        provider: 'twitch_eventsub',
        processingStatus: 'pending',
        lastError: 'secret-error-token',
        attemptCount: 2,
      },
      {
        receivedAt: '2026-10-01T23:59:59.999999Z',
        provider: 'development_simulator',
        processingStatus: 'processed',
        processingOutcome: 'applied',
      },
      {
        receivedAt: '2026-10-02T01:00:00Z',
        provider: 'donation_alerts',
        processingStatus: 'processed',
        processingOutcome: 'ignored_donation_alerts_disabled',
      },
      {
        receivedAt: '2026-10-02T02:00:00Z',
        provider: 'twitch_eventsub',
        processingStatus: 'processed',
        processingOutcome: 'challenge',
      },
      {
        receivedAt: '2026-10-03T10:00:00Z',
        provider: 'other',
        processingStatus: 'quarantined',
      },
      {
        receivedAt: '2026-10-04T00:00:00Z',
        provider: 'twitch_eventsub',
        processingStatus: 'pending',
      },
      {
        receivedAt: '2026-09-30T23:59:59.999999Z',
        provider: 'twitch_eventsub',
        processingStatus: 'pending',
      },
    ];
    await db.insert(inboundEvents).values(
      inputs.map((input) => ({
        id: randomUUID(),
        providerEventId: randomUUID(),
        providerEventType: 'channel.follow',
        streamerId: channel,
        occurredAt: '2026-09-01T00:00:00Z',
        rawPayload: {
          donorMessage: 'private-message',
          token: 'private-token',
        },
        ...input,
      })),
    );
    const report = await store.overview({ actorAccountId, ...range });
    expect(report.current).toEqual({
      retainedAccounts: '5',
      activeAccounts: '3',
      activeStreamerAccounts: '1',
      activeBattles: '0',
    });
    expect(report.totals).toEqual({
      registeredAccounts: '2',
      receivedEvents: '5',
      twitchEvents: '2',
      simulatorEvents: '1',
      otherSourceEvents: '2',
      pendingEvents: '1',
      processedEvents: '3',
      otherStatusEvents: '1',
      appliedEvents: '1',
      ignoredEvents: '1',
      erroredPendingEvents: '1',
      retriedEvents: '1',
    });
    expect(
      report.daily.map((day) => [
        day.day,
        day.registeredAccounts,
        day.receivedEvents,
      ]),
    ).toEqual([
      ['2026-10-01', '1', '2'],
      ['2026-10-02', '1', '2'],
      ['2026-10-03', '0', '1'],
    ]);
    expect(report.financials).toEqual({
      mode: 'disabled',
      moneyMovementEnabled: false,
    });
    expect(Date.parse(report.generatedAt)).toBeGreaterThan(0);
    const serialized = JSON.stringify(report);
    for (const secret of [
      'private-message',
      'private-token',
      'secret-error-token',
      channel,
      actorAccountId,
    ])
      expect(serialized).not.toContain(secret);
  });
  it('counts current active battles independently of the requested historical period', async () => {
    const actorAccountId = await account({ staff: 'owner' });
    const channel = await account({ role: 'streamer' });
    for (const status of ['active', 'stopped', 'defeated']) {
      await db.execute(sql`insert into battles (id, streamer_id, mode, viewer_twitch_user_id, status, level, maximum_hp, current_hp, boss_snapshot, damage_rules_snapshot, started_at, defeated_at)
        values (${randomUUID()}, ${channel}, 'viewer_boss', 'fixture-viewer', ${status}, 1, 100, ${status === 'defeated' ? 0 : 100}, '{}'::jsonb, '{}'::jsonb, '2026-10-03T00:00:00Z', ${status === 'defeated' ? '2026-10-03T00:01:00Z' : null}::timestamptz)`);
    }
    const report = await store.overview({
      actorAccountId,
      from: '2026-01-01',
      through: '2026-01-01',
    });
    expect(report.current.activeBattles).toBe('1');
    expect(report.totals.receivedEvents).toBe('0');
  });

  it('zero-fills a 90-day report and admits an analyst without streamer access', async () => {
    const actorAccountId = await account({ staff: 'analyst' });
    const report = await store.overview({
      actorAccountId,
      from: '2026-01-01',
      through: '2026-03-31',
    });
    expect(report.daily).toHaveLength(90);
    expect(Object.values(report.totals).every((value) => value === '0')).toBe(
      true,
    );
  });
  it.each([null, 'support', 'content'])(
    'denies database reads without report scope (%s)',
    async (staff) => {
      const actorAccountId = await account(staff === null ? {} : { staff });
      await expect(
        store.overview({ actorAccountId, ...range }),
      ).rejects.toBeInstanceOf(ServiceReportAccessError);
    },
  );
  it('rechecks revocation and inactive status inside the report transaction', async () => {
    const actorAccountId = await account({ staff: 'owner' });
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: null })
      .where(eq(accountAccess.streamerId, actorAccountId));
    await expect(
      store.overview({ actorAccountId, ...range }),
    ).rejects.toBeInstanceOf(ServiceReportAccessError);
    await db
      .update(accountAccess)
      .set({ serviceStaffRole: 'owner' })
      .where(eq(accountAccess.streamerId, actorAccountId));
    await db
      .update(streamers)
      .set({ accountStatus: 'suspended' })
      .where(eq(streamers.id, actorAccountId));
    await expect(
      store.overview({ actorAccountId, ...range }),
    ).rejects.toBeInstanceOf(ServiceReportAccessError);
    await expect(
      store.overview({ actorAccountId: randomUUID(), ...range }),
    ).rejects.toBeInstanceOf(ServiceReportAccessError);
  });
});
