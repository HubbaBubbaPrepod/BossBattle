import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from 'redis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reserveDonationAlertsRequest } from './donation-alerts-quota.service.js';
const options = {
  url: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379',
  socket: { reconnectStrategy: false as const },
};
const first = createClient(options);
const second = createClient(options);
const ids: string[] = [];
function application() {
  const id = (BigInt('0x' + randomBytes(12).toString('hex')) + 1n).toString();
  ids.push(id);
  return id;
}
beforeAll(async () => {
  await Promise.all([first.connect(), second.connect()]);
});
afterAll(async () => {
  // Only these tests' unique numeric application keys, never live app quota keys.
  if (first.isReady && ids.length)
    await first.del(ids.map((id) => `boss-battle:da-http-quota:v1:${id}`));
  if (first.isOpen) first.destroy();
  if (second.isOpen) second.destroy();
});
describe('DonationAlerts shared Redis quota', () => {
  it('grants only one slot to competing instances and isolates applications', async () => {
    const id = application();
    const results = await Promise.all(
      Array.from({ length: 80 }, (_, i) =>
        reserveDonationAlertsRequest(i % 2 ? first : second, id),
      ),
    );
    expect(results.filter((result) => result === 0)).toHaveLength(1);
    expect(results.filter((result) => result > 0)).toHaveLength(79);
    expect(await reserveDonationAlertsRequest(second, application())).toBe(0);
  });
  it('keeps the shared slot through the cooldown and permits it after expiration', async () => {
    const id = application();
    expect(await reserveDonationAlertsRequest(first, id)).toBe(0);
    expect(await reserveDonationAlertsRequest(second, id)).toBeGreaterThan(0);
    await delay(1100);
    expect(await reserveDonationAlertsRequest(second, id)).toBe(0);
  });
});
