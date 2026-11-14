import { describe, expect, it } from 'vitest';
import {
  isCurrentPublicQuote,
  isCurrentPublicPreview,
} from './public-donation-quote';

describe('public quote freshness', () => {
  const now = Date.parse('2026-10-03T00:00:00Z');
  const quote = {
    id: 'quote',
    battleId: 'boss-a',
    amount: { amountMinor: '10000', currency: 'RUB' },
    expectedDamage: '500',
    expiresAt: '2026-10-03T00:05:00Z',
  };
  const expected = {
    battleId: 'boss-a',
    amountMinor: '10000',
    currency: 'RUB',
  };
  it('accepts only the exact current frozen amount and battle', () => {
    expect(isCurrentPublicQuote(quote, expected, now)).toBe(true);
    for (const input of [
      { ...expected, battleId: 'boss-b' },
      { ...expected, currency: 'USD' },
      { ...expected, amountMinor: '20000' },
    ])
      expect(isCurrentPublicQuote(quote, input, now)).toBe(false);
  });
  it('rejects expired, invalid and negative damage quotes', () => {
    expect(
      isCurrentPublicQuote(quote, expected, Date.parse(quote.expiresAt)),
    ).toBe(false);
    expect(
      isCurrentPublicQuote({ ...quote, expiresAt: 'invalid' }, expected, now),
    ).toBe(false);
    expect(
      isCurrentPublicQuote({ ...quote, expectedDamage: '-1' }, expected, now),
    ).toBe(false);
  });
});

describe('public nonfinancial preview validation', () => {
  const expected = {
    battleId: 'boss-a',
    amountMinor: '50000',
    currency: 'RUB',
    coverCommission: true,
  };
  const preview = {
    mode: 'preview',
    moneyMovementEnabled: false,
    battleId: 'boss-a',
    currency: 'RUB',
    donationAmountMinor: '50000',
    payerAmountMinor: '56819',
    platformFeeMinor: '6819',
    streamerAmountMinor: '50000',
    expectedDamage: '250',
    coverCommission: true,
    commissionBasisPoints: 1200,
    commissionRevision: 1,
  };
  it('accepts exact covered and uncovered server estimates', () => {
    expect(isCurrentPublicPreview(preview, expected)).toBe(true);
    expect(
      isCurrentPublicPreview(
        {
          ...preview,
          coverCommission: false,
          payerAmountMinor: '50000',
          platformFeeMinor: '6000',
          streamerAmountMinor: '44000',
        },
        { ...expected, coverCommission: false },
      ),
    ).toBe(true);
  });
  it.each([
    { battleId: 'boss-b' },
    { currency: 'USD' },
    { amountMinor: '10000' },
    { coverCommission: false },
  ])('rejects a stale selection %j', (changed) => {
    expect(isCurrentPublicPreview(preview, { ...expected, ...changed })).toBe(
      false,
    );
  });
  it.each([
    null,
    [],
    {},
    { ...preview, mode: 'payment' },
    { ...preview, moneyMovementEnabled: true },
    { ...preview, payerAmountMinor: '56818', platformFeeMinor: '6818' },
    { ...preview, streamerAmountMinor: '50001', platformFeeMinor: '6818' },
    { ...preview, platformFeeMinor: '6000' },
    { ...preview, expectedDamage: '-1' },
    { ...preview, payerAmountMinor: '9'.repeat(100) },
    { ...preview, commissionBasisPoints: 10000 },
    { ...preview, commissionBasisPoints: NaN },
    { ...preview, commissionRevision: 0 },
  ])('rejects malformed or inconsistent estimates %j', (value) => {
    expect(isCurrentPublicPreview(value, expected)).toBe(false);
  });
});
