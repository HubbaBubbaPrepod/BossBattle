import { notFound } from 'next/navigation';
import { DonationDamageEditor } from '../../dashboard/donations/donation-damage-editor';

export default function DonationSettingsFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();

  return (
    <DonationDamageEditor
      apiOrigin="http://localhost:3001"
      initialProfile={{
        id: '10000000-0000-4000-8000-000000000002',
        name: 'Основной профиль урона',
        defaultCurrency: 'RUB',
        followDamage: '100',
        donationBands: [
          {
            currency: 'RUB',
            minimumAmountMinor: '10000',
            maximumAmountMinor: '50000',
            damage: '500',
          },
          {
            currency: 'RUB',
            minimumAmountMinor: '50000',
            damage: '3000',
          },
        ],
        channelPointTiers: [
          { managedTitle: 'Ударить босса', cost: '500', damage: '100' },
        ],
        subscriptionDamageByTier: {
          tier1: '500',
          tier2: '1000',
          tier3: '2500',
        },
        resubscriptionDamageByTier: {
          tier1: '500',
          tier2: '1000',
          tier3: '2500',
        },
        giftSubscriptionDamageByTier: {
          tier1: '500',
          tier2: '1000',
          tier3: '2500',
        },
        version: '1',
      }}
      session={{
        streamerId: '10000000-0000-4000-8000-000000000099',
        displayName: 'ZXCHUBBABUBBA',
        twitchBroadcasterId: '123456789',
        twitchLogin: 'zxchubbabubba',
        twitchDisplayName: 'ZXCHUBBABUBBA',
        publicSlug: 'zxchubbabubba',
        accessRole: 'streamer',
        expiresAt: '2099-12-31T23:59:59.000Z',
      }}
    />
  );
}
