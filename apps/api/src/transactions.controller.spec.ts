import { describe, expect, it, vi } from 'vitest';
import {
  PublicDonationCheckoutsController,
  TransactionsController,
} from './transactions.controller.js';

const transaction = {
  id: '00000000-0000-4000-8000-000000000001',
  quoteId: 'quote-1',
  streamerId: 'streamer-1',
  battleId: 'battle-1',
  paymentAccountId: 'account-1',
  provider: 'test_split',
  checkoutIdempotencyKey: 'checkout-1',
  status: 'succeeded',
  amountMinor: 12_345n,
  currency: 'RUB',
  expectedDamage: 250n,
  finalDamage: 250n,
  providerFeeMinor: 300n,
  platformFeeMinor: 1_234n,
  streamerGrossMinor: 11_111n,
  streamerNetMinor: 10_811n,
  commissionBasisPoints: 1_000,
  commissionRevision: 1,
  donorDisplayName: 'Viewer',
  donorMessage: 'Finish him!',
  donorIsAnonymous: false,
  donorShowPublicly: true,
  expiresAt: '2026-09-21T05:05:00.000Z',
  succeededAt: '2026-09-21T05:02:00.000Z',
  version: 4n,
  createdAt: '2026-09-21T05:01:00.000Z',
  updatedAt: '2026-09-21T05:03:00.000Z',
} as const;

describe('transaction controllers', () => {
  it('serializes financial history for the owning streamer', async () => {
    const listForStreamer = vi.fn().mockResolvedValue([transaction]);
    const controller = new TransactionsController({
      paymentTransactionStore: { listForStreamer },
    } as never);

    const result = await controller.list(
      { streamerId: 'streamer-1' } as never,
      '25',
    );
    expect(result.items[0]).toMatchObject({
      id: '00000000-0000-4000-8000-000000000001',
      amount: { amountMinor: '12345', currency: 'RUB' },
      expectedDamage: '250',
      finalDamage: '250',
      fees: {
        provider: '300',
        platform: '1234',
        streamerGross: '11111',
        streamerNet: '10811',
      },
      version: '4',
    });
    expect(listForStreamer).toHaveBeenCalledWith('streamer-1', 26, undefined);
  });

  it('paginates streamer messages with an owned transaction cursor', async () => {
    const older = {
      ...transaction,
      id: '00000000-0000-4000-8000-000000000002',
    };
    const listForStreamer = vi.fn().mockResolvedValue([transaction, older]);
    const controller = new TransactionsController({
      paymentTransactionStore: { listForStreamer },
    } as never);
    const result = await controller.list(
      { streamerId: 'streamer-1' } as never,
      '1',
      transaction.id,
      'true',
    );
    expect(result.items).toHaveLength(1);
    expect(result.nextCursor).toBe(transaction.id);
    expect(listForStreamer).toHaveBeenCalledWith('streamer-1', 2, {
      beforeId: transaction.id,
      messageOnly: true,
    });
    await expect(
      controller.list({ streamerId: 'streamer-1' } as never, '1', 'bad-id'),
    ).rejects.toMatchObject({
      response: { statusCode: 400, code: 'invalid_request' },
    });
  });

  it('returns 30 days of streamer-scoped daily totals in a valid time zone', async () => {
    const dailyTotalsForStreamer = vi.fn().mockResolvedValue([
      {
        day: '2026-09-21',
        currency: 'RUB',
        donations: '120',
        incomeMinor: '1081100',
      },
    ]);
    const controller = new TransactionsController({
      paymentTransactionStore: { dailyTotalsForStreamer },
    } as never);

    await expect(
      controller.daily(
        { streamerId: 'streamer-1' } as never,
        'Asia/Yekaterinburg',
      ),
    ).resolves.toEqual({
      days: 30,
      timeZone: 'Asia/Yekaterinburg',
      items: [
        {
          day: '2026-09-21',
          currency: 'RUB',
          donations: '120',
          incomeMinor: '1081100',
        },
      ],
    });
    expect(dailyTotalsForStreamer).toHaveBeenCalledWith(
      'streamer-1',
      30,
      'Asia/Yekaterinburg',
    );
    await expect(
      controller.daily({ streamerId: 'streamer-1' } as never, 'Invalid/Zone'),
    ).rejects.toMatchObject({
      response: { statusCode: 400, code: 'invalid_request' },
    });
  });

  it('exposes only payment progress on the public polling endpoint', async () => {
    const controller = new PublicDonationCheckoutsController({
      paymentTransactionStore: {
        getPublicStatus: vi.fn().mockResolvedValue(transaction),
      },
    } as never);

    await expect(
      controller.get('00000000-0000-4000-8000-000000000001'),
    ).resolves.toEqual({
      id: '00000000-0000-4000-8000-000000000001',
      battleId: 'battle-1',
      status: 'succeeded',
      amount: { amountMinor: '12345', currency: 'RUB' },
      expectedDamage: '250',
      finalDamage: '250',
      expiresAt: '2026-09-21T05:05:00.000Z',
      updatedAt: '2026-09-21T05:03:00.000Z',
    });
  });

  it('reserves a public checkout from a frozen quote and donor snapshot', async () => {
    const reserveCheckout = vi.fn().mockResolvedValue(transaction);
    const controller = new PublicDonationCheckoutsController({
      paymentTransactionStore: { reserveCheckout },
    } as never);

    const result = await controller.create('checkout-request-1', {
      quoteId: '00000000-0000-4000-8000-000000000002',
      donor: {
        displayName: ' Viewer ',
        message: ' Finish him! ',
        isAnonymous: false,
        showPublicly: true,
      },
    });

    expect(result).toMatchObject({
      id: transaction.id,
      provider: 'test_split',
      status: 'succeeded',
      checkoutUrl: null,
      amount: { amountMinor: '12345', currency: 'RUB' },
      expectedDamage: '250',
    });
    expect(reserveCheckout).toHaveBeenCalledWith({
      quoteId: '00000000-0000-4000-8000-000000000002',
      idempotencyKey: 'checkout-request-1',
      donorDisplayName: 'Viewer',
      donorMessage: 'Finish him!',
      donorIsAnonymous: false,
      donorShowPublicly: true,
      now: expect.any(String),
    });
  });

  it('requires checkout idempotency before reserving money state', async () => {
    const controller = new PublicDonationCheckoutsController({
      paymentTransactionStore: { reserveCheckout: vi.fn() },
    } as never);

    await expect(
      controller.create(undefined, {
        quoteId: '00000000-0000-4000-8000-000000000002',
        donor: {
          isAnonymous: true,
          showPublicly: true,
        },
      }),
    ).rejects.toMatchObject({
      response: { statusCode: 400, code: 'invalid_request' },
    });
  });
});
