import { notFound } from 'next/navigation';
import { BossLibrary } from '../../dashboard/bosses/boss-library';

export default function BossLibraryFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();

  return (
    <BossLibrary
      apiOrigin="http://localhost:3001"
      initialBosses={[
        {
          id: '10000000-0000-4000-8000-000000000001',
          name: 'ПЕПЕЛЬНЫЙ ТИРАН',
          status: 'enabled',
          baseMaximumHp: '25000',
          bossBarTemplateId: null,
          currentLevel: 4,
          defeatedCount: 3,
          version: '1',
        },
        {
          id: '10000000-0000-4000-8000-000000000003',
          name: 'ТЕНЕВОЙ СТРАЖ',
          status: 'disabled',
          baseMaximumHp: '18000',
          bossBarTemplateId: null,
          currentLevel: 1,
          defeatedCount: 0,
          version: '1',
        },
        {
          id: '10000000-0000-4000-8000-000000000004',
          name: 'ОГНЕННЫЙ ДРАКОН',
          status: 'enabled',
          baseMaximumHp: '50000',
          bossBarTemplateId: null,
          currentLevel: 2,
          defeatedCount: 1,
          version: '1',
        },
      ]}
      initialDamageProfile={{
        id: '10000000-0000-4000-8000-000000000002',
        name: 'Основной профиль урона',
        defaultCurrency: 'RUB',
        followDamage: '100',
        donationBands: [],
        channelPointTiers: [
          { managedTitle: 'Слабый удар', cost: '500', damage: '100' },
          { managedTitle: 'Критический удар', cost: '2500', damage: '650' },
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
      twitchIntegration={{
        healthy: true,
        missingScopes: [],
        connection: { status: 'connected' },
        channelPoints: { healthy: true, items: [] },
      }}
    />
  );
}
