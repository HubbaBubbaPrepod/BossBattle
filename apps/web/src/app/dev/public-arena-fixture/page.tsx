import { notFound } from 'next/navigation';
import { PublicStreamerArena } from '../../[slug]/public-streamer-arena';
import type { StreamerPageDocument } from '../../streamer-page-types';
import { createBossBarPreset } from '../../default-boss-bar';

const document: StreamerPageDocument = {
  schemaVersion: 1,
  branding: {
    title: 'Путь чата лежит через босса',
    description: 'Каждый удар двигает рейд. Добейте Пепельного Тирана вместе.',
    theme: 'inferno',
  },
  donations: {
    headline: 'Заряди критический удар',
    description: 'Выбери сумму — Boss Battle покажет точный урон до оплаты.',
    enabledCurrencies: ['RUB', 'USD', 'EUR'],
    minimumAmountMinorByCurrency: { RUB: '10000', USD: '100', EUR: '200' },
    presetAmountsMinorByCurrency: {
      RUB: ['10000', '30000', '50000', '100000'],
      USD: ['100', '500'],
      EUR: ['200', '1000'],
    },
    allowCustomAmount: true,
  },
  socialLinks: {},
  visibility: { public: true, showLeaderboard: true, showRecentHits: true },
  legal: {
    disclosure:
      'Донат поддерживает стримера и наносит урон виртуальному боссу. Twitch Channel Points не продаются за деньги.',
    consentLabel: 'Я принимаю условия оплаты и обработки сообщения.',
  },
};

export default function PublicArenaFixture() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <PublicStreamerArena
      liveUpdates={false}
      apiOrigin="http://localhost:3001"
      initialBattle={{
        battle: {
          id: 'battle-1',
          status: 'active',
          level: 4,
          maximumHp: '25000',
          currentHp: '18420',
          sequence: '37',
          startedAt: '2026-09-25T00:00:00.000Z',
          boss: {
            name: 'ПЕПЕЛЬНЫЙ ТИРАН',
            description: 'Владыка выжженной арены',
            level: 4,
            maximumHp: '25000',
            spriteLayers: [{ id: 'public-main', kind: 'boss', x: 15, y: 0, width: 70, height: 100 }],
            hpBar: createBossBarPreset('mint'),
          },
          damageRules: {
            donationBands: [
              {
                currency: 'RUB',
                minimumAmountMinor: '10000',
                maximumAmountMinor: '49999',
                damage: '120',
              },
              {
                currency: 'RUB',
                minimumAmountMinor: '50000',
                damage: '800',
              },
              { currency: 'USD', minimumAmountMinor: '100', damage: '200' },
              { currency: 'EUR', minimumAmountMinor: '200', damage: '300' },
            ],
            channelPointRewards: [
              { title: 'Удар по боссу', cost: '500', damage: '100' },
              { title: 'Критический удар', cost: '2500', damage: '650' },
            ],
            followDamage: '100',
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
          },
        },
        leaderboard: [
          {
            rank: 1,
            displayName: 'DemonSlayer',
            effectiveDamage: '4820',
            hitCount: 12,
            isKillingBlow: false,
          },
          {
            rank: 2,
            displayName: 'ChatWarrior',
            effectiveDamage: '3650',
            hitCount: 8,
            isKillingBlow: false,
          },
        ],
        recentHits: [
          {
            displayName: 'DemonSlayer',
            source: 'donation',
            effectiveDamage: '800',
            occurredAt: '2026-09-25T00:00:00.000Z',
          },
          {
            displayName: 'ChatWarrior',
            source: 'channel_points',
            effectiveDamage: '100',
            occurredAt: '2026-09-25T00:00:00.000Z',
          },
        ],
        generatedAt: '2026-09-25T00:00:00.000Z',
      }}
      page={{
        publicSlug: 'zxchubbabubba',
        displayName: 'ZXCHUBBABUBBA',
        twitchLogin: 'zxchubbabubba',
        twitchDisplayName: 'ZXCHUBBABUBBA',
        twitchAvatarUrl: null,
        revision: 2,
        document,
        publishedAt: '2026-09-25T00:00:00.000Z',
      }}
    />
  );
}
