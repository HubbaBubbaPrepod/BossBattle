import { describe, expect, it, vi } from 'vitest';
import { reserveMediaUpload } from './media-upload-quota.service.js';

describe('media upload quota', () => {
  it('reserves against a per-account UTC-day key with a midnight expiry', async () => {
    const evalCommand = vi.fn().mockResolvedValue(1);
    const key = await reserveMediaUpload(
      { eval: evalCommand } as never,
      'streamer-1',
      8_000_000,
      new Date('2026-10-01T23:59:30.000Z'),
    );
    expect(key).toBe('boss-battle:media-upload-quota:v1:streamer-1:2026-10-01');
    expect(evalCommand).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('HINCRBY', KEYS[1], 'bytes'"),
      {
        keys: [key],
        arguments: ['8000000', String(128 * 1024 * 1024), '100', '30'],
      },
    );
  });

  it('rejects a reservation when Redis reports the limit is reached', async () => {
    const evalCommand = vi.fn().mockResolvedValue(0);
    await expect(
      reserveMediaUpload({ eval: evalCommand } as never, 'streamer-1', 100),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('does not misreport an unexpected Redis result as a quota violation', async () => {
    const evalCommand = vi.fn().mockResolvedValue(null);
    await expect(
      reserveMediaUpload({ eval: evalCommand } as never, 'streamer-1', 100),
    ).rejects.toMatchObject({ status: 503 });
  });
});
