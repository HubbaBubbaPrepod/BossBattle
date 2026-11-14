import 'reflect-metadata';
import { GUARDS_METADATA, MODULE_METADATA } from '@nestjs/common/constants';
import {
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthService } from './auth.service.js';
import { AppModule } from './app.module.js';
import { PaymentIntegrationsController } from './payment-accounts.controller.js';
import { DashboardSessionGuard, StreamerAccessGuard } from './session-auth.js';

describe('disabled payment integration boundaries', () => {
  const controller = new PaymentIntegrationsController();

  it('lists plans separately from connected accounts with every capability disabled', () => {
    const result = controller.list();
    expect(result.mode).toBe('disabled');
    expect(result.moneyMovementEnabled).toBe(false);
    expect(result.items.map((item) => item.provider)).toEqual([
      'yookassa',
      'yuno',
      'donation_alerts',
    ]);
    for (const item of result.items) {
      expect(item.status).toBe('planned');
      expect(item.capabilities).toEqual({
        charges: false,
        payouts: false,
        refunds: false,
      });
    }
    expect(result.items[2]?.plannedOperations).toEqual(['payout']);
  });

  it.each([
    ['yookassa', 'checkout'],
    ['yookassa', 'payout'],
    ['yookassa', 'refund'],
    ['yuno', 'checkout'],
    ['yuno', 'refund'],
    ['donation_alerts', 'payout'],
  ])(
    'fails closed for %s/%s without requiring credentials or a ledger',
    (provider, operation) => {
      try {
        controller.execute(provider, operation);
        expect.fail('An operation must never succeed.');
      } catch (error) {
        expect(error).toBeInstanceOf(ServiceUnavailableException);
        expect(
          (error as ServiceUnavailableException).getResponse(),
        ).toMatchObject({
          statusCode: 503,
          code: 'payment_integration_disabled',
          provider,
          operation,
        });
      }
    },
  );

  it.each([
    ['donation_alerts', 'checkout'],
    ['donation_alerts', 'refund'],
    ['yuno', 'payout'],
    ['unknown', 'checkout'],
    ['yookassa', 'connect'],
  ])(
    'rejects unplanned %s/%s rather than inventing a provider API',
    (provider, operation) => {
      expect(() => controller.execute(provider, operation)).toThrow(
        NotFoundException,
      );
    },
  );

  it('requires both session and streamer access', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, PaymentIntegrationsController),
    ).toEqual([DashboardSessionGuard, StreamerAccessGuard]);
  });

  it('does not register legacy DonationAlerts intake or its runtime services', () => {
    const controllers = Reflect.getMetadata(
      MODULE_METADATA.CONTROLLERS,
      AppModule,
    ) as { name: string }[];
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      AppModule,
    ) as { name: string }[];
    expect(controllers).toContain(PaymentIntegrationsController);
    expect(
      [...controllers, ...providers]
        .map((item) => item.name)
        .filter((name) => name.startsWith('DonationAlerts')),
    ).toEqual([]);
  });
});

describe('disabled payment boundary HTTP routes with real access guards', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PaymentIntegrationsController],
      providers: [
        DashboardSessionGuard,
        StreamerAccessGuard,
        {
          provide: AuthService,
          useValue: {
            getSession: (token: string | undefined) => {
              if (token !== 'streamer' && token !== 'member')
                throw new UnauthorizedException();
              return { streamerId: 'test-owner', accessRole: token };
            },
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('denies anonymous reads and writes', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/payment-integrations')
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/payment-integrations/yookassa/checkout')
      .expect(401);
  });

  it('denies ordinary members reads and writes', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/payment-integrations')
      .set('Cookie', 'bb_session=member')
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/payment-integrations/yookassa/payout')
      .set('Cookie', 'bb_session=member')
      .expect(403);
  });

  it('shows a disabled plan to streamers and rejects money operations even with submitted data', async () => {
    const status = await request(app.getHttpServer())
      .get('/api/v1/payment-integrations')
      .set('Cookie', 'bb_session=streamer')
      .expect(200);
    expect(status.body.moneyMovementEnabled).toBe(false);
    expect(status.headers['cache-control']).toBe('no-store');
    for (const item of status.body.items as {
      provider: string;
      plannedOperations: string[];
    }[]) {
      for (const operation of item.plannedOperations) {
        const result = await request(app.getHttpServer())
          .post(`/api/v1/payment-integrations/${item.provider}/${operation}`)
          .set('Cookie', 'bb_session=streamer')
          .send({
            amountMinor: '50000',
            currency: 'RUB',
            enabled: true,
            status: 'succeeded',
          })
          .expect(503);
        expect(result.body.code).toBe('payment_integration_disabled');
        expect(result.body).not.toHaveProperty('transactionId');
      }
    }
  });

  it('does not expose DA donation checkout', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/payment-integrations/donation_alerts/checkout')
      .set('Cookie', 'bb_session=streamer')
      .expect(404);
  });
});
