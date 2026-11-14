import { randomUUID } from 'node:crypto';
import {
  calculateDonationPreview,
  calculateDonationQuote,
} from '@boss-battle/domain';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import { restoreBattleDamageRules } from './serialization.js';
import {
  battles,
  donationQuotes,
  paymentAccounts,
  streamers,
} from './schema.js';

export type DonationQuote = Readonly<{
  id: string;
  streamerId: string;
  battleId: string;
  paymentAccountId: string;
  paymentProvider: string;
  amountMinor: bigint;
  currency: string;
  expectedDamage: bigint;
  commissionBasisPoints: number;
  commissionRevision: number;
  platformFeeMinor: bigint;
  streamerAmountMinor: bigint;
  status: string;
  expiresAt: string;
  createdAt: string;
}>;

export class PublicStreamerNotFoundError extends Error {
  public constructor() {
    super('The public streamer page was not found.');
    this.name = 'PublicStreamerNotFoundError';
  }
}

export class ActiveBattleNotFoundError extends Error {
  public constructor() {
    super('The streamer has no active battle.');
    this.name = 'ActiveBattleNotFoundError';
  }
}

export class DonationDamageBandNotFoundError extends Error {
  public constructor() {
    super('The donation amount does not match an active damage band.');
    this.name = 'DonationDamageBandNotFoundError';
  }
}

export class PaymentAccountNotAvailableError extends Error {
  public constructor() {
    super('No payment account can accept this currency with platform fees.');
    this.name = 'PaymentAccountNotAvailableError';
  }
}

export class DonationQuoteIdempotencyConflictError extends Error {
  public constructor() {
    super('The idempotency key was already used with another donation amount.');
    this.name = 'DonationQuoteIdempotencyConflictError';
  }
}

export class DonationQuoteStore {
  public constructor(private readonly db: Database) {}

  public async preview(input: {
    streamerId: string;
    amountMinor: bigint;
    currency: string;
    coverCommission: boolean;
  }) {
    // One read captures the active battle and current policy without allocating
    // quotes, selecting a payment account or creating financial records.
    const [row] = await this.db
      .select({
        battleId: battles.id,
        damageRules: battles.damageRulesSnapshot,
        commissionBasisPoints: streamers.platformCommissionBasisPoints,
        commissionRevision: streamers.commissionRevision,
      })
      .from(streamers)
      .innerJoin(battles, eq(battles.streamerId, streamers.id))
      .where(
        and(
          eq(streamers.id, input.streamerId),
          eq(streamers.accountStatus, 'active'),
          eq(battles.status, 'active'),
        ),
      );
    if (row === undefined) throw new ActiveBattleNotFoundError();
    const calculation = calculateDonationPreview(
      restoreBattleDamageRules(row.damageRules),
      { ...input, commissionBasisPoints: row.commissionBasisPoints },
    );
    if (!calculation.damage.matched)
      throw new DonationDamageBandNotFoundError();
    return {
      ...calculation,
      battleId: row.battleId,
      commissionRevision: row.commissionRevision,
    };
  }

