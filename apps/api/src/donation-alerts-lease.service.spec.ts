import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireDonationAlertsLease,
  readDonationAlertsReadiness,
} from './donation-alerts-lease.service.js';
const owner = 'ceca1234-5678-4321-9876-123456789012';
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const client = () => ({
  set: vi.fn().mockResolvedValue('OK'),
  eval: vi.fn().mockResolvedValue(1),
});
describe('DonationAlerts transport lease', () => {
  it('publishes a version-bound marker without credentials and renews it with ownership', async () => {
    const redis = client();
    const lease = (await acquireDonationAlertsLease(redis, owner, vi.fn()))!;
    expect(await lease.markReady('3', 2n)).toBe(true);
    const holder = redis.set.mock.calls[0]![1];
    expect(redis.eval.mock.calls[0]![1]).toEqual({
      keys: [
        `boss-battle:da-transport-lease:v1:${owner}`,
        `boss-battle:da-transport-lease:v1:${owner}:ready`,
      ],
      arguments: [holder, `${holder}:3:2`, '15000'],
    });
    await lease.confirm();
    expect(redis.eval.mock.calls[1]![1].arguments).toEqual([
      holder,
      '30000',
      `${holder}:3:2`,
      '15000',
    ]);
    await lease.release();
  });
  it('fails closed when readiness cannot be published', async () => {
    const redis = client();
    const lost = vi.fn();
    const lease = (await acquireDonationAlertsLease(redis, owner, lost))!;
    redis.eval.mockRejectedValue(new Error('private-url'));
    expect(await lease.markReady('3', 2n)).toBe(false);
    expect(lease.active).toBe(false);
    expect(lost).toHaveBeenCalledOnce();
  });
  it('rejects invalid readiness context without a Redis request', async () => {
    const redis = client();
    await expect(
      readDonationAlertsReadiness(redis, owner, 'private:3', 2n),
    ).rejects.toThrow();
    await expect(
      readDonationAlertsReadiness(redis, owner, '3', 0n),
    ).rejects.toThrow();
    expect(redis.eval).not.toHaveBeenCalled();
  });
  it('uses a canonical owner key, random holder token and bounded TTL', async () => {
    const redis = client();
    const lease = await acquireDonationAlertsLease(
      redis,
      owner.toUpperCase(),
      vi.fn(),
    );
    expect(redis.set).toHaveBeenCalledWith(
      `boss-battle:da-transport-lease:v1:${owner}`,
      expect.any(String),
      { NX: true, PX: 30000 },
    );
    expect(redis.set.mock.calls[0]![1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(lease?.active).toBe(true);
    await lease?.release();
  });
  it('does not claim ownership when another holder exists', async () => {
    const redis = client();
    redis.set.mockResolvedValue(null);
    expect(
      await acquireDonationAlertsLease(redis, owner, vi.fn()),
    ).toBeUndefined();
    expect(redis.eval).not.toHaveBeenCalled();
  });
  it('renews automatically, serializes simultaneous checks and stops renewal on release', async () => {
    const redis = client();
    const lost = vi.fn();
    const lease = (await acquireDonationAlertsLease(redis, owner, lost))!;
    expect(await Promise.all([lease.confirm(), lease.confirm()])).toEqual([
      true,
      true,
    ]);
    expect(redis.eval).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(redis.eval).toHaveBeenCalledTimes(2);
    await lease.release();
    await lease.release();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(redis.eval).toHaveBeenCalledTimes(3);
    expect(lost).not.toHaveBeenCalled();
    expect(await lease.confirm()).toBe(false);
  });
  it.each([0, '1', null])(
    'fails closed on lost or malformed ownership result %s',
    async (result) => {
      const redis = client();
      const lost = vi.fn();
      const lease = (await acquireDonationAlertsLease(redis, owner, lost))!;
      redis.eval.mockResolvedValue(result);
      expect(await lease.confirm()).toBe(false);
      expect(lease.active).toBe(false);
      expect(await lease.confirm()).toBe(false);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(lost).toHaveBeenCalledOnce();
      expect(redis.eval).toHaveBeenCalledOnce();
    },
  );
  it('stops on a timed-out renewal and ignores its late success', async () => {
    const redis = client();
    const lost = vi.fn();
    const lease = (await acquireDonationAlertsLease(redis, owner, lost))!;
    let resolve!: (result: number) => void;
    redis.eval.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const confirmation = lease.confirm();
    await vi.advanceTimersByTimeAsync(2500);
    expect(await confirmation).toBe(false);
    resolve(1);
    await Promise.resolve();
    expect(lease.active).toBe(false);
    expect(lost).toHaveBeenCalledOnce();
  });
  it('does not resurrect a released lease when renewal completes later', async () => {
    const redis = client();
    const lost = vi.fn();
    const lease = (await acquireDonationAlertsLease(redis, owner, lost))!;
    let resolve!: (result: number) => void;
    redis.eval.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const confirmation = lease.confirm();
    await lease.release();
    resolve(1);
    expect(await confirmation).toBe(false);
    expect(lease.active).toBe(false);
    expect(lost).not.toHaveBeenCalled();
  });
  it('rejects malformed owner IDs without Redis calls', async () => {
    const redis = client();
    await expect(
      acquireDonationAlertsLease(redis, 'owner:private', vi.fn()),
    ).rejects.toThrow();
    expect(redis.set).not.toHaveBeenCalled();
  });
});
