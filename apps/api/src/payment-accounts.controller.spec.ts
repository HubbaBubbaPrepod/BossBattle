import { describe, expect, it, vi } from 'vitest';
import { PaymentAccountsController } from './payment-accounts.controller.js';

describe('PaymentAccountsController', () => {
  it('exposes public capabilities without provider secrets', async () => {
    const listForStreamer = vi.fn().mockResolvedValue([
      {
        id: 'account-1',
        streamerId: 'streamer-1',
        provider: 'test_split',
        providerAccountId: 'secret-provider-id',
        country: 'RU',
        settlementCurrency: 'RUB',
        supportedCurrencies: ['RUB'],
        status: 'payouts_enabled',
        chargesEnabled: true,
        payoutsEnabled: true,
        platformFeesEnabled: true,
        capabilitySnapshot: { internal: true },
        version: 2n,
        createdAt: '2026-09-21T05:00:00.000Z',
        updatedAt: '2026-09-21T05:10:00.000Z',
      },
    ]);
    const controller = new PaymentAccountsController({
      paymentAccountStore: { listForStreamer },
    } as never);

    await expect(
      controller.list({ streamerId: 'streamer-1' } as never),
    ).resolves.toEqual({
      items: [
        {
          id: 'account-1',
          provider: 'test_split',
          country: 'RU',
          settlementCurrency: 'RUB',
          supportedCurrencies: ['RUB'],
          status: 'payouts_enabled',
          capabilities: {
            charges: true,
            payouts: true,
            platformFees: true,
          },
          version: '2',
          updatedAt: '2026-09-21T05:10:00.000Z',
        },
      ],
    });
  });
});
