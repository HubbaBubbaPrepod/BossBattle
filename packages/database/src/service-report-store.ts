import { and, eq, sql } from 'drizzle-orm';
import {
  hasServiceStaffPermission,
  isServiceStaffRole,
} from '@boss-battle/domain';
import type { Database } from './client.js';
import { accountAccess, battles, inboundEvents, streamers } from './schema.js';

const dayMs = 86_400_000;
export function serviceReportRange(from: unknown, through: unknown) {
  function date(value: unknown) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new RangeError('Expected a UTC calendar date (YYYY-MM-DD).');
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.getUTCFullYear() < 1 ||
      parsed.toISOString().slice(0, 10) !== value
    )
      throw new RangeError('Invalid calendar date.');
    return parsed;
  }
  const start = date(from);
  const last = date(through);
  const days = (last.getTime() - start.getTime()) / dayMs + 1;
  if (last.getUTCFullYear() === 9999 && through === '9999-12-31')
    throw new RangeError('Unsupported end date.');
  if (days < 1 || days > 90)
    throw new RangeError('Report range must contain 1 to 90 days.');
  return {
    from: start.toISOString().slice(0, 10),
    through: last.toISOString().slice(0, 10),
    startAt: start.toISOString(),
    endBefore: new Date(last.getTime() + dayMs).toISOString(),
    days,
    timeZone: 'UTC' as const,
  };
}
export class ServiceReportAccessError extends Error {
  public constructor() {
    super('service_report_access_required');
  }
}
const eventFields = [
  'receivedEvents',
  'twitchEvents',
  'simulatorEvents',
  'otherSourceEvents',
  'pendingEvents',
  'processedEvents',
  'otherStatusEvents',
  'appliedEvents',
  'ignoredEvents',
  'erroredPendingEvents',
  'retriedEvents',
] as const;
type EventCounts = Record<(typeof eventFields)[number], string>;
const zeroEventCounts: EventCounts = {
  receivedEvents: '0',
  twitchEvents: '0',
  simulatorEvents: '0',
  otherSourceEvents: '0',
  pendingEvents: '0',
  processedEvents: '0',
  otherStatusEvents: '0',
  appliedEvents: '0',
  ignoredEvents: '0',
  erroredPendingEvents: '0',
  retriedEvents: '0',
};
type EventDay = EventCounts & { day: string };
export type ServiceReport = {
  generatedAt: string;
  period: ReturnType<typeof serviceReportRange>;
  current: {
    retainedAccounts: string;
    activeAccounts: string;
    activeStreamerAccounts: string;
    activeBattles: string;
  };
  totals: EventCounts & { registeredAccounts: string };
  daily: (EventDay & { registeredAccounts: string })[];
  financials: { mode: 'disabled'; moneyMovementEnabled: false };
};

export class ServiceReportStore {
  public constructor(private readonly db: Database) {}

  public async overview(input: {
    actorAccountId: string;
    from: string;
    through: string;
  }): Promise<ServiceReport> {
    const period = serviceReportRange(input.from, input.through);
    return this.db.transaction(
      async (tx) => {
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
          !hasServiceStaffPermission(actor.role, 'reports:read')
        )
          throw new ServiceReportAccessError();

        const [current] = await tx.execute<
          ServiceReport['current'] & { generatedAt: string }
        >(sql`
        select transaction_timestamp()::text as "generatedAt",
          count(*)::text as "retainedAccounts",
          (count(*) filter (where ${streamers.accountStatus} = 'active'))::text as "activeAccounts",
          (select count(*)::text from ${accountAccess}
            inner join ${streamers} on ${streamers.id} = ${accountAccess.streamerId}
            where ${streamers.accountStatus} = 'active' and ${accountAccess.role} in ('streamer', 'operator')) as "activeStreamerAccounts",
          (select count(*)::text from ${battles} where ${battles.status} = 'active') as "activeBattles"
        from ${streamers}
      `);
        if (current === undefined)
          throw new Error('Missing aggregate report snapshot.');
        const registrations = await tx.execute<{
          day: string;
          count: string;
        }>(sql`
        select to_char(${streamers.createdAt} at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::text as count
        from ${streamers}
        where ${streamers.createdAt} >= ${period.startAt}::timestamptz and ${streamers.createdAt} < ${period.endBefore}::timestamptz
        group by 1
      `);
        const events = await tx.execute<EventDay>(sql`
        select to_char(${inboundEvents.receivedAt} at time zone 'UTC', 'YYYY-MM-DD') as day,
          count(*)::text as "receivedEvents",
          (count(*) filter (where ${inboundEvents.provider} = 'twitch_eventsub'))::text as "twitchEvents",
          (count(*) filter (where ${inboundEvents.provider} = 'development_simulator'))::text as "simulatorEvents",
          (count(*) filter (where ${inboundEvents.provider} not in ('twitch_eventsub', 'development_simulator')))::text as "otherSourceEvents",
          (count(*) filter (where ${inboundEvents.processingStatus} = 'pending'))::text as "pendingEvents",
          (count(*) filter (where ${inboundEvents.processingStatus} = 'processed'))::text as "processedEvents",
          (count(*) filter (where ${inboundEvents.processingStatus} not in ('pending', 'processed')))::text as "otherStatusEvents",
          (count(*) filter (where ${inboundEvents.processingStatus} = 'processed' and ${inboundEvents.processingOutcome} in ('applied', 'applied_defeating_hit')))::text as "appliedEvents",
          (count(*) filter (where ${inboundEvents.processingStatus} = 'processed' and left(${inboundEvents.processingOutcome}, 8) = 'ignored_'))::text as "ignoredEvents",
          (count(*) filter (where ${inboundEvents.processingStatus} = 'pending' and ${inboundEvents.lastError} is not null))::text as "erroredPendingEvents",
          (count(*) filter (where ${inboundEvents.attemptCount} > 1))::text as "retriedEvents"
        from ${inboundEvents}
        where ${inboundEvents.receivedAt} >= ${period.startAt}::timestamptz and ${inboundEvents.receivedAt} < ${period.endBefore}::timestamptz
        group by 1
      `);
        const accountsByDay = new Map(
          registrations.map((row) => [row.day, row.count]),
        );
        const eventsByDay = new Map(events.map((row) => [row.day, row]));
        const daily = Array.from({ length: period.days }, (_, index) => {
          const day = new Date(Date.parse(period.startAt) + index * dayMs)
            .toISOString()
            .slice(0, 10);
          const counters = { ...zeroEventCounts };
          for (const key of eventFields)
            counters[key] = eventsByDay.get(day)?.[key] ?? '0';
          return {
            day,
            registeredAccounts: accountsByDay.get(day) ?? '0',
            ...counters,
          };
        });
        const totals = { registeredAccounts: '0', ...zeroEventCounts };
        for (const key of [...eventFields, 'registeredAccounts'] as const)
          totals[key] = daily
            .reduce((sum, row) => sum + BigInt(row[key]), 0n)
            .toString();
        return {
          generatedAt: new Date(current.generatedAt).toISOString(),
          period,
          current: {
            retainedAccounts: current.retainedAccounts,
            activeAccounts: current.activeAccounts,
            activeStreamerAccounts: current.activeStreamerAccounts,
            activeBattles: current.activeBattles,
          },
          daily,
          totals,
          financials: { mode: 'disabled', moneyMovementEnabled: false },
        };
      },
      { isolationLevel: 'repeatable read' },
    );
  }
}
