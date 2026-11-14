import { notFound } from 'next/navigation';
import { DonationAlertsCard } from '../../dashboard/account/donation-alerts-card';
import type { DonationAlertsStatus } from '../../dashboard/account/donation-alerts-status';
const base: DonationAlertsStatus = {
  configured: true,
  connected: false,
  accountId: null,
  displayName: null,
  accessTokenExpiresAt: null,
  receivingDonations: false,
};
export default function DonationAlertsFixture() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <div
      style={{ background: '#08090c', minHeight: '100vh', padding: '32px 0' }}
    >
      <main
        style={{
          width: 'min(960px, calc(100% - 32px))',
          margin: '0 auto',
          fontFamily: 'var(--font-vcr), monospace',
          color: '#eee',
        }}
      >
        <h1>DonationAlerts — состояния кабинета</h1>
        <p>
          Тестовые данные. Кнопки не подключают и не отключают настоящие
          аккаунты.
        </p>
        {[
          null,
          { ...base, configured: false },
          base,
          {
            ...base,
            connected: true,
            accountId: '3',
            displayName: 'Тестовый стример',
          },
        ].map((initialStatus, index) => (
          <DonationAlertsCard
            key={index}
            initialStatus={initialStatus}
            apiOrigin="/dev/donation-alerts-fixture/unavailable"
          />
        ))}
      </main>
    </div>
  );
}
