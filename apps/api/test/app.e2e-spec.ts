import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';

describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('keeps dashboard boss data behind a shared session', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/bosses');
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({
      code: 'not_authenticated',
    });
  });

  it('does not silently start OAuth when Twitch is unconfigured', async () => {
    const response = await request(app.getHttpServer()).get(
      '/auth/twitch/start',
    );
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      code: 'integration_not_configured',
    });
  });

  it('keeps overlay key rotation behind the dashboard session', async () => {
    const response = await request(app.getHttpServer()).post(
      '/api/v1/overlay-keys/boss-bar/rotate',
    );
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'not_authenticated' });
  });

  it('keeps payment account capabilities behind the dashboard session', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/payment-accounts',
    );
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'not_authenticated' });
  });

  it('keeps transaction history behind the dashboard session', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/transactions',
    );
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'not_authenticated' });
  });

  it('does not disclose unknown public checkout ids', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/public/donation-checkouts/00000000-0000-0000-0000-000000000000',
    );
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'transaction_not_found' });
  });

  it('does not disclose invalid overlay keys', async () => {
    const response = await request(app.getHttpServer()).get(
      '/api/v1/overlay/not-a-real-key/boss-bar',
    );
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'overlay_not_found' });
  });

  afterEach(async () => {
    await app.close();
  });
});
