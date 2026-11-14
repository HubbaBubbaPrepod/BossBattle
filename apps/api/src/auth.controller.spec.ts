import { afterEach, describe, expect, it } from 'vitest';
import { dashboardRedirectUrl } from './auth.controller.js';

const originalWebOrigin = process.env.WEB_ORIGIN;

afterEach(() => {
  if (originalWebOrigin === undefined) delete process.env.WEB_ORIGIN;
  else process.env.WEB_ORIGIN = originalWebOrigin;
});

describe('dashboardRedirectUrl', () => {
  it.each([
    'https://external.example',
    '//external.example',
    '///external.example',
    '/\\external.example',
    '\\external.example',
    '/\t/external.example',
    '/\r/external.example',
    '/\n/external.example',
    '/\u0000/external.example',
    '/dashboard\u007f',
    '',
    'dashboard',
  ])(
    'does not leave the configured origin for unsafe returnTo %j',
    (returnTo) => {
      process.env.WEB_ORIGIN = 'https://app.boss-battle.test/';
      expect(dashboardRedirectUrl(returnTo)).toBe(
        'https://app.boss-battle.test/dashboard',
      );
    },
  );

  it.each([
    '/account',
    '/dashboard/bosses?tab=hp#preview',
    '/zxchubbabubba',
    '/dashboard?next=https%3A%2F%2Fexternal.example',
    '/faq/help',
  ])('preserves valid local returnTo %s', (returnTo) => {
    process.env.WEB_ORIGIN = 'https://app.boss-battle.test/';
    expect(dashboardRedirectUrl(returnTo)).toBe(
      `https://app.boss-battle.test${returnTo}`,
    );
  });
  it('redirects dashboard paths to the configured web application', () => {
    process.env.WEB_ORIGIN = 'https://app.boss-battle.test/';

    expect(dashboardRedirectUrl('/dashboard/bosses')).toBe(
      'https://app.boss-battle.test/dashboard/bosses',
    );
  });

  it('uses the local web application during development', () => {
    delete process.env.WEB_ORIGIN;

    expect(dashboardRedirectUrl('/dashboard')).toBe(
      'http://localhost:3000/dashboard',
    );
  });
});
