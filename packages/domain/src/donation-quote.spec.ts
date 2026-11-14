import { describe, expect, it } from 'vitest';
import type { BattleDamageRules } from './damage-rules.js';
import {
  calculateDonationPreview,
  calculateDonationQuote,
} from './donation-quote.js';

const zeroTierDamage = { tier1: 0n, tier2: 0n, tier3: 0n } as const;
const rules: BattleDamageRules = {
  donationBands: [
    {
      currency: 'RUB',
      minimumAmountMinor: 10_000n,
      maximumAmountMinor: 50_000n,
      damage: 250n,
    },
  ],
  channelPointRewards: [],
  followDamage: 0n,
  subscriptionDamageByTier: zeroTierDamage,
  resubscriptionDamageByTier: zeroTierDamage,
  giftSubscriptionDamageByTier: zeroTierDamage,
};

describe('donation quote calculation', () => {
  it('freezes damage and splits the gross amount using integer minor units', () => {
    expect(
      calculateDonationQuote(rules, {
        amountMinor: 12_345n,
        currency: 'rub',
        commissionBasisPoints: 750,
      }),
    ).toMatchObject({
      amountMinor: 12_345n,
      currency: 'RUB',
      damage: { matched: true, attemptedDamage: 250n },
      platformFeeMinor: 925n,
      streamerAmountMinor: 11_420n,
    });
  });

  it('reports a missing damage band without inventing damage', () => {
    expect(
      calculateDonationQuote(rules, {
        amountMinor: 5_000n,
        currency: 'RUB',
        commissionBasisPoints: 1_000,
      }).damage,
    ).toMatchObject({ matched: false, attemptedDamage: 0n });
  });

  it('rejects zero amounts and invalid commission rates', () => {
    expect(() =>
      calculateDonationQuote(rules, {
        amountMinor: 0n,
        currency: 'RUB',
        commissionBasisPoints: 1_000,
      }),
    ).toThrow(RangeError);
    expect(() =>
      calculateDonationQuote(rules, {
        amountMinor: 10_000n,
        currency: 'RUB',
        commissionBasisPoints: 10_001,
      }),
    ).toThrow(RangeError);
  });
});

describe('nonfinancial donation commission preview', () => {
  it.each([
    [10_000n, 11_364n],
    [20_000n, 22_728n],
    [30_000n, 34_091n],
    [50_000n, 56_819n],
  ])('covers 12% for %s minor units with a gross of %s', (amount, gross) => {
    expect(
      calculateDonationPreview(rules, {
        amountMinor: amount,
        currency: ' rub ',
        commissionBasisPoints: 1_200,
        coverCommission: true,
      }),
    ).toMatchObject({
      donationAmountMinor: amount,
      payerAmountMinor: gross,
      streamerAmountMinor: amount,
      platformFeeMinor: gross - amount,
      currency: 'RUB',
      coverCommission: true,
    });
  });

  it('keeps the existing deduction rounding when cover is off', () => {
    const input = {
      amountMinor: 12_345n,
      currency: 'RUB',
      commissionBasisPoints: 750,
    };
    const quote = calculateDonationQuote(rules, input);
    expect(
      calculateDonationPreview(rules, { ...input, coverCommission: false }),
    ).toEqual({
      donationAmountMinor: quote.amountMinor,
      payerAmountMinor: quote.amountMinor,
      currency: quote.currency,
      damage: quote.damage,
      platformFeeMinor: quote.platformFeeMinor,
      streamerAmountMinor: quote.streamerAmountMinor,
      commissionBasisPoints: quote.commissionBasisPoints,
      coverCommission: false,
    });
  });

  it('does not let the surcharge cross damage bands or satisfy a minimum', () => {
    const input = {
      currency: 'RUB',
      commissionBasisPoints: 1_200,
      coverCommission: true,
    };
    const belowMinimum = calculateDonationPreview(rules, {
      ...input,
      amountMinor: 9_000n,
    });
    expect(belowMinimum.payerAmountMinor).toBeGreaterThan(10_000n);
    expect(belowMinimum.damage).toMatchObject({
      matched: false,
      attemptedDamage: 0n,
    });
    const belowMaximum = calculateDonationPreview(rules, {
      ...input,
      amountMinor: 49_999n,
    });
    expect(belowMaximum.payerAmountMinor).toBeGreaterThan(50_000n);
    expect(belowMaximum.damage).toMatchObject({
      matched: true,
      attemptedDamage: 250n,
    });
  });

  it.each(['USD', 'EUR', 'JPY'])(
    'uses %s minor units without FX conversion',
    (currency) => {
      const preview = calculateDonationPreview(
        {
          ...rules,
          donationBands: [{ currency, minimumAmountMinor: 1n, damage: 7n }],
        },
        {
          amountMinor: 101n,
          currency,
          commissionBasisPoints: 1_200,
          coverCommission: true,
        },
      );
      expect(preview).toMatchObject({
        currency,
        payerAmountMinor: 115n,
        streamerAmountMinor: 101n,
        platformFeeMinor: 14n,
        damage: { attemptedDamage: 7n },
      });
    },
  );

  it('is exact above Number.MAX_SAFE_INTEGER and rounds gross upward minimally', () => {
    for (const amount of [1n, 101n, 9_007_199_254_740_993n]) {
      for (const rate of [0, 1, 750, 1_200, 9_999]) {
        const result = calculateDonationPreview(rules, {
          amountMinor: amount,
          currency: 'RUB',
          commissionBasisPoints: rate,
          coverCommission: true,
        });
        const netRate = 10_000n - BigInt(rate);
        expect(result.payerAmountMinor * netRate).toBeGreaterThanOrEqual(
          amount * 10_000n,
        );
        expect((result.payerAmountMinor - 1n) * netRate).toBeLessThan(
          amount * 10_000n,
        );
        expect(result.streamerAmountMinor).toBe(amount);
        expect(result.streamerAmountMinor + result.platformFeeMinor).toBe(
          result.payerAmountMinor,
        );
      }
    }
  });

  it('rejects an impossible covered 100% fee but preserves uncovered quotes', () => {
    const input = {
      amountMinor: 10_000n,
      currency: 'RUB',
      commissionBasisPoints: 10_000,
    };
    expect(() =>
      calculateDonationPreview(rules, { ...input, coverCommission: true }),
    ).toThrow(RangeError);
    expect(
      calculateDonationPreview(rules, { ...input, coverCommission: false }),
    ).toMatchObject({
      payerAmountMinor: 10_000n,
      platformFeeMinor: 10_000n,
      streamerAmountMinor: 0n,
    });
  });

  it.each([-1, 10_001, 1.5, NaN, Infinity])(
    'rejects invalid rate %s',
    (commissionBasisPoints) => {
      expect(() =>
        calculateDonationPreview(rules, {
          amountMinor: 100n,
          currency: 'RUB',
          commissionBasisPoints,
          coverCommission: true,
        }),
      ).toThrow(RangeError);
    },
  );

  it.each([0n, -1n])('rejects nonpositive donation %s', (amountMinor) => {
    expect(() =>
      calculateDonationPreview(rules, {
        amountMinor,
        currency: 'RUB',
        commissionBasisPoints: 1_200,
        coverCommission: true,
      }),
    ).toThrow(RangeError);
  });
});
