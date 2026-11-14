import { randomUUID } from 'node:crypto';
import {
  transitionPaymentTransaction,
  type PaymentTransactionStatus,
} from '@boss-battle/domain';
import { and, desc, eq, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  donationQuotes,
  inboundEvents,
  outboxEvents,
  paymentAccounts,
  paymentOperations,
  paymentTransactions,
} from './schema.js';

export type PaymentTransaction = Readonly<{
  id: string;
  quoteId: string;
  streamerId: string;
  battleId: string;
  paymentAccountId: string;
  provider: string;
  providerPaymentId?: string;
  checkoutIdempotencyKey: string;
  status: PaymentTransactionStatus;
  amountMinor: bigint;
  currency: string;
  expectedDamage: bigint;
  finalDamage?: bigint;
  providerFeeMinor?: bigint;
  platformFeeMinor: bigint;
  streamerGrossMinor: bigint;
  streamerNetMinor?: bigint;
  commissionBasisPoints: number;
  commissionRevision: number;
  donorTwitchUserId?: string;
  donorDisplayName?: string;
  donorMessage?: string;
  donorIsAnonymous: boolean;
  donorShowPublicly: boolean;
  checkoutUrl?: string;
  expiresAt: string;
  succeededAt?: string;
  cancelledAt?: string;
  failedAt?: string;
  refundedAt?: string;
  disputedAt?: string;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}>;

export type PaymentOperation = Readonly<{
  id: string;
  transactionId: string;
  provider: string;
  providerOperationId?: string;
  operationType: string;
  status: string;
  amountMinor: bigint;
  currency: string;
  idempotencyKey: string;
  occurredAt: string;
  createdAt: string;
}>;

export type DailyPaymentTotal = Readonly<{
  day: string;
  currency: string;
  donations: string;
  incomeMinor: string;
}>;

export class DonationQuoteNotFoundError extends Error {
  public constructor() {
    super('Donation quote was not found.');
    this.name = 'DonationQuoteNotFoundError';
  }
}

export class DonationQuoteExpiredError extends Error {
  public constructor() {
    super('Donation quote has expired.');
    this.name = 'DonationQuoteExpiredError';
  }
}

export class DonationQuoteConsumedError extends Error {
  public constructor() {
    super('Donation quote has already been used for another checkout.');
    this.name = 'DonationQuoteConsumedError';
  }
}

export class CheckoutIdempotencyConflictError extends Error {
  public constructor() {
    super('The checkout idempotency key was used with different input.');
    this.name = 'CheckoutIdempotencyConflictError';
  }
}

export class PaymentAccountCapabilityError extends Error {
  public constructor() {
    super('The selected payment account is no longer able to create checkout.');
    this.name = 'PaymentAccountCapabilityError';
  }
}

export class PaymentTransactionNotFoundError extends Error {
  public constructor() {
    super('Payment transaction was not found.');
    this.name = 'PaymentTransactionNotFoundError';
  }
}

export class ProviderCheckoutConflictError extends Error {
  public constructor() {
    super('Provider checkout details do not match the stored transaction.');
    this.name = 'ProviderCheckoutConflictError';
  }
}

export class ProviderPaymentNotFoundError extends Error {
  public constructor() {
    super('Provider payment does not match a stored transaction.');
    this.name = 'ProviderPaymentNotFoundError';
  }
}

export class ProviderPaymentAmountMismatchError extends Error {
  public constructor() {
    super(
      'Provider payment amount or currency does not match the transaction.',
    );
    this.name = 'ProviderPaymentAmountMismatchError';
  }
}

export class ProviderFinancialBreakdownError extends Error {
  public constructor() {
    super('Provider fee leaves an invalid streamer settlement amount.');
    this.name = 'ProviderFinancialBreakdownError';
  }
}

export class PaymentTransactionStore {
  public constructor(private readonly db: Database) {}

