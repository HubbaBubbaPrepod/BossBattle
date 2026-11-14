import { randomUUID } from 'node:crypto';
import { createClient } from 'redis';
import { describe, expect, it } from 'vitest';
import { MediaUploadQuotaService } from '../src/media-upload-quota.service.js';

describe('Redis media upload quota', () => {
  it('atomically rejects the next upload and releases a failed reservation', async () => {
    const streamerId = `quota-test-${randomUUID()}`;
    const quota = new MediaUploadQuotaService();
    const cleanup = createClient({
      url: process.env.REDIS_URL ?? 'redis://localhost:6379',
    });
    let key: string | undefined;
    try {
      key = await quota.reserve(streamerId, 128 * 1024 * 1024);
      await expect(quota.reserve(streamerId, 1)).rejects.toMatchObject({
        status: 429,
      });
      await quota.release(key, 128 * 1024 * 1024);
      expect(await quota.reserve(streamerId, 1)).toBe(key);
    } finally {
      await quota.onApplicationShutdown();
      if (key !== undefined) {
        await cleanup.connect();
        await cleanup.del(key);
        await cleanup.quit();
      }
    }
  });

  it('enforces one shared budget across concurrent API instances', async () => {
    const streamerId = `quota-test-${randomUUID()}`;
    const first = new MediaUploadQuotaService();
    const second = new MediaUploadQuotaService();
    const cleanup = createClient({
      url: process.env.REDIS_URL ?? 'redis://localhost:6379',
    });
    let key: string | undefined;
    try {
      const results = await Promise.allSettled([
        first.reserve(streamerId, 100 * 1024 * 1024),
        second.reserve(streamerId, 100 * 1024 * 1024),
      ]);
      const accepted = results.filter(
        (result): result is PromiseFulfilledResult<string> =>
          result.status === 'fulfilled',
      );
      const rejected = results.filter(
        (result): result is PromiseRejectedResult =>
          result.status === 'rejected',
      );
      expect(accepted).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({ status: 429 });
      key = accepted[0]?.value;
    } finally {
      await Promise.all([
        first.onApplicationShutdown(),
        second.onApplicationShutdown(),
      ]);
      if (key !== undefined) {
        await cleanup.connect();
        await cleanup.del(key);
        await cleanup.quit();
      }
    }
  });
});
