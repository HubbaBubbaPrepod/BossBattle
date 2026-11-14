import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Get,
  GoneException,
  Headers,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  DashboardSession,
  PaymentOperation,
  PaymentTransaction,
} from '@boss-battle/database';
import {
  CheckoutIdempotencyConflictError,
  DonationQuoteConsumedError,
  DonationQuoteExpiredError,
  DonationQuoteNotFoundError,
  PaymentAccountCapabilityError,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/transactions')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class TransactionsController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async list(
    @CurrentSession() session: DashboardSession,
    @Query('limit') rawLimit?: string,
    @Query('before') beforeId?: string,
    @Query('messageOnly') rawMessageOnly?: string,
  ) {
    const limit = parseLimit(rawLimit);
    if (beforeId !== undefined) requireUuid(beforeId, 'before');
    if (rawMessageOnly !== undefined && rawMessageOnly !== 'true') {
      throw invalidRequest('messageOnly must be true when provided.');
    }
    const transactions =
      await this.database.paymentTransactionStore.listForStreamer(
        session.streamerId,
        limit + 1,
        beforeId === undefined && rawMessageOnly === undefined
          ? undefined
          : { beforeId, messageOnly: rawMessageOnly === 'true' },
      );
    const page = transactions.slice(0, limit);
    return {
      items: page.map(serializeTransaction),
      nextCursor: transactions.length > limit ? page.at(-1)!.id : null,
    };
  }

  @Get('daily')
  public async daily(
    @CurrentSession() session: DashboardSession,
    @Query('timeZone') rawTimeZone?: string,
  ) {
    const timeZone = parseTimeZone(rawTimeZone);
    const items =
      await this.database.paymentTransactionStore.dailyTotalsForStreamer(
        session.streamerId,
        30,
        timeZone,
      );
    return { days: 30, timeZone, items };
  }

  @Get(':transactionId')
  public async get(
    @CurrentSession() session: DashboardSession,
    @Param('transactionId') transactionId: string,
  ) {
    requireTransactionId(transactionId);
    const transaction =
      await this.database.paymentTransactionStore.getForStreamer(
        session.streamerId,
        transactionId,
      );
    if (transaction === undefined) throw transactionNotFound();
    return serializeTransaction(transaction);
  }

  @Get(':transactionId/operations')
  public async operations(
    @CurrentSession() session: DashboardSession,
    @Param('transactionId') transactionId: string,
  ) {
    requireTransactionId(transactionId);
    const operations =
      await this.database.paymentTransactionStore.listOperations(
        session.streamerId,
        transactionId,
      );
    if (operations === undefined) throw transactionNotFound();
    return { items: operations.map(serializeOperation) };
  }
}

@Controller('api/v1/public/donation-checkouts')
export class PublicDonationCheckoutsController {
  public constructor(private readonly database: DatabaseService) {}

  @Post()
  public async create(
    @Headers('idempotency-key') rawIdempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    const quoteId = requireUuid(input.quoteId, 'quoteId');
    const idempotencyKey = requireIdempotencyKey(rawIdempotencyKey);
    const donor = requireDonor(input.donor);

    try {
      const transaction =
        await this.database.paymentTransactionStore.reserveCheckout({
          quoteId,
          idempotencyKey,
          ...donor,
          now: new Date().toISOString(),
        });
      return serializePublicCheckout(transaction);
    } catch (error) {
      if (error instanceof DonationQuoteNotFoundError) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'donation_quote_not_found',
          message: error.message,
        });
      }
      if (error instanceof DonationQuoteExpiredError) {
        throw new GoneException({
          statusCode: 410,
          code: 'donation_quote_expired',
          message: error.message,
        });
      }
      if (error instanceof DonationQuoteConsumedError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'donation_quote_consumed',
          message: error.message,
        });
      }
      if (error instanceof CheckoutIdempotencyConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'idempotency_conflict',
          message: error.message,
        });
      }
      if (error instanceof PaymentAccountCapabilityError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'payment_account_unavailable',
          message: error.message,
        });
      }
      throw error;
    }
  }

  @Get(':checkoutId')
  public async get(@Param('checkoutId') checkoutId: string) {
    requireTransactionId(checkoutId);
    const transaction =
      await this.database.paymentTransactionStore.getPublicStatus(checkoutId);
    if (transaction === undefined) throw transactionNotFound();
    return {
      id: transaction.id,
      battleId: transaction.battleId,
      status: transaction.status,
      amount: money(transaction.amountMinor, transaction.currency),
      expectedDamage: transaction.expectedDamage.toString(),
      finalDamage: transaction.finalDamage?.toString() ?? null,
      expiresAt: transaction.expiresAt,
      updatedAt: transaction.updatedAt,
    };
  }
}