  public async reserveCheckout(input: {
    quoteId: string;
    idempotencyKey: string;
    donorTwitchUserId?: string;
    donorDisplayName?: string;
    donorMessage?: string;
    donorIsAnonymous: boolean;
    donorShowPublicly: boolean;
    now: string;
  }): Promise<PaymentTransaction> {
    const idempotencyKey = requireText(
      input.idempotencyKey,
      'idempotencyKey',
      200,
    );
    const donor = normalizeDonor(input);

    return this.db.transaction(async (transaction) => {
      const [quote] = await transaction
        .select()
        .from(donationQuotes)
        .where(eq(donationQuotes.id, input.quoteId))
        .for('update');
      if (quote === undefined) throw new DonationQuoteNotFoundError();

      const [existing] = await transaction
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.quoteId, quote.id));
      if (existing !== undefined) {
        assertSameCheckout(existing, idempotencyKey, donor);
        return mapPaymentTransaction(existing);
      }

      if (quote.status !== 'active') throw new DonationQuoteConsumedError();
      if (Date.parse(quote.expiresAt) <= Date.parse(input.now)) {
        throw new DonationQuoteExpiredError();
      }

      const [account] = await transaction
        .select()
        .from(paymentAccounts)
        .where(eq(paymentAccounts.id, quote.paymentAccountId));
      if (
        account === undefined ||
        account.provider !== quote.paymentProvider ||
        account.status === 'restricted' ||
        account.status === 'disabled' ||
        !account.chargesEnabled ||
        !account.payoutsEnabled ||
        !account.platformFeesEnabled ||
        !account.supportedCurrencies.some(
          (currency) => currency.trim().toUpperCase() === quote.currency,
        )
      ) {
        throw new PaymentAccountCapabilityError();
      }

      const [created] = await transaction
        .insert(paymentTransactions)
        .values({
          id: randomUUID(),
          quoteId: quote.id,
          streamerId: quote.streamerId,
          battleId: quote.battleId,
          paymentAccountId: quote.paymentAccountId,
          provider: quote.paymentProvider,
          checkoutIdempotencyKey: idempotencyKey,
          status: 'created',
          amountMinor: quote.amountMinor,
          currency: quote.currency,
          expectedDamage: quote.expectedDamage,
          platformFeeMinor: quote.platformFeeMinor,
          streamerGrossMinor: quote.streamerAmountMinor,
          commissionBasisPoints: quote.commissionBasisPoints,
          commissionRevision: quote.commissionRevision,
          ...donor,
          expiresAt: quote.expiresAt,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning();
      if (created === undefined) {
        throw new Error('Payment transaction was not created.');
      }
      await transaction
        .update(donationQuotes)
        .set({ status: 'consumed' })
        .where(
          and(
            eq(donationQuotes.id, quote.id),
            eq(donationQuotes.status, 'active'),
          ),
        );
      return mapPaymentTransaction(created);
    });
  }

