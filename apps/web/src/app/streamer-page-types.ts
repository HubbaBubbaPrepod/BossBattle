export type StreamerPageTheme = 'inferno' | 'void' | 'toxic';

export const PLATFORM_PAYMENT_DISCLOSURE =
  'Донат поддерживает стримера и наносит урон виртуальному боссу. Twitch Channel Points не продаются за деньги.';

export const PLATFORM_PAYMENT_CONSENT_LABEL =
  'Я принимаю условия оплаты и обработки сообщения.';

export type StreamerPageDocument = Readonly<{
  schemaVersion: 1;
  branding: Readonly<{
    title: string;
    description: string;
    theme: StreamerPageTheme;
    pageName?: string;
    showAvatar?: boolean;
    avatarUrl?: string;
    backgroundImageUrl?: string;
    backgroundMode?: 'cover' | 'tile';
    formImageUrl?: string;
    backgroundColor?: string;
    buttonBackgroundColor?: string;
    buttonTextColor?: string;
    buttonLabel?: string;
    formText?: string;
  }>;
  donations: Readonly<{
    headline: string;
    description: string;
    enabledCurrencies: readonly string[];
    minimumAmountMinorByCurrency: Readonly<Record<string, string>>;
    presetAmountsMinorByCurrency: Readonly<Record<string, readonly string[]>>;
    allowCustomAmount: boolean;
  }>;
  socialLinks: Readonly<{
    twitch?: string;
    telegram?: string;
    youtube?: string;
    vk?: string;
    vkVideo?: string;
    discord?: string;
  }>;
  visibility: Readonly<{
    public: boolean;
    showLeaderboard: boolean;
    showRecentHits: boolean;
  }>;
  legal: Readonly<{
    disclosure: string;
    consentLabel: string;
  }>;
}>;

export type StreamerPageRevision = Readonly<{
  streamerId: string;
  revision: number;
  state: string;
  document: StreamerPageDocument;
  sourceRevision: number | null;
  publishedAt: string | null;
  createdAt: string;
}>;

export type StreamerPageSettings = Readonly<{
  streamerId: string;
  publicSlug: string;
  draftRevision: number;
  publishedRevision: number | null;
  version: string;
  draft: StreamerPageRevision;
  published?: StreamerPageRevision;
}>;

export type PublicStreamerPage = Readonly<{
  publicSlug: string;
  displayName: string;
  twitchLogin: string | null;
  twitchDisplayName: string | null;
  twitchAvatarUrl: string | null;
  revision: number;
  document: StreamerPageDocument;
  publishedAt: string;
}>;

export type PublicBattleSnapshot = Readonly<{
  battle: null | Readonly<{
    id: string;
    status: string;
    level: number;
    maximumHp: string;
    currentHp: string;
    sequence: string;
    startedAt: string;
    boss: Readonly<{
      name: string;
      description: string | null;
      level: number;
      maximumHp: string;
      imageUrl?: string;
      spriteLayers?: readonly BossSpriteLayer[];
      hpBar?: BossBarDocument;
      bossBar?: Readonly<{
        templateId: string;
        revision: number;
        document: BossBarDocument;
      }>;
    }>;
    damageRules: Readonly<{
      donationBands: readonly Readonly<{
        currency: string;
        minimumAmountMinor: string;
        maximumAmountMinor?: string;
        damage: string;
      }>[];
      channelPointRewards: readonly Readonly<{
        title?: string;
        cost: string;
        damage: string;
      }>[];
      followDamage: string;
      subscriptionDamageByTier: TierDamage;
      resubscriptionDamageByTier: TierDamage;
      giftSubscriptionDamageByTier: TierDamage;
    }>;
  }>;
  leaderboard: readonly Readonly<{
    rank: number;
    displayName: string;
    avatarUrl?: string;
    effectiveDamage: string;
    hitCount: number;
    isKillingBlow: boolean;
  }>[];
  recentHits: readonly Readonly<{
    displayName: string;
    source: string;
    effectiveDamage: string;
    occurredAt: string;
  }>[];
  generatedAt: string;
}>;

type TierDamage = Readonly<{
  tier1: string;
  tier2: string;
  tier3: string;
}>;
import type { BossBarDocument } from './boss-bar-renderer';
import type { BossSpriteLayer } from './boss-sprite-layers';

