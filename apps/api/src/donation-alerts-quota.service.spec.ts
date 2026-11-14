import { describe, expect, it, vi } from 'vitest';
import { reserveDonationAlertsRequest } from './donation-alerts-quota.service.js';
describe('DonationAlerts HTTP quota reservation', () => {
  it('uses one application-scoped Redis key with no user credentials', async () => {
    const client = { eval: vi.fn().mockResolvedValue(0) };
    expect(await reserveDonationAlertsRequest(client, '123')).toBe(0);
    expect(client.eval.mock.calls[0]![1]).toEqual({
      keys: ['boss-battle:da-http-quota:v1:123'],
      arguments: ['1050'],
    });
  });
  it.each([-1, null, '0', 1051, 1.5])(
    'rejects an invalid Redis result %s',
    async (result) => {
      await expect(
        reserveDonationAlertsRequest(
          { eval: vi.fn().mockResolvedValue(result) },
          '123',
        ),
      ).rejects.toThrow();
    },
  );
  it('rejects malformed application IDs before Redis', async () => {
    const client = { eval: vi.fn() };
    await expect(
      reserveDonationAlertsRequest(client, '123:private-secret'),
    ).rejects.toThrow();
    expect(client.eval).not.toHaveBeenCalled();
  });
});
