import 'reflect-metadata';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ActiveBattleNotFoundError,
  DonationDamageBandNotFoundError,
  defaultStreamerPageDocument,
} from '@boss-battle/database';
import { describe, expect, it, vi } from 'vitest';
import { DonationQuotesController } from './donation-quotes.controller.js';

function fixture() {
  const getPublishedBySlug = vi.fn().mockResolvedValue({
    streamerId: 'streamer-1',
    document: defaultStreamerPageDocument({
      displayName: 'Streamer',
      currency: 'RUB',
    }),
  });
  const preview = vi.fn().mockResolvedValue({
    battleId: 'battle-1',
    currency: 'RUB',
    donationAmountMinor: 50_000n,
    payerAmountMinor: 56_819n,
    platformFeeMinor: 6_819n,
    streamerAmountMinor: 50_000n,
    damage: { attemptedDamage: 250n },
    coverCommission: true,
    commissionBasisPoints: 1_200,
    commissionRevision: 2,
  });
  const create = vi.fn();
  const controller = new DonationQuotesController({
    streamerPageStore: { getPublishedBySlug },
    donationQuoteStore: { preview, create },
  } as never);
  return { controller, preview, create, getPublishedBySlug };
}
const input = {
  amount: { amountMinor: '50000', currency: 'rub' },
  coverCommission: true,
};

describe('public nonfinancial donation preview', () => {
  it('uses the published owner and server policy, not client fees or net', async () => {
    const f = fixture();
    expect(
      await f.controller.preview('streamer', {
        ...input,
        commissionBasisPoints: 0,
        streamerAmountMinor: '999999',
      }),
    ).toEqual({
      mode: 'preview',
      moneyMovementEnabled: false,
      battleId: 'battle-1',
      currency: 'RUB',
      donationAmountMinor: '50000',
      payerAmountMinor: '56819',
      platformFeeMinor: '6819',
      streamerAmountMinor: '50000',
      expectedDamage: '250',
      coverCommission: true,
      commissionBasisPoints: 1200,
      commissionRevision: 2,
    });
    expect(f.preview).toHaveBeenCalledWith({
      streamerId: 'streamer-1',
      amountMinor: 50000n,
      currency: 'RUB',
      coverCommission: true,
    });
    expect(f.create).not.toHaveBeenCalled();
  });
  it('supports opting out of commission cover', async () => {
    const f = fixture();
    await f.controller.preview('streamer', {
      ...input,
      coverCommission: false,
    });
    expect(f.preview).toHaveBeenCalledWith(
      expect.objectContaining({ coverCommission: false }),
    );
  });
  it.each([
    null,
    [],
    {},
    { ...input, coverCommission: 'true' },
    { ...input, amount: { amountMinor: '0', currency: 'RUB' } },
    { ...input, amount: { amountMinor: '-1', currency: 'RUB' } },
    { ...input, amount: { amountMinor: '9'.repeat(19), currency: 'RUB' } },
    { ...input, amount: { amountMinor: 50000, currency: 'RUB' } },
    { ...input, amount: { amountMinor: '50000', currency: 'RUBLES' } },
  ])('rejects malformed input before store access: %j', async (body) => {
    const f = fixture();
    await expect(f.controller.preview('streamer', body)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(f.getPublishedBySlug).not.toHaveBeenCalled();
    expect(f.preview).not.toHaveBeenCalled();
  });
  it('rejects private/unpublished/missing pages', async () => {
    const f = fixture();
    f.getPublishedBySlug.mockResolvedValue(undefined);
    await expect(
      f.controller.preview('streamer', input),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(f.preview).not.toHaveBeenCalled();
  });
  it.each([
    { amountMinor: '9000', currency: 'RUB' },
    { amountMinor: '50000', currency: 'USD' },
  ])('enforces currency-specific donation rules: %j', async (amount) => {
    const f = fixture();
    await expect(
      f.controller.preview('streamer', { ...input, amount }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(f.preview).not.toHaveBeenCalled();
  });
  it.each([
    [new ActiveBattleNotFoundError(), ConflictException],
    [new DonationDamageBandNotFoundError(), UnprocessableEntityException],
    [
      new RangeError('A 100% commission cannot be covered.'),
      BadRequestException,
    ],
  ])(
    'maps unavailable estimates without creating a quote',
    async (error, expected) => {
      const f = fixture();
      f.preview.mockRejectedValue(error);
      await expect(
        f.controller.preview('streamer', input),
      ).rejects.toBeInstanceOf(expected);
      expect(f.create).not.toHaveBeenCalled();
    },
  );
});
