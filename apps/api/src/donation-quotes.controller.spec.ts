import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ActiveBattleNotFoundError } from '@boss-battle/database';
import { DonationQuotesController } from './donation-quotes.controller.js';

describe('DonationQuotesController', () => {
  it('serializes bigint quote fields for the public API', async () => {
    const create = vi.fn().mockResolvedValue({
      id: 'quote-1',
      streamerId: 'streamer-1',
      battleId: 'battle-1',
      amountMinor: 12_345n,
      currency: 'RUB',
      expectedDamage: 250n,
      expiresAt: '2026-09-21T05:05:00.000Z',
    });
    const controller = new DonationQuotesController({
      donationQuoteStore: { create },
    } as never);

    await expect(
      controller.create('streamer', 'retry-1', {
        amount: { amountMinor: '12345', currency: 'rub' },
      }),
    ).resolves.toEqual({
      id: 'quote-1',
      battleId: 'battle-1',
      amount: { amountMinor: '12345', currency: 'RUB' },
      expectedDamage: '250',
      expiresAt: '2026-09-21T05:05:00.000Z',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        publicSlug: 'streamer',
        amountMinor: 12_345n,
        currency: 'RUB',
        idempotencyKey: 'retry-1',
      }),
    );
  });

  it('rejects non-positive amounts before querying storage', async () => {
    const controller = new DonationQuotesController({
      donationQuoteStore: { create: vi.fn() },
    } as never);

    await expect(
      controller.create('streamer', undefined, {
        amount: { amountMinor: '0', currency: 'RUB' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps a missing active battle to a stable conflict response', async () => {
    const controller = new DonationQuotesController({
      donationQuoteStore: {
        create: vi.fn().mockRejectedValue(new ActiveBattleNotFoundError()),
      },
    } as never);

    await expect(
      controller.create('streamer', undefined, {
        amount: { amountMinor: '10000', currency: 'RUB' },
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
