import { describe, expect, it } from 'vitest';
import {
  type FinanceTransaction,
  summarizeTransactions,
} from './payout-summary';

function transaction(
  overrides: Partial<FinanceTransaction> = {},
): FinanceTransaction {
  return {
    id: 'transaction-1',
    provider: 'test_split',
    status: 'succeeded',
    amount: { amountMinor: '10000', currency: 'RUB' },
    fees: {
      provider: '300',
      platform: '1000',
      streamerGross: '9000',
      streamerNet: '8700',
    },
    createdAt: '2026-09-27T06:00:00.000Z',
    succeededAt: '2026-09-27T06:01:00.000Z',
    ...overrides,
  };
}

describe('payout transaction summary', () => {
  it('sums only succeeded transactions by currency', () => {
    const result = summarizeTransactions([
      transaction(),
      transaction({
        id: 'transaction-2',
        amount: { amountMinor: '2500', currency: 'RUB' },
        fees: {
          provider: null,
          platform: '250',
          streamerGross: '2250',
          streamerNet: null,
        },
      }),
      transaction({ id: 'transaction-3', status: 'processing' }),
    ]);

    expect(result.currencies).toEqual([
      {
        currency: 'RUB',
        successfulCount: 2,
        grossMinor: '12500',
        platformFeeMinor: '1250',
        providerFeeMinor: '300',
        netMinor: '10950',
      },
    ]);
    expect(result.pendingCount).toBe(1);
  });

  it('counts refunded and disputed transactions separately', () => {
    const result = summarizeTransactions([
      transaction({ status: 'refunded' }),
      transaction({ status: 'disputed' }),
      transaction({ status: 'partially_refunded' }),
    ]);

    expect(result.currencies).toHaveLength(0);
    expect(result.reversedCount).toBe(3);
  });
});
