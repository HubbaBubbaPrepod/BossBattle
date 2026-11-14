import {
  calculateDamage,
  type BattleDamageRules,
  type DamageCalculation,
} from './damage-rules.js';

export type DonationQuoteCalculation = Readonly<{
  amountMinor: bigint;
  currency: string;
  damage: DamageCalculation;
  platformFeeMinor: bigint;
  streamerAmountMinor: bigint;
  commissionBasisPoints: number;
}>;

export type DonationPreviewCalculation = Readonly<{
  donationAmountMinor: bigint;
  payerAmountMinor: bigint;
  currency: string;
  damage: DamageCalculation;
  platformFeeMinor: bigint;
  streamerAmountMinor: bigint;
  commissionBasisPoints: number;
  coverCommission: boolean;
}>;

/** Pure estimate only: does not create a quote, payment or balance credit. */
export function calculateDonationPreview(
  rules: BattleDamageRules,
  input: Readonly<{
    amountMinor: bigint;
    currency: string;
    commissionBasisPoints: number;
    coverCommission: boolean;
  }>,
): DonationPreviewCalculation {
  // Preserve existing quote rounding and calculate damage from the donation,
  // never from the surcharge (which may cross into a different damage band).
  const quote = calculateDonationQuote(rules, input);
  if (input.coverCommission && input.commissionBasisPoints === 10_000) {
    throw new RangeError('A 100% commission cannot be covered.');
  }

  const netRate = 10_000n - BigInt(input.commissionBasisPoints);
  const payerAmountMinor = input.coverCommission
    ? (input.amountMinor * 10_000n + netRate - 1n) / netRate
    : input.amountMinor;
  const streamerAmountMinor = input.coverCommission
    ? input.amountMinor
    : quote.streamerAmountMinor;

  return {
    donationAmountMinor: input.amountMinor,
    payerAmountMinor,
    currency: quote.currency,
    damage: quote.damage,
    // Allocate the ceil-rounding remainder to the fee so the requested net is
    // exact and payer = fee + streamer for every currency's minor unit.
    platformFeeMinor: payerAmountMinor - streamerAmountMinor,
    streamerAmountMinor,
    commissionBasisPoints: input.commissionBasisPoints,
    coverCommission: input.coverCommission,
  };
}

export function calculateDonationQuote(
  rules: BattleDamageRules,
  input: Readonly<{
    amountMinor: bigint;
    currency: string;
    commissionBasisPoints: number;
  }>,
): DonationQuoteCalculation {
  if (input.amountMinor <= 0n) {
    throw new RangeError('amountMinor must be greater than zero.');
  }
  if (
    !Number.isInteger(input.commissionBasisPoints) ||
    input.commissionBasisPoints < 0 ||
    input.commissionBasisPoints > 10_000
  ) {
    throw new RangeError(
      'commissionBasisPoints must be an integer from 0 to 10000.',
    );
  }

  const currency = input.currency.trim().toUpperCase();
  const damage = calculateDamage(rules, {
    source: 'donation',
    amountMinor: input.amountMinor,
    currency,
  });
  const platformFeeMinor =
    (input.amountMinor * BigInt(input.commissionBasisPoints)) / 10_000n;

  return {
    amountMinor: input.amountMinor,
    currency,
    damage,
    platformFeeMinor,
    streamerAmountMinor: input.amountMinor - platformFeeMinor,
    commissionBasisPoints: input.commissionBasisPoints,
  };
}
