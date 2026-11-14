import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DonationAlertsCard } from './donation-alerts-card';
import {
  readDonationAlertsStatus,
  readDonationAlertsAuthorization,
  type DonationAlertsStatus,
} from './donation-alerts-status';
const disconnected: DonationAlertsStatus = {
  configured: true,
  connected: false,
  accountId: null,
  displayName: null,
  accessTokenExpiresAt: null,
  receivingDonations: false,
};
const render = (initialStatus: DonationAlertsStatus | null) =>
  renderToStaticMarkup(
    createElement(DonationAlertsCard, {
      apiOrigin: 'http://localhost:3001',
      initialStatus,
    }),
  );
describe('DonationAlerts account UI', () => {
  it('shows unavailable status without pretending the account is disconnected', () => {
    expect(render(null)).toContain('СТАТУС НЕДОСТУПЕН');
    expect(render(null)).not.toContain('ПОДКЛЮЧИТЬ DONATIONALERTS');
  });
  it('disables connection when the application is not configured', () => {
    const html = render({ ...disconnected, configured: false });
    expect(html).toContain('disabled=""');
    expect(html).toContain('не настроил OAuth');
  });
  it('keeps authenticated and actually receiving states distinct', () => {
    const html = render({
      ...disconnected,
      connected: true,
      accountId: '3',
      displayName: 'DA User',
    });
    expect(html).toContain('DA User');
    expect(html).toContain('приём донатов ещё не запущен');
    expect(html).toContain('ОТКЛЮЧИТЬ');
    expect(html).not.toContain('ПОДКЛЮЧИТЬ DONATIONALERTS');
    expect(html).toContain('href="/dashboard/donations"');
  });
  it('reads only public fields and rejects malformed responses', () => {
    expect(
      readDonationAlertsStatus({
        ...disconnected,
        privateToken: 'must-not-retain',
      }),
    ).toEqual(disconnected);
    expect(
      readDonationAlertsStatus({ ...disconnected, connected: 'true' }),
    ).toBeNull();
    expect(
      readDonationAlertsStatus({
        ...disconnected,
        connected: true,
        accountId: 'unsafe',
      }),
    ).toBeNull();
  });
  it('only accepts the expected HTTPS DA authorization endpoint', () => {
    expect(
      readDonationAlertsAuthorization({
        authorizationUrl:
          'https://www.donationalerts.com/oauth/authorize?response_type=code',
      }),
    ).toContain('https://www.donationalerts.com/oauth/authorize');
    for (const url of [
      'javascript:alert(1)',
      'https://example.com/oauth/authorize?response_type=code',
      'https://www.donationalerts.com/oauth/authorize?response_type=token',
      'https://www.donationalerts.com/oauth/authorize?response_type=code#secret',
      'https://user:password@www.donationalerts.com/oauth/authorize?response_type=code',
    ])
      expect(
        readDonationAlertsAuthorization({ authorizationUrl: url }),
      ).toBeNull();
  });
});
