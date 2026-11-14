import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type { DashboardSession, PaymentAccount } from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/payment-accounts')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class PaymentAccountsController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async list(@CurrentSession() session: DashboardSession) {
    const accounts = await this.database.paymentAccountStore.listForStreamer(
      session.streamerId,
    );
    return { items: accounts.map(serializePaymentAccount) };
  }
}

function serializePaymentAccount(account: PaymentAccount) {
  return {
    id: account.id,
    provider: account.provider,
    country: account.country,
    settlementCurrency: account.settlementCurrency,
    supportedCurrencies: account.supportedCurrencies,
    status: account.status,
    capabilities: {
      charges: account.chargesEnabled,
      payouts: account.payoutsEnabled,
      platformFees: account.platformFeesEnabled,
    },
    version: account.version.toString(),
    updatedAt: account.updatedAt,
  };
}

// Planning metadata is deliberately separate from connected payment accounts.
// No credentials, network clients or ledger stores are wired to these boundaries.
const plannedIntegrations = [
  {
    provider: 'yookassa',
    name: 'ЮKassa',
    plannedOperations: ['checkout', 'payout', 'refund'],
  },
  { provider: 'yuno', name: 'Yuno', plannedOperations: ['checkout', 'refund'] },
  {
    provider: 'donation_alerts',
    name: 'DonationAlerts',
    plannedOperations: ['payout'],
  },
] as const;

@Controller('api/v1/payment-integrations')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class PaymentIntegrationsController {
  @Get()
  @Header('Cache-Control', 'no-store')
  public list() {
    return {
      mode: 'disabled',
      moneyMovementEnabled: false,
      items: plannedIntegrations.map((item) => ({
        ...item,
        plannedOperations: [...item.plannedOperations],
        status: 'planned',
        capabilities: { charges: false, payouts: false, refunds: false },
      })),
    };
  }

  @Post(':provider/:operation')
  public execute(
    @Param('provider') provider: string,
    @Param('operation') operation: string,
  ): never {
    const integration = plannedIntegrations.find(
      (item) => item.provider === provider,
    );
    if (
      !integration ||
      !(integration.plannedOperations as readonly string[]).includes(operation)
    ) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'payment_operation_not_supported',
        message: 'This provider operation is not part of the integration plan.',
      });
    }
    throw new ServiceUnavailableException({
      statusCode: 503,
      code: 'payment_integration_disabled',
      message:
        'Real payments and payouts are disabled. No operation was created.',
      provider,
      operation,
    });
  }
}