  public async listForStreamer(
    streamerId: string,
    limit = 50,
    options?: Readonly<{ beforeId?: string; messageOnly?: boolean }>,
  ): Promise<readonly PaymentTransaction[]> {
    const [before] =
      options?.beforeId === undefined
        ? []
        : await this.db
            .select({
              id: paymentTransactions.id,
              createdAt: paymentTransactions.createdAt,
            })
            .from(paymentTransactions)
            .where(
              and(
                eq(paymentTransactions.streamerId, streamerId),
                eq(paymentTransactions.id, options.beforeId),
              ),
            )
            .limit(1);
    if (options?.beforeId !== undefined && before === undefined) return [];
    const rows = await this.db
      .select()
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.streamerId, streamerId),
          options?.messageOnly
            ? isNotNull(paymentTransactions.donorMessage)
            : undefined,
          before === undefined
            ? undefined
            : or(
                lt(paymentTransactions.createdAt, before.createdAt),
                and(
                  eq(paymentTransactions.createdAt, before.createdAt),
                  lt(paymentTransactions.id, before.id),
                ),
              ),
        ),
      )
      .orderBy(
        desc(paymentTransactions.createdAt),
        desc(paymentTransactions.id),
      )
      .limit(Math.min(Math.max(limit, 1), 101));
    return rows.map(mapPaymentTransaction);
  }

  public async dailyTotalsForStreamer(
    streamerId: string,
    days: number,
    timeZone: string,
  ): Promise<readonly DailyPaymentTotal[]> {
    const localDay = sql<string>`to_char(${paymentTransactions.succeededAt} AT TIME ZONE ${timeZone}, 'YYYY-MM-DD')`;
    const start = sql`(((now() AT TIME ZONE ${timeZone})::date - ${days - 1}::integer)::timestamp AT TIME ZONE ${timeZone})`;
    const end = sql`(((now() AT TIME ZONE ${timeZone})::date + 1)::timestamp AT TIME ZONE ${timeZone})`;
    return this.db
      .select({
        day: localDay,
        currency: paymentTransactions.currency,
        donations: sql<string>`count(*)::text`,
        incomeMinor: sql<string>`sum(coalesce(${paymentTransactions.streamerNetMinor}, ${paymentTransactions.streamerGrossMinor}))::text`,
      })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.streamerId, streamerId),
          eq(paymentTransactions.status, 'succeeded'),
          isNotNull(paymentTransactions.succeededAt),
          sql`${paymentTransactions.succeededAt} >= ${start}`,
          sql`${paymentTransactions.succeededAt} < ${end}`,
        ),
      )
      .groupBy(sql`1`, sql`2`)
      .orderBy(sql`1`, sql`2`);
  }

  public async getForStreamer(
    streamerId: string,
    transactionId: string,
  ): Promise<PaymentTransaction | undefined> {
    const [row] = await this.db
      .select()
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.id, transactionId),
          eq(paymentTransactions.streamerId, streamerId),
        ),
      );
    return row === undefined ? undefined : mapPaymentTransaction(row);
  }

  public async getPublicStatus(
    transactionId: string,
  ): Promise<PaymentTransaction | undefined> {
    const [row] = await this.db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, transactionId));
    return row === undefined ? undefined : mapPaymentTransaction(row);
  }

  public async listOperations(
    streamerId: string,
    transactionId: string,
  ): Promise<readonly PaymentOperation[] | undefined> {
    const transaction = await this.getForStreamer(streamerId, transactionId);
    if (transaction === undefined) return undefined;
    const rows = await this.db
      .select()
      .from(paymentOperations)
      .where(eq(paymentOperations.transactionId, transactionId))
      .orderBy(desc(paymentOperations.occurredAt), desc(paymentOperations.id));
    return rows.map((row) => ({
      id: row.id,
      transactionId: row.transactionId,
      provider: row.provider,
      ...(row.providerOperationId === null
        ? {}
        : { providerOperationId: row.providerOperationId }),
      operationType: row.operationType,
      status: row.status,
      amountMinor: row.amountMinor,
      currency: row.currency,
      idempotencyKey: row.idempotencyKey,
      occurredAt: iso(row.occurredAt),
      createdAt: iso(row.createdAt),
    }));
  }

  public async attachProviderCheckout(input: {
    transactionId: string;
    providerPaymentId: string;
    checkoutUrl: string;
    providerState?: Readonly<Record<string, unknown>>;
    updatedAt: string;
  }): Promise<PaymentTransaction> {
    const providerPaymentId = requireText(
      input.providerPaymentId,
      'providerPaymentId',
      500,
    );
    const checkoutUrl = requireHttpsUrl(input.checkoutUrl);

    return this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, input.transactionId))
        .for('update');
      if (row === undefined) throw new PaymentTransactionNotFoundError();

      if (row.status === 'pending_viewer_action') {
        if (
          row.providerPaymentId !== providerPaymentId ||
          row.checkoutUrl !== checkoutUrl
        ) {
          throw new ProviderCheckoutConflictError();
        }
        return mapPaymentTransaction(row);
      }

      const next = transitionPaymentTransaction(
        paymentState(row),
        'pending_viewer_action',
        input.updatedAt,
      );
      const [updated] = await transaction
        .update(paymentTransactions)
        .set({
          providerPaymentId,
          checkoutUrl,
          providerState: input.providerState ?? {},
          status: next.status,
          version: next.version,
          updatedAt: next.updatedAt,
        })
        .where(eq(paymentTransactions.id, row.id))
        .returning();
      if (updated === undefined) {
        throw new Error('Provider checkout was not attached.');
      }
      return mapPaymentTransaction(updated);
    });
  }

  public async applyVerifiedProviderEvent(input: {
    provider: string;
    providerPaymentId: string;
    providerEventId: string;
    providerOperationId?: string;
    operationType: 'authorization' | 'capture' | 'cancellation' | 'dispute';
    operationStatus: 'pending' | 'succeeded' | 'failed';
    nextStatus:
      'processing' | 'succeeded' | 'cancelled' | 'failed' | 'disputed';
    amountMinor: bigint;
    currency: string;
    providerFeeMinor?: bigint;
    providerState: Readonly<Record<string, unknown>>;
    providerPayload: Readonly<Record<string, unknown>>;
    occurredAt: string;
  }): Promise<
    Readonly<{
      kind: 'applied' | 'duplicate';
      transaction: PaymentTransaction;
    }>
  > {
    const provider = requireText(input.provider, 'provider', 64);
    const providerPaymentId = requireText(
      input.providerPaymentId,
      'providerPaymentId',
      500,
    );
    const providerEventId = requireText(
      input.providerEventId,
      'providerEventId',
      500,
    );
    const currency = input.currency.trim().toUpperCase();

    return this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.provider, provider),
            eq(paymentTransactions.providerPaymentId, providerPaymentId),
          ),
        )
        .for('update');
      if (row === undefined) throw new ProviderPaymentNotFoundError();

      const [existingOperation] = await transaction
        .select({ id: paymentOperations.id })
        .from(paymentOperations)
        .where(
          and(
            eq(paymentOperations.transactionId, row.id),
            eq(paymentOperations.idempotencyKey, providerEventId),
          ),
        );
      if (existingOperation !== undefined) {
        return { kind: 'duplicate', transaction: mapPaymentTransaction(row) };
      }

      if (row.amountMinor !== input.amountMinor || row.currency !== currency) {
        throw new ProviderPaymentAmountMismatchError();
      }

      let next = paymentState(row);
      if (
        input.nextStatus === 'succeeded' &&
        (next.status === 'created' || next.status === 'pending_viewer_action')
      ) {
        next = transitionPaymentTransaction(
          next,
          'processing',
          input.occurredAt,
        );
      }
      const previousStatus = next.status;
      next = transitionPaymentTransaction(
        next,
        input.nextStatus,
        input.occurredAt,
      );

      let providerFeeMinor = row.providerFeeMinor;
      let streamerNetMinor = row.streamerNetMinor;
      if (input.nextStatus === 'succeeded') {
        if (
          input.providerFeeMinor === undefined ||
          input.providerFeeMinor < 0n ||
          input.providerFeeMinor + row.platformFeeMinor > row.amountMinor
        ) {
          throw new ProviderFinancialBreakdownError();
        }
        providerFeeMinor = input.providerFeeMinor;
        streamerNetMinor =
          row.amountMinor - row.platformFeeMinor - input.providerFeeMinor;
      }

      await transaction.insert(paymentOperations).values({
        id: randomUUID(),
        transactionId: row.id,
        provider,
        providerOperationId: input.providerOperationId,
        operationType: input.operationType,
        status: input.operationStatus,
        amountMinor: input.amountMinor,
        currency,
        idempotencyKey: providerEventId,
        providerPayload: input.providerPayload,
        occurredAt: input.occurredAt,
        createdAt: input.occurredAt,
      });

      const [updated] = await transaction
        .update(paymentTransactions)
        .set({
          status: next.status,
          providerState: input.providerState,
          providerFeeMinor,
          streamerNetMinor,
          succeededAt: next.succeededAt,
          cancelledAt: next.cancelledAt,
          failedAt: next.failedAt,
          disputedAt: next.disputedAt,
          version: next.version,
          updatedAt: next.updatedAt,
        })
        .where(eq(paymentTransactions.id, row.id))
        .returning();
      if (updated === undefined) {
        throw new Error('Payment transaction was not updated.');
      }

      if (input.nextStatus === 'succeeded' && previousStatus !== 'succeeded') {
        const publicDonor =
          row.donorIsAnonymous || !row.donorShowPublicly
            ? {
                twitchUserId: `payment:${row.id}`,
                displayName: 'Anonymous',
              }
            : {
                twitchUserId: row.donorTwitchUserId ?? `payment:${row.id}`,
                displayName: row.donorDisplayName ?? 'Viewer',
              };
        await transaction.insert(inboundEvents).values({
          id: randomUUID(),
          provider: 'boss_battle_payment',
          providerEventId: row.id,
          providerEventType: 'payment.succeeded.v1',
          streamerId: row.streamerId,
          occurredAt: input.occurredAt,
          receivedAt: input.occurredAt,
          rawPayload: {
            transactionId: row.id,
            battleId: row.battleId,
            attemptedDamage: row.expectedDamage.toString(),
            twitchUserId: publicDonor.twitchUserId,
            displayName: publicDonor.displayName,
          },
          processingStatus: 'pending',
          availableAt: input.occurredAt,
        });
        await transaction.insert(outboxEvents).values({
          id: randomUUID(),
          streamerId: row.streamerId,
          aggregateType: 'payment_transaction',
          aggregateId: row.id,
          aggregateVersion: next.version,
          eventType: 'payment.succeeded.v1',
          schemaVersion: 1,
          payload: {
            type: 'payment.succeeded.v1',
            transactionId: row.id,
            battleId: row.battleId,
            provider: row.provider,
            providerPaymentId,
            amountMinor: row.amountMinor.toString(),
            currency: row.currency,
            expectedDamage: row.expectedDamage.toString(),
            donorTwitchUserId: row.donorTwitchUserId,
            donorDisplayName: row.donorDisplayName,
            donorIsAnonymous: row.donorIsAnonymous,
            donorShowPublicly: row.donorShowPublicly,
            succeededAt: input.occurredAt,
          },
          createdAt: input.occurredAt,
          availableAt: input.occurredAt,
        });
      }

      return { kind: 'applied', transaction: mapPaymentTransaction(updated) };
    });
  }
}

