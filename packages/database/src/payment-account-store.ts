import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import { paymentAccounts } from './schema.js';

export type PaymentAccountStatus =
  | 'not_started'
  | 'information_required'
  | 'provider_review'
  | 'charges_enabled'
  | 'payouts_enabled'
  | 'restricted'
  | 'disabled';

export type PaymentAccount = Readonly<{
  id: string;
  streamerId: string;
  provider: string;
  providerAccountId?: string;
  country: string;
  settlementCurrency: string;
  supportedCurrencies: readonly string[];
  status: PaymentAccountStatus;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  platformFeesEnabled: boolean;
  capabilitySnapshot: Readonly<Record<string, unknown>>;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}>;

export class PaymentAccountStore {
  public constructor(private readonly db: Database) {}

  public async listForStreamer(
    streamerId: string,
  ): Promise<readonly PaymentAccount[]> {
    const rows = await this.db
      .select()
      .from(paymentAccounts)
      .where(eq(paymentAccounts.streamerId, streamerId))
      .orderBy(asc(paymentAccounts.createdAt), asc(paymentAccounts.id));
    return rows.map(mapPaymentAccount);
  }

  public async upsertProviderState(input: {
    streamerId: string;
    provider: string;
    providerAccountId?: string;
    country: string;
    settlementCurrency: string;
    supportedCurrencies: readonly string[];
    status: PaymentAccountStatus;
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    platformFeesEnabled: boolean;
    capabilitySnapshot: Readonly<Record<string, unknown>>;
    updatedAt: string;
  }): Promise<PaymentAccount> {
    const provider = requireIdentifier(input.provider, 'provider');
    const country = normalizeCountry(input.country);
    const settlementCurrency = normalizeCurrency(input.settlementCurrency);
    const supportedCurrencies = [
      ...new Set(input.supportedCurrencies.map(normalizeCurrency)),
    ];
    if (supportedCurrencies.length === 0) {
      throw new RangeError('supportedCurrencies must not be empty.');
    }

    const [row] = await this.db
      .insert(paymentAccounts)
      .values({
        id: randomUUID(),
        streamerId: input.streamerId,
        provider,
        providerAccountId: input.providerAccountId,
        country,
        settlementCurrency,
        supportedCurrencies,
        status: input.status,
        chargesEnabled: input.chargesEnabled,
        payoutsEnabled: input.payoutsEnabled,
        platformFeesEnabled: input.platformFeesEnabled,
        capabilitySnapshot: input.capabilitySnapshot,
        updatedAt: input.updatedAt,
      })
      .onConflictDoUpdate({
        target: [paymentAccounts.streamerId, paymentAccounts.provider],
        set: {
          providerAccountId: input.providerAccountId,
          country,
          settlementCurrency,
          supportedCurrencies,
          status: input.status,
          chargesEnabled: input.chargesEnabled,
          payoutsEnabled: input.payoutsEnabled,
          platformFeesEnabled: input.platformFeesEnabled,
          capabilitySnapshot: input.capabilitySnapshot,
          version: sql`${paymentAccounts.version} + 1`,
          updatedAt: input.updatedAt,
        },
      })
      .returning();
    if (row === undefined) throw new Error('Payment account was not saved.');
    return mapPaymentAccount(row);
  }
}

function mapPaymentAccount(
  row: typeof paymentAccounts.$inferSelect,
): PaymentAccount {
  return {
    id: row.id,
    streamerId: row.streamerId,
    provider: row.provider,
    ...(row.providerAccountId === null
      ? {}
      : { providerAccountId: row.providerAccountId }),
    country: row.country,
    settlementCurrency: row.settlementCurrency,
    supportedCurrencies: row.supportedCurrencies,
    status: parsePaymentAccountStatus(row.status),
    chargesEnabled: row.chargesEnabled,
    payoutsEnabled: row.payoutsEnabled,
    platformFeesEnabled: row.platformFeesEnabled,
    capabilitySnapshot: row.capabilitySnapshot,
    version: row.version,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function normalizeCountry(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalized)) {
    throw new TypeError('country must be a two-letter ISO code.');
  }
  return normalized;
}

function normalizeCurrency(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new TypeError('currency must be a three-letter ISO code.');
  }
  return normalized;
}

function requireIdentifier(value: string, name: string): string {
  const normalized = value.trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(normalized)) {
    throw new TypeError(`${name} is not a valid identifier.`);
  }
  return normalized;
}

function parsePaymentAccountStatus(value: string): PaymentAccountStatus {
  switch (value) {
    case 'not_started':
    case 'information_required':
    case 'provider_review':
    case 'charges_enabled':
    case 'payouts_enabled':
    case 'restricted':
    case 'disabled':
      return value;
    default:
      throw new TypeError(`Unsupported payment account status: ${value}`);
  }
}
