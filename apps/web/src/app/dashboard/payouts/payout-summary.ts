export type FinanceTransaction = Readonly<{
  id: string;
  provider: string;
  status: string;
  amount: Readonly<{ amountMinor: string; currency: string }>;
  fees: Readonly<{
    provider: string | null;
    platform: string;
    streamerGross: string;
    streamerNet: string | null;
  }>;
  createdAt: string;
  succeededAt: string | null;
}>;

export type CurrencySummary = Readonly<{
  currency: string;
  successfulCount: number;
  grossMinor: string;
  platformFeeMinor: string;
  providerFeeMinor: string;
  netMinor: string;
}>;

export type PayoutSummary = Readonly<{
  currencies: readonly CurrencySummary[];
  pendingCount: number;
  reversedCount: number;
}>;

export function summarizeTransactions(
  transactions: readonly FinanceTransaction[],
): PayoutSummary {
  const currencies = new Map<
    string,
    {
      successfulCount: number;
      grossMinor: bigint;
      platformFeeMinor: bigint;
      providerFeeMinor: bigint;
      netMinor: bigint;
    }
  >();
  let pendingCount = 0;
  let reversedCount = 0;

  for (const transaction of transactions) {
    if (
      transaction.status === 'created' ||
      transaction.status === 'pending_viewer_action' ||
      transaction.status === 'processing'
    ) {
      pendingCount += 1;
    }
    if (
      transaction.status === 'partially_refunded' ||
      transaction.status === 'refunded' ||
      transaction.status === 'disputed'
    ) {
      reversedCount += 1;
    }
    if (transaction.status !== 'succeeded') continue;

    const currency = transaction.amount.currency.toUpperCase();
    const current = currencies.get(currency) ?? {
      successfulCount: 0,
      grossMinor: 0n,
      platformFeeMinor: 0n,
      providerFeeMinor: 0n,
      netMinor: 0n,
    };
    current.successfulCount += 1;
    current.grossMinor += BigInt(transaction.amount.amountMinor);
    current.platformFeeMinor += BigInt(transaction.fees.platform);
    current.providerFeeMinor += BigInt(transaction.fees.provider ?? '0');
    current.netMinor += BigInt(
      transaction.fees.streamerNet ?? transaction.fees.streamerGross,
    );
    currencies.set(currency, current);
  }

  return {
    currencies: [...currencies.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([currency, summary]) => ({
        currency,
        successfulCount: summary.successfulCount,
        grossMinor: summary.grossMinor.toString(),
        platformFeeMinor: summary.platformFeeMinor.toString(),
        providerFeeMinor: summary.providerFeeMinor.toString(),
        netMinor: summary.netMinor.toString(),
      })),
    pendingCount,
    reversedCount,
  };
}