type TransactionRow = typeof paymentTransactions.$inferSelect;

function normalizeDonor(input: {
  donorTwitchUserId?: string;
  donorDisplayName?: string;
  donorMessage?: string;
  donorIsAnonymous: boolean;
  donorShowPublicly: boolean;
}) {
  return {
    ...(input.donorTwitchUserId === undefined
      ? {}
      : {
          donorTwitchUserId: requireText(
            input.donorTwitchUserId,
            'donorTwitchUserId',
            100,
          ),
        }),
    ...(input.donorDisplayName === undefined
      ? {}
      : {
          donorDisplayName: requireText(
            input.donorDisplayName,
            'donorDisplayName',
            100,
          ),
        }),
    ...(input.donorMessage === undefined
      ? {}
      : {
          donorMessage: requireText(input.donorMessage, 'donorMessage', 500),
        }),
    donorIsAnonymous: input.donorIsAnonymous,
    donorShowPublicly: input.donorShowPublicly,
  };
}

function assertSameCheckout(
  row: TransactionRow,
  idempotencyKey: string,
  donor: ReturnType<typeof normalizeDonor>,
): void {
  if (
    row.checkoutIdempotencyKey !== idempotencyKey ||
    (row.donorTwitchUserId ?? undefined) !== donor.donorTwitchUserId ||
    (row.donorDisplayName ?? undefined) !== donor.donorDisplayName ||
    (row.donorMessage ?? undefined) !== donor.donorMessage ||
    row.donorIsAnonymous !== donor.donorIsAnonymous ||
    row.donorShowPublicly !== donor.donorShowPublicly
  ) {
    throw new CheckoutIdempotencyConflictError();
  }
}

