import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Headers,
  Header,
  NotFoundException,
  Param,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ActiveBattleNotFoundError,
  DonationDamageBandNotFoundError,
  DonationQuoteIdempotencyConflictError,
  PaymentAccountNotAvailableError,
  PublicStreamerNotFoundError,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';

@Controller('api/v1/public/streamers/:slug/donation-quotes')
export class DonationQuotesController {
  public constructor(private readonly database: DatabaseService) {}

  @Post('preview')
  @Header('Cache-Control', 'no-store')
  public async preview(@Param('slug') slug: string, @Body() body: unknown) {
    const input = requireObject(body);
    const amount = requireObject(input.amount);
    const rawAmount = amount.amountMinor;
    if (typeof rawAmount !== 'string' || rawAmount.length > 18) {
      throw invalid('amountMinor must contain at most 18 decimal digits.');
    }
    const amountMinor = requirePositiveDecimal(amount, 'amountMinor');
    const currency = requireCurrency(amount, 'currency');
    if (typeof input.coverCommission !== 'boolean') {
      throw invalid('coverCommission must be a boolean.');
    }
    const page = await this.database.streamerPageStore.getPublishedBySlug(slug);
    if (page === undefined) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'streamer_page_not_found',
        message: 'Published streamer page was not found.',
      });
    }
    const donations = page.document.donations;
    if (!donations.enabledCurrencies.includes(currency)) {
      throw invalid('This currency is not enabled on the streamer page.');
    }
    const minimum = donations.minimumAmountMinorByCurrency[currency];
    if (minimum === undefined || amountMinor < BigInt(minimum)) {
      throw invalid('Donation amount is below the configured minimum.');
    }
    try {
      const result = await this.database.donationQuoteStore.preview({
        streamerId: page.streamerId,
        amountMinor,
        currency,
        coverCommission: input.coverCommission,
      });
      return {
        mode: 'preview',
        moneyMovementEnabled: false,
        battleId: result.battleId,
        currency: result.currency,
        donationAmountMinor: result.donationAmountMinor.toString(),
        payerAmountMinor: result.payerAmountMinor.toString(),
        platformFeeMinor: result.platformFeeMinor.toString(),
        streamerAmountMinor: result.streamerAmountMinor.toString(),
        expectedDamage: result.damage.attemptedDamage.toString(),
        coverCommission: result.coverCommission,
        commissionBasisPoints: result.commissionBasisPoints,
        commissionRevision: result.commissionRevision,
      };
    } catch (error) {
      if (error instanceof ActiveBattleNotFoundError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'no_active_battle',
          message: error.message,
        });
      }
      if (error instanceof DonationDamageBandNotFoundError) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: 'donation_damage_band_not_found',
          message: error.message,
        });
      }
      if (error instanceof RangeError) throw invalid(error.message);
      throw error;
    }
  }

  @Post()
  public async create(
    @Param('slug') slug: string,
    @Headers('idempotency-key') rawIdempotencyKey: string | undefined,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    const amount = requireObject(input.amount);
    const amountMinor = requirePositiveDecimal(amount, 'amountMinor');
    const currency = requireCurrency(amount, 'currency');
    const idempotencyKey = optionalIdempotencyKey(rawIdempotencyKey);

    try {
      const quote = await this.database.donationQuoteStore.create({
        publicSlug: slug,
        amountMinor,
        currency,
        now: new Date().toISOString(),
        ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
      });
      return {
        id: quote.id,
        battleId: quote.battleId,
        amount: {
          amountMinor: quote.amountMinor.toString(),
          currency: quote.currency,
        },
        expectedDamage: quote.expectedDamage.toString(),
        expiresAt: quote.expiresAt,
      };
    } catch (error) {
      if (error instanceof PublicStreamerNotFoundError) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'streamer_not_found',
          message: error.message,
        });
      }
      if (error instanceof ActiveBattleNotFoundError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'no_active_battle',
          message: error.message,
        });
      }
      if (error instanceof DonationDamageBandNotFoundError) {
        throw new UnprocessableEntityException({
          statusCode: 422,
          code: 'donation_damage_band_not_found',
          message: error.message,
        });
      }
      if (error instanceof DonationQuoteIdempotencyConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'idempotency_conflict',
          message: error.message,
        });
      }
      if (error instanceof PaymentAccountNotAvailableError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'payments_unavailable',
          message: error.message,
        });
      }
      throw error;
    }
  }
}

function requireObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid('Request body and amount must be JSON objects.');
  }
  return value as Record<string, unknown>;
}

function requirePositiveDecimal(
  input: Record<string, unknown>,
  key: string,
): bigint {
  const value = input[key];
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw invalid(`${key} must be a positive decimal string.`);
  }
  return BigInt(value);
}

function requireCurrency(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || !/^[a-zA-Z]{3}$/.test(value.trim())) {
    throw invalid(`${key} must be a three-letter ISO currency code.`);
  }
  return value.trim().toUpperCase();
}

function optionalIdempotencyKey(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > 200) {
    throw invalid('Idempotency-Key must contain from 1 to 200 characters.');
  }
  return normalized;
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message,
  });
}