  public async create(input: {
    publicSlug: string;
    amountMinor: bigint;
    currency: string;
    now: string;
    lifetimeSeconds?: number;
    idempotencyKey?: string;
  }): Promise<DonationQuote> {
    const publicSlug = input.publicSlug.trim().toLowerCase();
    const currency = input.currency.trim().toUpperCase();
    const lifetimeSeconds = input.lifetimeSeconds ?? 300;
    const expiresAt = new Date(
      Date.parse(input.now) + lifetimeSeconds * 1_000,
    ).toISOString();

    return this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select({
          id: streamers.id,
          commissionBasisPoints: streamers.platformCommissionBasisPoints,
          commissionRevision: streamers.commissionRevision,
        })
        .from(streamers)
        .where(
          and(
            sql`lower(${streamers.publicSlug}) = ${publicSlug}`,
            eq(streamers.accountStatus, 'active'),
          ),
        );
      if (streamer === undefined) throw new PublicStreamerNotFoundError();

      if (input.idempotencyKey !== undefined) {
        const existing = await findByIdempotencyKey(
          transaction,
          streamer.id,
          input.idempotencyKey,
        );
        if (existing !== undefined) {
          assertSameRequest(existing, input.amountMinor, currency);
          return mapDonationQuote(existing);
        }
      }

      const [battle] = await transaction
        .select({
          id: battles.id,
          damageRulesSnapshot: battles.damageRulesSnapshot,
        })
        .from(battles)
        .where(
          and(
            eq(battles.streamerId, streamer.id),
            eq(battles.status, 'active'),
          ),
        );
      if (battle === undefined) throw new ActiveBattleNotFoundError();

      const eligibleAccounts = await transaction
        .select()
        .from(paymentAccounts)
        .where(
          and(
            eq(paymentAccounts.streamerId, streamer.id),
            eq(paymentAccounts.chargesEnabled, true),
            eq(paymentAccounts.payoutsEnabled, true),
            eq(paymentAccounts.platformFeesEnabled, true),
          ),
        )
        .orderBy(asc(paymentAccounts.createdAt), asc(paymentAccounts.id));
      const paymentAccount = eligibleAccounts.find(
        (candidate) =>
          candidate.status !== 'restricted' &&
          candidate.status !== 'disabled' &&
          candidate.supportedCurrencies.some(
            (supported) => supported.trim().toUpperCase() === currency,
          ),
      );
      if (paymentAccount === undefined) {
        throw new PaymentAccountNotAvailableError();
      }

      const calculation = calculateDonationQuote(
        restoreBattleDamageRules(battle.damageRulesSnapshot),
        {
          amountMinor: input.amountMinor,
          currency,
          commissionBasisPoints: streamer.commissionBasisPoints,
        },
      );
      if (!calculation.damage.matched) {
        throw new DonationDamageBandNotFoundError();
      }

      const values = {
        id: randomUUID(),
        streamerId: streamer.id,
        battleId: battle.id,
        paymentAccountId: paymentAccount.id,
        paymentProvider: paymentAccount.provider,
        idempotencyKey: input.idempotencyKey,
        amountMinor: calculation.amountMinor,
        currency: calculation.currency,
        expectedDamage: calculation.damage.attemptedDamage,
        damageRulesSnapshot: battle.damageRulesSnapshot,
        commissionBasisPoints: calculation.commissionBasisPoints,
        commissionRevision: streamer.commissionRevision,
        platformFeeMinor: calculation.platformFeeMinor,
        streamerAmountMinor: calculation.streamerAmountMinor,
        status: 'active',
        expiresAt,
        createdAt: input.now,
      } as const;

      if (input.idempotencyKey === undefined) {
        const [created] = await transaction
          .insert(donationQuotes)
          .values(values)
          .returning();
        if (created === undefined)
          throw new Error('Donation quote was not created.');
        return mapDonationQuote(created);
      }

      const [created] = await transaction
        .insert(donationQuotes)
        .values(values)
        .onConflictDoNothing()
        .returning();
      if (created !== undefined) return mapDonationQuote(created);

      const existing = await findByIdempotencyKey(
        transaction,
        streamer.id,
        input.idempotencyKey,
      );
      if (existing === undefined)
        throw new Error('Donation quote was not created.');
      assertSameRequest(existing, input.amountMinor, currency);
      return mapDonationQuote(existing);
    });
  }
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type DonationQuoteRow = typeof donationQuotes.$inferSelect;

async function findByIdempotencyKey(
  transaction: Transaction,
  streamerId: string,
  idempotencyKey: string,
): Promise<DonationQuoteRow | undefined> {
  const [row] = await transaction
    .select()
    .from(donationQuotes)
    .where(
      and(
        eq(donationQuotes.streamerId, streamerId),
        eq(donationQuotes.idempotencyKey, idempotencyKey),
      ),
    );
  return row;
}

function assertSameRequest(
  quote: DonationQuoteRow,
  amountMinor: bigint,
  currency: string,
): void {
  if (quote.amountMinor !== amountMinor || quote.currency !== currency) {
    throw new DonationQuoteIdempotencyConflictError();
  }
}

function mapDonationQuote(row: DonationQuoteRow): DonationQuote {
  return {
    id: row.id,
    streamerId: row.streamerId,
    battleId: row.battleId,
    paymentAccountId: row.paymentAccountId,
    paymentProvider: row.paymentProvider,
    amountMinor: row.amountMinor,
    currency: row.currency,
    expectedDamage: row.expectedDamage,
    commissionBasisPoints: row.commissionBasisPoints,
    commissionRevision: row.commissionRevision,
    platformFeeMinor: row.platformFeeMinor,
    streamerAmountMinor: row.streamerAmountMinor,
    status: row.status,
    expiresAt: new Date(row.expiresAt).toISOString(),
    createdAt: new Date(row.createdAt).toISOString(),
  };
}
