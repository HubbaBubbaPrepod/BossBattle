export type CommunityBossView = Readonly<{
  id: string;
  authorStreamerId: string;
  authorDisplayName: string;
  name: string;
  description: string;
  baseMaximumHp: string;
  progressionPolicy:
    | {
        kind: 'linear' | 'exponential';
        growthBasisPoints: number;
        roundingStep?: string;
        maximumHp?: string;
      }
    | {
        kind: 'manual_table';
        maximumHpByLevel: string[];
        roundingStep?: string;
        maximumHp?: string;
      };
  appearance: Readonly<{
    spriteLayers?: readonly import('../boss-sprite-layers').BossSpriteLayer[];
    hpBar?: import('../boss-bar-renderer').BossBarDocument;
    presentation?: import('../boss-presentation').BossPresentation;
    content?: Readonly<{
      rating: 'E' | 'T' | 'M' | 'A';
      topics: readonly string[];
      twitchSafe: boolean;
      copyrightSafe: boolean;
    }>;
    accentColor: string;
    images: Readonly<{ idle?: string; hit?: string; death?: string }>;
    sounds: Readonly<{ spawn?: string; hit?: string; death?: string }>;
    soundVolumes?: Readonly<{ spawn?: number; hit?: number; death?: number }>;
  }>;
  status: 'draft' | 'pending' | 'approved' | 'rejected';
  moderationNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  version: string;
  createdAt: string;
  updatedAt: string;
}>;

export type CommunityBossDetailView = CommunityBossView &
  Readonly<{
    permissions: Readonly<{
      canEdit: boolean;
      canModerate: boolean;
      canImport: boolean;
    }>;
  }>;

export type CommunityBossPage = Readonly<{
  items: CommunityBossView[];
  page: Readonly<{ nextCursor: string | null; hasMore: boolean }>;
}>;
