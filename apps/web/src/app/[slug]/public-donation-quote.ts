export type PublicDonationQuote = Readonly<{
  id: string;
  battleId: string;
  amount: Readonly<{ amountMinor: string; currency: string }>;
  expectedDamage: string;
  expiresAt: string;
}>;

export type PublicDonationPreview = Readonly<{
  mode: 'preview';
  moneyMovementEnabled: false;
  battleId: string;
  currency: string;
  donationAmountMinor: string;
  payerAmountMinor: string;
  platformFeeMinor: string;
  streamerAmountMinor: string;
  expectedDamage: string;
  coverCommission: boolean;
  commissionBasisPoints: number;
  commissionRevision: number;
}>;

export function isCurrentPublicPreview(
  value: unknown,
  expected: Readonly<{
    battleId: string;
    amountMinor: string;
    currency: string;
    coverCommission: boolean;
  }>,
): value is PublicDonationPreview {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const result = value as Record<string, unknown>;
  if (
    result.mode !== 'preview' ||
    result.moneyMovementEnabled !== false ||
    result.battleId !== expected.battleId ||
    result.currency !== expected.currency ||
    result.donationAmountMinor !== expected.amountMinor ||
    result.coverCommission !== expected.coverCommission ||
    typeof result.commissionBasisPoints !== 'number' ||
    !Number.isInteger(result.commissionBasisPoints) ||
    result.commissionBasisPoints < 0 ||
    result.commissionBasisPoints > 10000 ||
    typeof result.commissionRevision !== 'number' ||
    !Number.isSafeInteger(result.commissionRevision) ||
    result.commissionRevision < 1
  )
    return false;
  const decimal = (v: unknown): v is string =>
    typeof v === 'string' && /^\d{1,24}$/.test(v);
  if (
    !decimal(result.donationAmountMinor) ||
    !decimal(result.payerAmountMinor) ||
    !decimal(result.platformFeeMinor) ||
    !decimal(result.streamerAmountMinor) ||
    !decimal(result.expectedDamage)
  )
    return false;
  const donation = BigInt(result.donationAmountMinor);
  const gross = BigInt(result.payerAmountMinor);
  const fee = BigInt(result.platformFeeMinor);
  const net = BigInt(result.streamerAmountMinor);
  const rate = BigInt(result.commissionBasisPoints);
  if (donation <= 0n || gross !== fee + net) return false;
  if (!expected.coverCommission)
    return gross === donation && fee === (donation * rate) / 10000n;
  const netRate = 10000n - rate;
  return (
    netRate > 0n &&
    net === donation &&
    gross === (donation * 10000n + netRate - 1n) / netRate
  );
}

export function isCurrentPublicQuote(
  quote: PublicDonationQuote,
  expected: Readonly<{
    battleId: string;
    amountMinor: string;
    currency: string;
  }>,
  now: number,
): boolean {
  return (
    quote.battleId === expected.battleId &&
    quote.amount?.amountMinor === expected.amountMinor &&
    quote.amount?.currency === expected.currency &&
    typeof quote.expectedDamage === 'string' &&
    /^\d+$/.test(quote.expectedDamage) &&
    Number.isFinite(Date.parse(quote.expiresAt)) &&
    Date.parse(quote.expiresAt) > now
  );
}