function serializePublicCheckout(transaction: PaymentTransaction) {
  return {
    id: transaction.id,
    battleId: transaction.battleId,
    provider: transaction.provider,
    status: transaction.status,
    amount: money(transaction.amountMinor, transaction.currency),
    expectedDamage: transaction.expectedDamage.toString(),
    checkoutUrl: transaction.checkoutUrl ?? null,
    expiresAt: transaction.expiresAt,
    updatedAt: transaction.updatedAt,
  };
}

function serializeTransaction(transaction: PaymentTransaction) {
  return {
    id: transaction.id,
    battleId: transaction.battleId,
    provider: transaction.provider,
    status: transaction.status,
    amount: money(transaction.amountMinor, transaction.currency),
    expectedDamage: transaction.expectedDamage.toString(),
    finalDamage: transaction.finalDamage?.toString() ?? null,
    fees: {
      provider: transaction.providerFeeMinor?.toString() ?? null,
      platform: transaction.platformFeeMinor.toString(),
      streamerGross: transaction.streamerGrossMinor.toString(),
      streamerNet: transaction.streamerNetMinor?.toString() ?? null,
    },
    donor: {
      displayName: transaction.donorDisplayName ?? null,
      message: transaction.donorMessage ?? null,
      isAnonymous: transaction.donorIsAnonymous,
      showPublicly: transaction.donorShowPublicly,
    },
    version: transaction.version.toString(),
    createdAt: transaction.createdAt,
    updatedAt: transaction.updatedAt,
    succeededAt: transaction.succeededAt ?? null,
  };
}

function serializeOperation(operation: PaymentOperation) {
  return {
    id: operation.id,
    provider: operation.provider,
    operationType: operation.operationType,
    status: operation.status,
    amount: money(operation.amountMinor, operation.currency),
    occurredAt: operation.occurredAt,
  };
}

function money(amountMinor: bigint, currency: string) {
  return { amountMinor: amountMinor.toString(), currency };
}

function parseLimit(rawLimit: string | undefined): number {
  if (rawLimit === undefined) return 50;
  const limit = Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'invalid_request',
      message: 'limit must be an integer from 1 to 100.',
    });
  }
  return limit;
}

function parseTimeZone(rawTimeZone: string | undefined): string {
  if (rawTimeZone === undefined) return 'UTC';
  const timeZone = rawTimeZone.trim();
  if (timeZone.length === 0 || timeZone.length > 100) {
    throw invalidRequest('timeZone must be a valid IANA time zone.');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
  } catch {
    throw invalidRequest('timeZone must be a valid IANA time zone.');
  }
  return timeZone;
}

function requireObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidRequest('Request body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

function requireUuid(value: unknown, name: string): string {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw invalidRequest(`${name} must be a UUID.`);
  }
  return value;
}

function requireIdempotencyKey(value: string | undefined): string {
  const normalized = value?.trim() ?? '';
  if (normalized.length === 0 || normalized.length > 200) {
    throw invalidRequest(
      'Idempotency-Key must contain from 1 to 200 characters.',
    );
  }
  return normalized;
}

function requireDonor(value: unknown) {
  const donor = requireObject(value);
  return {
    ...optionalText(donor.displayName, 'donor.displayName', 100),
    ...optionalMessage(donor.message, 'donor.message', 500),
    donorIsAnonymous: requireBoolean(donor.isAnonymous, 'donor.isAnonymous'),
    donorShowPublicly: requireBoolean(donor.showPublicly, 'donor.showPublicly'),
  };
}

function optionalText(value: unknown, name: string, maximumLength: number) {
  if (value === undefined || value === null || value === '') return {};
  if (typeof value !== 'string') {
    throw invalidRequest(`${name} must be a string.`);
  }
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximumLength) {
    throw invalidRequest(
      `${name} must contain from 1 to ${maximumLength} characters.`,
    );
  }
  return { donorDisplayName: normalized };
}

function optionalMessage(value: unknown, name: string, maximumLength: number) {
  if (value === undefined || value === null || value === '') return {};
  if (typeof value !== 'string') {
    throw invalidRequest(`${name} must be a string.`);
  }
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximumLength) {
    throw invalidRequest(
      `${name} must contain from 1 to ${maximumLength} characters.`,
    );
  }
  return { donorMessage: normalized };
}

function requireBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') {
    throw invalidRequest(`${name} must be a boolean.`);
  }
  return value;
}

function invalidRequest(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message,
  });
}

function transactionNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'transaction_not_found',
    message: 'Payment transaction was not found.',
  });
}

function requireTransactionId(value: string): void {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw transactionNotFound();
  }
}
