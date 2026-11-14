import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from 'redis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  acquireDonationAlertsLease,
  readDonationAlertsReadiness,
  type DonationAlertsLease,
} from './donation-alerts-lease.service.js';
const options = {
  url: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379',
  socket: { reconnectStrategy: false as const },
};
const first = createClient(options),
  second = createClient(options);
const owners: string[] = [],
  leases: DonationAlertsLease[] = [];
const key = (owner: string) => `boss-battle:da-transport-lease:v1:${owner}`;
function owner() {
  const id = randomUUID();
  owners.push(id);
  return id;
}
async function acquire(client: typeof first, id: string, lost = vi.fn()) {
  const lease = await acquireDonationAlertsLease(client, id, lost);
  if (lease) leases.push(lease);
  return lease;
}
beforeAll(async () => {
  await Promise.all([first.connect(), second.connect()]);
});
afterAll(async () => {
  await Promise.all(leases.map((lease) => lease.release()));
  if (first.isReady && owners.length)
    await first.del(owners.flatMap((id) => [key(id), `${key(id)}:ready`]));
  if (first.isOpen) first.destroy();
  if (second.isOpen) second.destroy();
});
describe('DonationAlerts Redis transport ownership', () => {
  it('reports readiness across instances only after acknowledgement and for the exact account/generation', async () => {
    const id = owner();
    const lease = (await acquire(first, id))!;
    expect(await readDonationAlertsReadiness(second, id, '3', 2n)).toBe(false);
    expect(await lease.markReady('3', 2n)).toBe(true);
    expect(await readDonationAlertsReadiness(second, id, '3', 2n)).toBe(true);
    expect(await readDonationAlertsReadiness(second, id, '3', 3n)).toBe(false);
    expect(await readDonationAlertsReadiness(second, id, '4', 2n)).toBe(false);
    await lease.release();
    expect(await readDonationAlertsReadiness(second, id, '3', 2n)).toBe(false);
  });
  it('expires stale readiness and refreshes it only with confirmed ownership', async () => {
    const id = owner();
    const lease = (await acquire(first, id))!;
    await lease.markReady('3', 2n);
    expect(await first.pTTL(`${key(id)}:ready`)).toBeGreaterThan(10_000);
    await first.pExpire(`${key(id)}:ready`, 30);
    await delay(80);
    expect(await readDonationAlertsReadiness(second, id, '3', 2n)).toBe(false);
    expect(await lease.confirm()).toBe(true);
    expect(await readDonationAlertsReadiness(second, id, '3', 2n)).toBe(true);
  });
  it('ignores the old marker after takeover and prevents stale holders from marking/removing readiness', async () => {
    const id = owner();
    const old = (await acquire(first, id))!;
    await old.markReady('3', 2n);
    await first.pExpire(key(id), 30);
    await delay(80);
    const next = (await acquire(second, id))!;
    expect(await readDonationAlertsReadiness(first, id, '3', 2n)).toBe(false);
    await old.release();
    expect(await next.markReady('3', 2n)).toBe(true);
    expect(await old.markReady('3', 2n)).toBe(false);
    expect(await readDonationAlertsReadiness(first, id, '3', 2n)).toBe(true);
  });
  it('does not advertise readiness when only an orphaned marker remains', async () => {
    const id = owner();
    const lease = (await acquire(first, id))!;
    await lease.markReady('3', 2n);
    await first.pExpire(key(id), 30);
    await delay(80);
    expect(await first.exists(`${key(id)}:ready`)).toBe(1);
    expect(await readDonationAlertsReadiness(second, id, '3', 2n)).toBe(false);
  });
  it('grants only one of concurrent holders and isolates streamers', async () => {
    const id = owner();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => acquire(i % 2 ? first : second, id)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await acquire(second, owner())).toBeDefined();
  });
  it('renews with the matching holder and releases for immediate takeover', async () => {
    const id = owner();
    const lease = (await acquire(first, id))!;
    expect(await lease.confirm()).toBe(true);
    expect(await second.pTTL(key(id))).toBeGreaterThan(25_000);
    expect(await acquire(second, id)).toBeUndefined();
    await lease.release();
    expect(await acquire(second, id)).toBeDefined();
  });
  it('does not delete a successor when an expired holder releases', async () => {
    const id = owner();
    const old = (await acquire(first, id))!;
    await first.pExpire(key(id), 30);
    await delay(80);
    const successor = (await acquire(second, id))!;
    await old.release();
    expect(await successor.confirm()).toBe(true);
    expect(await acquire(first, id)).toBeUndefined();
  });
  it('notifies loss on ownership replacement and cannot renew the successor', async () => {
    const id = owner();
    const lost = vi.fn();
    const old = (await acquire(first, id, lost))!;
    await first.pExpire(key(id), 30);
    await delay(80);
    const successor = (await acquire(second, id))!;
    expect(await old.confirm()).toBe(false);
    expect(lost).toHaveBeenCalledOnce();
    expect(old.active).toBe(false);
    expect(await successor.confirm()).toBe(true);
  });
});