function paymentState(row: TransactionRow) {
  return {
    status: parsePaymentStatus(row.status),
    version: row.version,
    updatedAt: row.updatedAt,
    ...(row.succeededAt === null ? {} : { succeededAt: row.succeededAt }),
    ...(row.cancelledAt === null ? {} : { cancelledAt: row.cancelledAt }),
    ...(row.failedAt === null ? {} : { failedAt: row.failedAt }),
    ...(row.refundedAt === null ? {} : { refundedAt: row.refundedAt }),
    ...(row.disputedAt === null ? {} : { disputedAt: row.disputedAt }),
  };
}

function mapPaymentTransaction(row: TransactionRow): PaymentTransaction {
  return {
    id: row.id,
    quoteId: row.quoteId,
    streamerId: row.streamerId,
    battleId: row.battleId,
    paymentAccountId: row.paymentAccountId,
    provider: row.provider,
    ...(row.providerPaymentId === null
      ? {}
      : { providerPaymentId: row.providerPaymentId }),
    checkoutIdempotencyKey: row.checkoutIdempotencyKey,
    status: parsePaymentStatus(row.status),
    amountMinor: row.amountMinor,
    currency: row.currency,
    expectedDamage: row.expectedDamage,
    ...(row.finalDamage === null ? {} : { finalDamage: row.finalDamage }),
    ...(row.providerFeeMinor === null
      ? {}
      : { providerFeeMinor: row.providerFeeMinor }),
    platformFeeMinor: row.platformFeeMinor,
    streamerGrossMinor: row.streamerGrossMinor,
    ...(row.streamerNetMinor === null
      ? {}
      : { streamerNetMinor: row.streamerNetMinor }),
    commissionBasisPoints: row.commissionBasisPoints,
    commissionRevision: row.commissionRevision,
    ...(row.donorTwitchUserId === null
      ? {}
      : { donorTwitchUserId: row.donorTwitchUserId }),
    ...(row.donorDisplayName === null
      ? {}
      : { donorDisplayName: row.donorDisplayName }),
    ...(row.donorMessage === null ? {} : { donorMessage: row.donorMessage }),
    donorIsAnonymous: row.donorIsAnonymous,
    donorShowPublicly: row.donorShowPublicly,
    ...(row.checkoutUrl === null ? {} : { checkoutUrl: row.checkoutUrl }),
    expiresAt: iso(row.expiresAt),
    ...(row.succeededAt === null ? {} : { succeededAt: iso(row.succeededAt) }),
    ...(row.cancelledAt === null ? {} : { cancelledAt: iso(row.cancelledAt) }),
    ...(row.failedAt === null ? {} : { failedAt: iso(row.failedAt) }),
    ...(row.refundedAt === null ? {} : { refundedAt: iso(row.refundedAt) }),
    ...(row.disputedAt === null ? {} : { disputedAt: iso(row.disputedAt) }),
    version: row.version,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function parsePaymentStatus(value: string): PaymentTransactionStatus {
  switch (value) {
    case 'created':
    case 'pending_viewer_action':
    case 'processing':
    case 'succeeded':
    case 'cancelled':
    case 'failed':
    case 'partially_refunded':
    case 'refunded':
    case 'disputed':
      return value;
    default:
      throw new TypeError(`Unsupported payment status: ${value}`);
  }
}

function requireText(value: string, name: string, maximumLength: number) {
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximumLength) {
    throw new TypeError(
      `${name} must contain from 1 to ${maximumLength} characters.`,
    );
  }
  return normalized;
}

function requireHttpsUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError('checkoutUrl must be a valid URL.');
  }
  if (url.protocol !== 'https:') {
    throw new TypeError('checkoutUrl must use HTTPS.');
  }
  return url.toString();
}

function iso(value: string): string {
  return new Date(value).toISOString();
}
