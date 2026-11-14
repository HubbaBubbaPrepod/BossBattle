import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type {
  StoredBattleDamageRules,
  StoredProgressionPolicy,
} from './serialization.js';

export type StoredBossSnapshot = Readonly<{
  bossTemplateId: string | null;
  viewerTwitchUserId?: string;
  viewerAvatarUrl?: string;
  queueAfterBossTemplateId?: string;
  name: string;
  description: string | null;
  level: number;
  maximumHp: string;
  appearance?: StoredBossAppearance;
  bossBar?: Readonly<{
    templateId: string;
    revision: number;
    document: StoredBossBarDocument;
  }>;
}>;

export type StoredBossAppearance = Readonly<{
  soundVolumes?: Readonly<{ spawn?: number; hit?: number; death?: number }>;
  spriteLayers?: readonly StoredBossSpriteLayer[];
  hpBar?: StoredBossBarDocument;
  presentation?: Readonly<{
    visible: boolean;
    placement: 'above' | 'below' | 'left' | 'right';
    eventOnly: boolean;
    eventDurationMs: number;
  }>;
  content?: StoredBossContent;
  accentColor: string;
  images: Readonly<{
    idle?: string;
    hit?: string;
    death?: string;
  }>;
  sounds: Readonly<{
    spawn?: string;
    hit?: string;
    death?: string;
  }>;
}>;

export type StoredBossSpriteLayer = Readonly<{
  id: string;
  kind: 'boss' | 'image';
  name?: string;
  imageUrl?: string;
  imageFit?: 'contain' | 'cover' | 'fill';
  when?: 'always' | 'idle' | 'hit' | 'death';
  visible?: boolean;
  anchorX?: 'left' | 'center' | 'right';
  anchorY?: 'top' | 'center' | 'bottom';
  radius?: number;
  borderWidth?: number;
  borderColor?: string;
  backgroundEnabled?: boolean;
  backgroundColor?: string;
  gradientEnabled?: boolean;
  gradientColor?: string;
  gradientAngle?: number;
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowX?: number;
  shadowY?: number;
  shadowBlur?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  opacity?: number;
  rotation?: number;
  zIndex?: number;
}>;

export type StoredBossContent = Readonly<{
  rating: 'E' | 'T' | 'M' | 'A';
  topics: readonly string[];
  twitchSafe: boolean;
  copyrightSafe: boolean;
}>;

export type StoredContentPolicy = Readonly<{
  enabled: boolean;
  maximumRating: 'E' | 'T' | 'M' | 'A';
  blockedTopics: readonly string[];
  requireTwitchSafe: boolean;
  requireCopyrightSafe: boolean;
}>;

export type StoredBossBarDocument = Readonly<{
  mode: 'simple' | 'advanced';
  canvas: Readonly<{
    aspectRatio: '16:9';
    safeArea: number;
    shadowEnabled?: boolean;
  }>;
  layers: readonly Readonly<Record<string, unknown>>[];
  animations: Readonly<Record<string, unknown>>;
  accessibility: Readonly<{
    highContrast: boolean;
    reducedMotionFallback: boolean;
  }>;
}>;

export type StoredLeaderboardWidget = Readonly<{
  display?: Readonly<{
    mode: 'list' | 'slider' | 'ticker' | 'credits';
    durationSeconds: number;
  }>;
  id: string;
  name: string;
  period: 'current-boss' | '7-days' | 'all-time';
  limit: number;
  style: Readonly<{
    backgroundColor: string;
    backgroundOpacity: number;
    backgroundImageUrl?: string;
    borderColor: string;
    titleColor: string;
    playerColor: string;
    damageColor: string;
    accentColor: string;
    font: 'vcr' | 'system';
    titleSize: number;
    showTitle?: boolean;
    textStrokeColor?: string;
    textStrokeWidth?: number;
    textShadowColor?: string;
    textShadowBlur?: number;
    rowSize: number;
    rowGap: number;
  }>;
  layers?: readonly StoredLeaderboardLayer[];
}>;

export type StoredLeaderboardLayer = Readonly<{
  id: string;
  name: string;
  kind: 'image' | 'text';
  visible: boolean;
  placement: 'behind' | 'front';
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  rotation: number;
  imageUrl?: string;
  objectFit?: 'contain' | 'cover';
  text?: string;
  color?: string;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
}>;

export type StoredLeaderboardWidgetDocument = Readonly<{
  schemaVersion: 1;
  widgets: readonly StoredLeaderboardWidget[];
}>;

export type StoredStreamerPageDocument = Readonly<{
  schemaVersion: 1;
  branding: Readonly<{
    title: string;
    description: string;
    theme: 'inferno' | 'void' | 'toxic';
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

export const alertSources = [
  'donation',
  'channel_points',
  'follow',
  'subscription',
  'resubscription',
  'gift_subscription',
] as const;
export type AlertSource = (typeof alertSources)[number];

export type StoredAlertTextStyle = Readonly<{
  visible: boolean;
  font: 'vcr' | 'bit-daylong' | 'rubik-glitch' | 'system';
  size: number;
  color: string;
  uppercase: boolean;
  align: 'left' | 'center' | 'right';
  strokeColor: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
}>;

export type StoredAlertCanvasLayer = Readonly<{
  id: string;
  name: string;
  kind: 'text' | 'image';
  visible: boolean;
  placement: 'behind' | 'front';
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  rotation: number;
  imageUrl?: string;
  objectFit?: 'contain' | 'cover';
  text?: string;
  font?: StoredAlertTextStyle['font'];
  fontSize?: number;
  color?: string;
  align?: StoredAlertTextStyle['align'];
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
}>;

export type StoredAlertVariationDocument = Omit<
  StoredAlertWidgetDocument,
  'groups'
>;

export type StoredAlertVariation = Readonly<{
  id: string;
  name: string;
  source: AlertSource;
  enabled: boolean;
  minimumAmount: number;
  minimumCurrency?: string;
  document: StoredAlertVariationDocument;
}>;

export type StoredAlertGroup = Readonly<{
  id: string;
  name: string;
  variations: readonly StoredAlertVariation[];
}>;

export type StoredAlertWidgetDocument = Readonly<{
  schemaVersion: 1;
  canvas: Readonly<{
    position: 'top-left' | 'top-center' | 'top-right' | 'center';
    padding: number;
  }>;
  card: Readonly<{
    layout:
      | 'image-top'
      | 'image-bottom'
      | 'image-left'
      | 'image-right'
      | 'image-background'
      | 'horizontal'
      | 'stacked'
      | 'compact';
    width: number;
    minHeight: number;
    padding: number;
    gap: number;
    backgroundColor: string;
    backgroundOpacity: number;
    backgroundImageUrl?: string;
    backgroundFit: 'cover' | 'contain' | 'tile';
    borderColor: string;
    borderWidth: number;
    borderRadius: number;
    shadowColor: string;
    shadowBlur: number;
  }>;
  media: Readonly<{
    visible: boolean;
    mode: 'source-icon' | 'custom';
    customImageUrl?: string;
    size: number;
    borderRadius: number;
    objectFit: 'cover' | 'contain';
  }>;
  name: StoredAlertTextStyle;
  message: StoredAlertTextStyle;
  damage: StoredAlertTextStyle;
  layers?: readonly StoredAlertCanvasLayer[];
  motion: Readonly<{
    enter: 'pixel-drop' | 'slide' | 'zoom' | 'fade' | 'none';
    exit: 'fade' | 'slide-up' | 'zoom' | 'none';
    durationMs: number;
  }>;
  playback: Readonly<{
    durationSeconds: number;
    maxQueue: number;
    soundEnabled: boolean;
    soundUrl?: string;
    volume: number;
  }>;
  titleTemplate?: string;
  speech?: Readonly<{
    enabled: boolean;
    voice: 'random' | 'female' | 'male';
    language: 'ru-RU' | 'en-US';
    speed: 'slow' | 'medium' | 'fast';
    scenario: 'speech-then-sound' | 'sound-then-speech' | 'speech-only';
    volume: number;
    minimumAmount: number;
    minimumCurrency?: string;
  }>;
  audioMessage?: Readonly<{
    enabled: boolean;
    scenario: 'after-alert' | 'before-alert' | 'instead-of-alert';
    volume: number;
  }>;
  variants: Readonly<
    Record<
      AlertSource,
      Readonly<{
        enabled: boolean;
        message: string;
        imageUrl?: string;
        soundUrl?: string;
      }>
    >
  >;
  groups?: readonly StoredAlertGroup[];
}>;

const timestamps = {
  createdAt: timestamp('created_at', {
    withTimezone: true,
    mode: 'string',
  })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', {
    withTimezone: true,
    mode: 'string',
  })
    .notNull()
    .defaultNow(),
};

export const streamers = pgTable(
  'streamers',
  {
    id: uuid('id').primaryKey(),
    displayName: text('display_name').notNull().default(''),
    twitchBroadcasterId: text('twitch_broadcaster_id'),
    twitchLogin: text('twitch_login'),
    twitchDisplayName: text('twitch_display_name'),
    twitchAvatarUrl: text('twitch_avatar_url'),
    publicSlug: text('public_slug').notNull(),
    locale: text('locale').notNull().default('ru'),
    timeZone: text('time_zone').notNull().default('UTC'),
    accountStatus: text('account_status').notNull().default('active'),
    accountStatusVersion: bigint('account_status_version', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    defaultCurrency: char('default_currency', { length: 3 })
      .notNull()
      .default('RUB'),
    platformCommissionBasisPoints: integer('platform_commission_basis_points')
      .notNull()
      .default(1_200),
    commissionRevision: integer('commission_revision').notNull().default(1),
    viewerBossEnabled: boolean('viewer_boss_enabled').notNull().default(false),
    viewerBossTemplateId: uuid('viewer_boss_template_id').references(
      (): AnyPgColumn => bossTemplates.id,
      { onDelete: 'set null' },
    ),
    viewerBossMaximumHp: bigint('viewer_boss_maximum_hp', { mode: 'bigint' })
      .notNull()
      .default(sql`10000`),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('streamers_twitch_broadcaster_id_unique').on(
      table.twitchBroadcasterId,
    ),
    uniqueIndex('streamers_public_slug_lower_unique').on(
      sql`lower(${table.publicSlug})`,
    ),
    check(
      'streamers_account_status_check',
      sql`${table.accountStatus} in ('active', 'restricted', 'suspended', 'closed')`,
    ),
    check(
      'streamers_account_status_version_check',
      sql`${table.accountStatusVersion} >= 0`,
    ),
    check(
      'streamers_platform_commission_check',
      sql`${table.platformCommissionBasisPoints} >= 0 and ${table.platformCommissionBasisPoints} <= 10000`,
    ),
    check(
      'streamers_commission_revision_check',
      sql`${table.commissionRevision} > 0`,
    ),
    check(
      'streamers_viewer_boss_hp_check',
      sql`${table.viewerBossMaximumHp} > 0 and ${table.viewerBossMaximumHp} <= 1000000000000`,
    ),
  ],
);

export const externalIdentities = pgTable(
  'external_identities',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerSubject: text('provider_subject').notNull(),
    providerLogin: text('provider_login'),
    providerDisplayName: text('provider_display_name').notNull(),
    email: text('email'),
    avatarUrl: text('avatar_url'),
    lastAuthenticatedAt: timestamp('last_authenticated_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('external_identities_provider_subject_unique').on(
      table.provider,
      table.providerSubject,
    ),
    uniqueIndex('external_identities_streamer_provider_unique').on(
      table.streamerId,
      table.provider,
    ),
    index('external_identities_streamer_idx').on(table.streamerId),
    check(
      'external_identities_provider_check',
      sql`${table.provider} in ('google', 'vk', 'twitch')`,
    ),
  ],
);

export const accountAccess = pgTable(
  'account_access',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('member'),
    serviceStaffRole: text('service_staff_role'),
    serviceStaffVersion: bigint('service_staff_version', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    streamerGrantedAt: timestamp('streamer_granted_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    check(
      'account_access_role_check',
      sql`${table.role} in ('member', 'streamer', 'operator')`,
    ),
    check(
      'account_access_service_staff_role_check',
      sql`${table.serviceStaffRole} is null or ${table.serviceStaffRole} in ('owner', 'support', 'content', 'analyst')`,
    ),
  ],
);

export const serviceStaffAudit = pgTable(
  'service_staff_audit',
  {
    id: uuid('id').primaryKey(),
    // Keep audit references after account deletion; do not cascade away history.
    actorAccountId: uuid('actor_account_id').notNull(),
    targetAccountId: uuid('target_account_id').notNull(),
    previousRole: text('previous_role'),
    nextRole: text('next_role'),
    previousVersion: bigint('previous_version', { mode: 'bigint' }).notNull(),
    nextVersion: bigint('next_version', { mode: 'bigint' }).notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('service_staff_audit_created_at_idx').on(table.createdAt, table.id),
    check(
      'service_staff_audit_version_check',
      sql`${table.previousVersion} >= 0 and ${table.nextVersion} = ${table.previousVersion} + 1`,
    ),
    check(
      'service_staff_audit_reason_check',
      sql`char_length(${table.reason}) between 1 and 1000`,
    ),
  ],
);

export const serviceUserStatusAudit = pgTable(
  'service_user_status_audit',
  {
    id: uuid('id').primaryKey(),
    actorAccountId: uuid('actor_account_id').notNull(),
    targetAccountId: uuid('target_account_id').notNull(),
    previousStatus: text('previous_status').notNull(),
    nextStatus: text('next_status').notNull(),
    previousVersion: bigint('previous_version', { mode: 'bigint' }).notNull(),
    nextVersion: bigint('next_version', { mode: 'bigint' }).notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('service_user_status_audit_created_idx').on(
      table.createdAt,
      table.id,
    ),
    index('service_user_status_audit_target_idx').on(
      table.targetAccountId,
      table.createdAt,
      table.id,
    ),
    check(
      'service_user_status_audit_version_check',
      sql`${table.previousVersion} >= 0 and ${table.nextVersion} = ${table.previousVersion} + 1`,
    ),
    check(
      'service_user_status_audit_status_check',
      sql`${table.previousStatus} in ('active', 'restricted', 'suspended', 'closed') and ${table.nextStatus} in ('active', 'suspended') and ${table.previousStatus} <> ${table.nextStatus}`,
    ),
    check(
      'service_user_status_audit_reason_check',
      sql`char_length(${table.reason}) between 1 and 1000`,
    ),
  ],
);

export const streamerInvites = pgTable(
  'streamer_invites',
  {
    id: uuid('id').primaryKey(),
    codeHash: char('code_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }),
    redeemedByStreamerId: uuid('redeemed_by_streamer_id').references(
      () => streamers.id,
      { onDelete: 'set null' },
    ),
    redeemedAt: timestamp('redeemed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    revokedAt: timestamp('revoked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('streamer_invites_code_hash_unique').on(table.codeHash),
    index('streamer_invites_redeemed_by_idx').on(table.redeemedByStreamerId),
    index('streamer_invites_expires_idx').on(table.expiresAt),
  ],
);

export const serviceInviteAudit = pgTable(
  'service_invite_audit',
  {
    id: uuid('id').primaryKey(),
    actorAccountId: uuid('actor_account_id').notNull(),
    inviteId: uuid('invite_id').notNull(),
    action: text('action').notNull(),
    reason: text('reason').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('service_invite_audit_invite_idx').on(
      table.inviteId,
      table.createdAt,
      table.id,
    ),
    index('service_invite_audit_created_idx').on(table.createdAt, table.id),
    check(
      'service_invite_audit_action_check',
      sql`${table.action} in ('created', 'revoked')`,
    ),
    check(
      'service_invite_audit_reason_check',
      sql`char_length(${table.reason}) between 1 and 1000`,
    ),
  ],
);

export const serviceCommunityBossAudit = pgTable(
  'service_community_boss_audit',
  {
    id: uuid('id').primaryKey(),
    bossId: uuid('boss_id').notNull(),
    actorAccountId: uuid('actor_account_id').notNull(),
    authorAccountId: uuid('author_account_id').notNull(),
    decision: text('decision').$type<'approve' | 'reject'>().notNull(),
    note: text('note'),
    previousVersion: bigint('previous_version', { mode: 'bigint' }).notNull(),
    nextVersion: bigint('next_version', { mode: 'bigint' }).notNull(),
    submission: jsonb('submission')
      .$type<
        Readonly<{
          name: string;
          description: string;
          baseMaximumHp: string;
          progressionPolicy: StoredProgressionPolicy;
          appearance: StoredBossAppearance;
          submittedAt: string | null;
        }>
      >()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('service_community_boss_audit_revision_idx').on(
      table.bossId,
      table.previousVersion,
    ),
    check(
      'service_community_boss_audit_decision_check',
      sql`${table.decision} in ('approve', 'reject')`,
    ),
    check(
      'service_community_boss_audit_version_check',
      sql`${table.previousVersion} > 0 and ${table.nextVersion} = ${table.previousVersion} + 1`,
    ),
    check(
      'service_community_boss_audit_note_check',
      sql`(${table.note} is null or char_length(${table.note}) between 1 and 1000) and (${table.decision} <> 'reject' or ${table.note} is not null)`,
    ),
  ],
);

export const communityBosses = pgTable(
  'community_bosses',
  {
    id: uuid('id').primaryKey(),
    authorStreamerId: uuid('author_streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    baseMaximumHp: bigint('base_maximum_hp', { mode: 'bigint' }).notNull(),
    progressionPolicy: jsonb('progression_policy')
      .$type<StoredProgressionPolicy>()
      .notNull(),
    appearance: jsonb('appearance')
      .$type<StoredBossAppearance>()
      .notNull()
      .default(sql`'{"accentColor":"#ff3b20","images":{},"sounds":{}}'::jsonb`),
    status: text('status').notNull().default('draft'),
    moderationNote: text('moderation_note'),
    submittedAt: timestamp('submitted_at', {
      withTimezone: true,
      mode: 'string',
    }),
    reviewedAt: timestamp('reviewed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      mode: 'string',
    }),
    reviewedByStreamerId: uuid('reviewed_by_streamer_id').references(
      () => streamers.id,
      { onDelete: 'set null' },
    ),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    index('community_bosses_catalog_idx').on(
      table.status,
      table.publishedAt,
      table.id,
    ),
    index('community_bosses_author_status_idx').on(
      table.authorStreamerId,
      table.status,
      table.updatedAt,
    ),
    check(
      'community_bosses_base_maximum_hp_check',
      sql`${table.baseMaximumHp} > 0`,
    ),
    check(
      'community_bosses_status_check',
      sql`${table.status} in ('draft', 'pending', 'approved', 'rejected')`,
    ),
    check(
      'community_bosses_moderation_state_check',
      sql`
        (${table.status} = 'draft' and ${table.submittedAt} is null and ${table.reviewedAt} is null and ${table.publishedAt} is null)
        or (${table.status} = 'pending' and ${table.submittedAt} is not null and ${table.reviewedAt} is null and ${table.publishedAt} is null)
        or (${table.status} = 'approved' and ${table.submittedAt} is not null and ${table.reviewedAt} is not null and ${table.publishedAt} is not null)
        or (${table.status} = 'rejected' and ${table.submittedAt} is not null and ${table.reviewedAt} is not null and ${table.publishedAt} is null)
      `,
    ),
  ],
);

export const damageProfiles = pgTable(
  'damage_profiles',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id),
    name: text('name').notNull(),
    defaultCurrency: char('default_currency', { length: 3 })
      .notNull()
      .default('RUB'),
    followDamage: bigint('follow_damage', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    modifiers: jsonb('modifiers').notNull().default([]),
    status: text('status').notNull().default('enabled'),
    revision: integer('revision').notNull().default(1),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    index('damage_profiles_streamer_status_name_idx').on(
      table.streamerId,
      table.status,
      table.name,
    ),
    check(
      'damage_profiles_follow_damage_check',
      sql`${table.followDamage} >= 0`,
    ),
    check(
      'damage_profiles_status_check',
      sql`${table.status} in ('enabled', 'disabled', 'archived')`,
    ),
  ],
);

export const streamerDamageProfiles = pgTable(
  'streamer_damage_profiles',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    damageProfileId: uuid('damage_profile_id')
      .notNull()
      .references(() => damageProfiles.id, { onDelete: 'restrict' }),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('streamer_damage_profiles_profile_unique').on(
      table.damageProfileId,
    ),
    check('streamer_damage_profiles_version_check', sql`${table.version} > 0`),
  ],
);

export const bossBarTemplates = pgTable(
  'boss_bar_templates',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id),
    name: text('name').notNull(),
    sourcePresetId: text('source_preset_id'),
    draftRevision: integer('draft_revision').notNull().default(1),
    publishedRevision: integer('published_revision'),
    status: text('status').notNull().default('active'),
    archivedAt: timestamp('archived_at', {
      withTimezone: true,
      mode: 'string',
    }),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    index('boss_bar_templates_streamer_status_idx').on(
      table.streamerId,
      table.status,
      table.createdAt,
    ),
    check(
      'boss_bar_templates_draft_revision_check',
      sql`${table.draftRevision} > 0`,
    ),
    check(
      'boss_bar_templates_published_revision_check',
      sql`${table.publishedRevision} is null or ${table.publishedRevision} > 0`,
    ),
    check(
      'boss_bar_templates_status_check',
      sql`${table.status} in ('active', 'archived')`,
    ),
  ],
);

export const bossBarTemplateRevisions = pgTable(
  'boss_bar_template_revisions',
  {
    templateId: uuid('template_id')
      .notNull()
      .references(() => bossBarTemplates.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    state: text('state').notNull(),
    document: jsonb('document').$type<StoredBossBarDocument>().notNull(),
    sourceRevision: integer('source_revision'),
    createdByStreamerId: uuid('created_by_streamer_id')
      .notNull()
      .references(() => streamers.id),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      mode: 'string',
    }),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.templateId, table.revision] }),
    index('boss_bar_template_revisions_state_idx').on(
      table.templateId,
      table.state,
      table.revision,
    ),
    check(
      'boss_bar_template_revisions_revision_check',
      sql`${table.revision} > 0`,
    ),
    check(
      'boss_bar_template_revisions_state_check',
      sql`${table.state} in ('draft', 'published')`,
    ),
    check(
      'boss_bar_template_revisions_publish_state_check',
      sql`(${table.state} = 'published' and ${table.publishedAt} is not null) or (${table.state} = 'draft' and ${table.publishedAt} is null)`,
    ),
  ],
);

export const streamerPageSettings = pgTable(
  'streamer_page_settings',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    draftRevision: integer('draft_revision').notNull().default(1),
    publishedRevision: integer('published_revision'),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    check(
      'streamer_page_settings_draft_revision_check',
      sql`${table.draftRevision} > 0`,
    ),
    check(
      'streamer_page_settings_published_revision_check',
      sql`${table.publishedRevision} is null or ${table.publishedRevision} > 0`,
    ),
  ],
);

export const mediaAssets = pgTable(
  'media_assets',
  {
    assetId: text('asset_id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    contentType: text('content_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'bigint' }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('media_assets_streamer_created_idx').on(
      table.streamerId,
      table.createdAt,
    ),
    check('media_assets_size_check', sql`${table.sizeBytes} > 0`),
  ],
);

export const streamerPageRevisions = pgTable(
  'streamer_page_revisions',
  {
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamerPageSettings.streamerId, {
        onDelete: 'cascade',
      }),
    revision: integer('revision').notNull(),
    state: text('state').notNull(),
    document: jsonb('document').$type<StoredStreamerPageDocument>().notNull(),
    sourceRevision: integer('source_revision'),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      mode: 'string',
    }),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.streamerId, table.revision] }),
    index('streamer_page_revisions_state_idx').on(
      table.streamerId,
      table.state,
      table.revision,
    ),
    check('streamer_page_revisions_revision_check', sql`${table.revision} > 0`),
    check(
      'streamer_page_revisions_state_check',
      sql`${table.state} in ('draft', 'published')`,
    ),
    check(
      'streamer_page_revisions_publish_state_check',
      sql`(${table.state} = 'published' and ${table.publishedAt} is not null) or (${table.state} = 'draft' and ${table.publishedAt} is null)`,
    ),
  ],
);

export const bossTemplates = pgTable(
  'boss_templates',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id),
    name: text('name').notNull(),
    description: text('description'),
    baseMaximumHp: bigint('base_maximum_hp', { mode: 'bigint' }).notNull(),
    progressionPolicy: jsonb('progression_policy')
      .$type<StoredProgressionPolicy>()
      .notNull(),
    appearance: jsonb('appearance')
      .$type<StoredBossAppearance>()
      .notNull()
      .default(sql`'{"accentColor":"#ff3b20","images":{},"sounds":{}}'::jsonb`),
    damageProfileId: uuid('damage_profile_id')
      .notNull()
      .references(() => damageProfiles.id),
    bossBarTemplateId: uuid('boss_bar_template_id').references(
      () => bossBarTemplates.id,
    ),
    status: text('status').notNull().default('enabled'),
    displayOrder: integer('display_order').notNull().default(0),
    archivedAt: timestamp('archived_at', {
      withTimezone: true,
      mode: 'string',
    }),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    index('boss_templates_streamer_status_order_idx').on(
      table.streamerId,
      table.status,
      table.displayOrder,
      table.createdAt,
    ),
    check(
      'boss_templates_base_maximum_hp_check',
      sql`${table.baseMaximumHp} > 0`,
    ),
    check(
      'boss_templates_status_check',
      sql`${table.status} in ('enabled', 'disabled', 'archived')`,
    ),
  ],
);

export const bossProgress = pgTable(
  'boss_progress',
  {
    bossTemplateId: uuid('boss_template_id')
      .primaryKey()
      .references(() => bossTemplates.id),
    currentLevel: integer('current_level').notNull().default(1),
    defeatedCount: integer('defeated_count').notNull().default(0),
    battleCount: integer('battle_count').notNull().default(0),
    highestLevelReached: integer('highest_level_reached').notNull().default(1),
    lifetimeDamageReceived: bigint('lifetime_damage_received', {
      mode: 'bigint',
    })
      .notNull()
      .default(sql`0`),
    lastBattleId: uuid('last_battle_id'),
    lastBattleAt: timestamp('last_battle_at', {
      withTimezone: true,
      mode: 'string',
    }),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('boss_progress_current_level_check', sql`${table.currentLevel} >= 1`),
    check(
      'boss_progress_defeated_count_check',
      sql`${table.defeatedCount} >= 0`,
    ),
    check('boss_progress_battle_count_check', sql`${table.battleCount} >= 0`),
    check(
      'boss_progress_highest_level_check',
      sql`${table.highestLevelReached} >= ${table.currentLevel}`,
    ),
    check(
      'boss_progress_lifetime_damage_check',
      sql`${table.lifetimeDamageReceived} >= 0`,
    ),
  ],
);

export const battles = pgTable(
  'battles',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id),
    bossTemplateId: uuid('boss_template_id').references(() => bossTemplates.id),
    mode: text('mode').notNull().default('custom_boss'),
    viewerTwitchUserId: text('viewer_twitch_user_id'),
    status: text('status').notNull(),
    level: integer('level').notNull(),
    maximumHp: bigint('maximum_hp', { mode: 'bigint' }).notNull(),
    currentHp: bigint('current_hp', { mode: 'bigint' }).notNull(),
    bossSnapshot: jsonb('boss_snapshot').$type<StoredBossSnapshot>().notNull(),
    damageRulesSnapshot: jsonb('damage_rules_snapshot')
      .$type<StoredBattleDamageRules>()
      .notNull(),
    killingParticipantId: uuid('killing_participant_id'),
    startedAt: timestamp('started_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    defeatedAt: timestamp('defeated_at', {
      withTimezone: true,
      mode: 'string',
    }),
    stoppedAt: timestamp('stopped_at', {
      withTimezone: true,
      mode: 'string',
    }),
    activationAttemptCount: integer('activation_attempt_count')
      .notNull()
      .default(0),
    activationAvailableAt: timestamp('activation_available_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    activationLockedAt: timestamp('activation_locked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    activationLockedBy: text('activation_locked_by'),
    activationError: text('activation_error'),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    realtimeSequence: bigint('realtime_sequence', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('battles_one_open_per_streamer_unique')
      .on(table.streamerId)
      .where(sql`${table.status} in ('preparing', 'active')`),
    index('battles_streamer_created_idx').on(table.streamerId, table.createdAt),
    check(
      'battles_status_check',
      sql`${table.status} in ('preparing', 'active', 'defeated', 'stopped')`,
    ),
    check(
      'battles_mode_source_check',
      sql`(${table.mode} = 'custom_boss' and ${table.bossTemplateId} is not null and ${table.viewerTwitchUserId} is null) or (${table.mode} = 'viewer_boss' and ${table.bossTemplateId} is null and ${table.viewerTwitchUserId} is not null)`,
    ),
    check('battles_level_check', sql`${table.level} >= 1`),
    check('battles_maximum_hp_check', sql`${table.maximumHp} > 0`),
    check(
      'battles_current_hp_check',
      sql`${table.currentHp} >= 0 and ${table.currentHp} <= ${table.maximumHp}`,
    ),
    check(
      'battles_defeated_state_check',
      sql`${table.status} <> 'defeated' or (${table.currentHp} = 0 and ${table.defeatedAt} is not null)`,
    ),
    check(
      'battles_activation_lock_pair_check',
      sql`(${table.activationLockedAt} is null) = (${table.activationLockedBy} is null)`,
    ),
  ],
);

export const paymentAccounts = pgTable(
  'payment_accounts',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerAccountId: text('provider_account_id'),
    country: char('country', { length: 2 }).notNull(),
    settlementCurrency: char('settlement_currency', { length: 3 }).notNull(),
    supportedCurrencies: jsonb('supported_currencies')
      .$type<readonly string[]>()
      .notNull(),
    status: text('status').notNull().default('not_started'),
    chargesEnabled: boolean('charges_enabled').notNull().default(false),
    payoutsEnabled: boolean('payouts_enabled').notNull().default(false),
    platformFeesEnabled: boolean('platform_fees_enabled')
      .notNull()
      .default(false),
    capabilitySnapshot: jsonb('capability_snapshot')
      .$type<Readonly<Record<string, unknown>>>()
      .notNull()
      .default({}),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('payment_accounts_streamer_provider_unique').on(
      table.streamerId,
      table.provider,
    ),
    index('payment_accounts_streamer_status_idx').on(
      table.streamerId,
      table.status,
    ),
    check(
      'payment_accounts_status_check',
      sql`${table.status} in ('not_started', 'information_required', 'provider_review', 'charges_enabled', 'payouts_enabled', 'restricted', 'disabled')`,
    ),
  ],
);

export const donationQuotes = pgTable(
  'donation_quotes',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id),
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id),
    paymentAccountId: uuid('payment_account_id')
      .notNull()
      .references(() => paymentAccounts.id),
    paymentProvider: text('payment_provider').notNull(),
    idempotencyKey: text('idempotency_key'),
    amountMinor: bigint('amount_minor', { mode: 'bigint' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    expectedDamage: bigint('expected_damage', { mode: 'bigint' }).notNull(),
    damageRulesSnapshot: jsonb('damage_rules_snapshot')
      .$type<StoredBattleDamageRules>()
      .notNull(),
    commissionBasisPoints: integer('commission_basis_points').notNull(),
    commissionRevision: integer('commission_revision').notNull(),
    platformFeeMinor: bigint('platform_fee_minor', {
      mode: 'bigint',
    }).notNull(),
    streamerAmountMinor: bigint('streamer_amount_minor', {
      mode: 'bigint',
    }).notNull(),
    status: text('status').notNull().default('active'),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('donation_quotes_streamer_idempotency_unique')
      .on(table.streamerId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    index('donation_quotes_battle_created_idx').on(
      table.battleId,
      table.createdAt,
    ),
    check('donation_quotes_amount_check', sql`${table.amountMinor} > 0`),
    check('donation_quotes_damage_check', sql`${table.expectedDamage} >= 0`),
    check(
      'donation_quotes_commission_check',
      sql`${table.commissionBasisPoints} >= 0 and ${table.commissionBasisPoints} <= 10000 and ${table.commissionRevision} > 0`,
    ),
    check(
      'donation_quotes_split_check',
      sql`${table.platformFeeMinor} >= 0 and ${table.streamerAmountMinor} >= 0 and ${table.platformFeeMinor} + ${table.streamerAmountMinor} = ${table.amountMinor}`,
    ),
    check(
      'donation_quotes_status_check',
      sql`${table.status} in ('active', 'consumed', 'expired', 'cancelled')`,
    ),
  ],
);

export const paymentTransactions = pgTable(
  'payment_transactions',
  {
    id: uuid('id').primaryKey(),
    quoteId: uuid('quote_id')
      .notNull()
      .references(() => donationQuotes.id),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id),
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id),
    paymentAccountId: uuid('payment_account_id')
      .notNull()
      .references(() => paymentAccounts.id),
    provider: text('provider').notNull(),
    providerPaymentId: text('provider_payment_id'),
    checkoutIdempotencyKey: text('checkout_idempotency_key').notNull(),
    status: text('status').notNull().default('created'),
    amountMinor: bigint('amount_minor', { mode: 'bigint' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    expectedDamage: bigint('expected_damage', { mode: 'bigint' }).notNull(),
    finalDamage: bigint('final_damage', { mode: 'bigint' }),
    providerFeeMinor: bigint('provider_fee_minor', { mode: 'bigint' }),
    platformFeeMinor: bigint('platform_fee_minor', {
      mode: 'bigint',
    }).notNull(),
    streamerGrossMinor: bigint('streamer_gross_minor', {
      mode: 'bigint',
    }).notNull(),
    streamerNetMinor: bigint('streamer_net_minor', { mode: 'bigint' }),
    commissionBasisPoints: integer('commission_basis_points').notNull(),
    commissionRevision: integer('commission_revision').notNull(),
    donorTwitchUserId: text('donor_twitch_user_id'),
    donorDisplayName: text('donor_display_name'),
    donorMessage: text('donor_message'),
    donorIsAnonymous: boolean('donor_is_anonymous').notNull().default(true),
    donorShowPublicly: boolean('donor_show_publicly').notNull().default(true),
    checkoutUrl: text('checkout_url'),
    providerState: jsonb('provider_state')
      .$type<Readonly<Record<string, unknown>>>()
      .notNull()
      .default({}),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    succeededAt: timestamp('succeeded_at', {
      withTimezone: true,
      mode: 'string',
    }),
    cancelledAt: timestamp('cancelled_at', {
      withTimezone: true,
      mode: 'string',
    }),
    failedAt: timestamp('failed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    refundedAt: timestamp('refunded_at', {
      withTimezone: true,
      mode: 'string',
    }),
    disputedAt: timestamp('disputed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('payment_transactions_quote_unique').on(table.quoteId),
    uniqueIndex('payment_transactions_streamer_checkout_key_unique').on(
      table.streamerId,
      table.checkoutIdempotencyKey,
    ),
    uniqueIndex('payment_transactions_provider_payment_unique')
      .on(table.provider, table.providerPaymentId)
      .where(sql`${table.providerPaymentId} is not null`),
    index('payment_transactions_streamer_created_idx').on(
      table.streamerId,
      table.createdAt,
    ),
    index('payment_transactions_status_updated_idx').on(
      table.status,
      table.updatedAt,
    ),
    check(
      'payment_transactions_status_check',
      sql`${table.status} in ('created', 'pending_viewer_action', 'processing', 'succeeded', 'cancelled', 'failed', 'partially_refunded', 'refunded', 'disputed')`,
    ),
    check('payment_transactions_amount_check', sql`${table.amountMinor} > 0`),
    check(
      'payment_transactions_damage_check',
      sql`${table.expectedDamage} >= 0 and (${table.finalDamage} is null or ${table.finalDamage} >= 0)`,
    ),
    check(
      'payment_transactions_quote_split_check',
      sql`${table.platformFeeMinor} >= 0 and ${table.streamerGrossMinor} >= 0 and ${table.platformFeeMinor} + ${table.streamerGrossMinor} = ${table.amountMinor}`,
    ),
    check(
      'payment_transactions_final_split_check',
      sql`(${table.providerFeeMinor} is null and ${table.streamerNetMinor} is null) or (${table.providerFeeMinor} >= 0 and ${table.streamerNetMinor} >= 0 and ${table.providerFeeMinor} + ${table.platformFeeMinor} + ${table.streamerNetMinor} = ${table.amountMinor})`,
    ),
    check(
      'payment_transactions_commission_check',
      sql`${table.commissionBasisPoints} >= 0 and ${table.commissionBasisPoints} <= 10000 and ${table.commissionRevision} > 0`,
    ),
  ],
);

export const paymentOperations = pgTable(
  'payment_operations',
  {
    id: uuid('id').primaryKey(),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => paymentTransactions.id),
    provider: text('provider').notNull(),
    providerOperationId: text('provider_operation_id'),
    operationType: text('operation_type').notNull(),
    status: text('status').notNull(),
    amountMinor: bigint('amount_minor', { mode: 'bigint' }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    providerPayload: jsonb('provider_payload')
      .$type<Readonly<Record<string, unknown>>>()
      .notNull()
      .default({}),
    occurredAt: timestamp('occurred_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('payment_operations_transaction_key_unique').on(
      table.transactionId,
      table.idempotencyKey,
    ),
    uniqueIndex('payment_operations_provider_operation_unique')
      .on(table.provider, table.providerOperationId)
      .where(sql`${table.providerOperationId} is not null`),
    index('payment_operations_transaction_created_idx').on(
      table.transactionId,
      table.createdAt,
    ),
    check(
      'payment_operations_type_check',
      sql`${table.operationType} in ('authorization', 'capture', 'cancellation', 'refund', 'dispute', 'fee_adjustment', 'payout', 'settlement')`,
    ),
    check(
      'payment_operations_status_check',
      sql`${table.status} in ('pending', 'succeeded', 'failed')`,
    ),
    check('payment_operations_amount_check', sql`${table.amountMinor} >= 0`),
  ],
);

export const managedChannelPointRewards = pgTable(
  'managed_channel_point_rewards',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    rewardSlot: integer('reward_slot').notNull(),
    twitchRewardId: text('twitch_reward_id'),
    desiredBattleId: uuid('desired_battle_id').references(() => battles.id, {
      onDelete: 'set null',
    }),
    desiredTitle: text('desired_title'),
    desiredPrompt: text('desired_prompt'),
    desiredCost: bigint('desired_cost', { mode: 'bigint' }),
    desiredEnabled: boolean('desired_enabled').notNull().default(false),
    observedTitle: text('observed_title'),
    observedPrompt: text('observed_prompt'),
    observedCost: bigint('observed_cost', { mode: 'bigint' }),
    observedEnabled: boolean('observed_enabled'),
    syncStatus: text('sync_status').notNull().default('pending_create'),
    attemptCount: integer('attempt_count').notNull().default(0),
    availableAt: timestamp('available_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    lockedAt: timestamp('locked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lockedBy: text('locked_by'),
    lastError: text('last_error'),
    lastSynchronizedAt: timestamp('last_synchronized_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('managed_channel_point_rewards_streamer_slot_unique').on(
      table.streamerId,
      table.rewardSlot,
    ),
    uniqueIndex('managed_channel_point_rewards_remote_id_unique')
      .on(table.twitchRewardId)
      .where(sql`${table.twitchRewardId} is not null`),
    index('managed_channel_point_rewards_work_idx').on(
      table.availableAt,
      table.updatedAt,
    ),
    check(
      'managed_channel_point_rewards_slot_check',
      sql`${table.rewardSlot} >= 0 and ${table.rewardSlot} < 10`,
    ),
    check(
      'managed_channel_point_rewards_desired_cost_check',
      sql`${table.desiredCost} is null or ${table.desiredCost} > 0`,
    ),
    check(
      'managed_channel_point_rewards_observed_cost_check',
      sql`${table.observedCost} is null or ${table.observedCost} > 0`,
    ),
    check(
      'managed_channel_point_rewards_status_check',
      sql`${table.syncStatus} in ('pending_create', 'pending_update', 'synchronized', 'externally_modified', 'missing', 'authorization_required', 'unsupported_channel', 'failed_retryable')`,
    ),
    check(
      'managed_channel_point_rewards_lock_pair_check',
      sql`(${table.lockedAt} is null) = (${table.lockedBy} is null)`,
    ),
  ],
);

export const bossLevelAdvancements = pgTable(
  'boss_level_advancements',
  {
    battleId: uuid('battle_id')
      .primaryKey()
      .references(() => battles.id),
    bossTemplateId: uuid('boss_template_id')
      .notNull()
      .references(() => bossTemplates.id),
    previousLevel: integer('previous_level').notNull(),
    nextLevel: integer('next_level').notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'boss_level_advancements_levels_check',
      sql`${table.previousLevel} >= 1 and ${table.nextLevel} = ${table.previousLevel} + 1`,
    ),
  ],
);

export const inboundEvents = pgTable(
  'inbound_events',
  {
    id: uuid('id').primaryKey(),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    providerEventType: text('provider_event_type').notNull(),
    streamerId: uuid('streamer_id').references(() => streamers.id),
    occurredAt: timestamp('occurred_at', {
      withTimezone: true,
      mode: 'string',
    }),
    receivedAt: timestamp('received_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    rawPayload: jsonb('raw_payload').notNull(),
    processingStatus: text('processing_status').notNull().default('pending'),
    processingOutcome: text('processing_outcome'),
    relatedHitId: uuid('related_hit_id'),
    processedAt: timestamp('processed_at', {
      withTimezone: true,
      mode: 'string',
    }),
    attemptCount: integer('attempt_count').notNull().default(0),
    availableAt: timestamp('available_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    lockedAt: timestamp('locked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lockedBy: text('locked_by'),
    lastError: text('last_error'),
  },
  (table) => [
    uniqueIndex('inbound_events_provider_identity_unique').on(
      table.provider,
      table.providerEventId,
    ),
    index('inbound_events_status_received_idx').on(
      table.processingStatus,
      table.receivedAt,
    ),
    index('inbound_events_pending_available_idx')
      .on(table.availableAt, table.receivedAt)
      .where(sql`${table.processingStatus} = 'pending'`),
    check(
      'inbound_events_lock_pair_check',
      sql`(${table.lockedAt} is null) = (${table.lockedBy} is null)`,
    ),
  ],
);

export const battleParticipants = pgTable(
  'battle_participants',
  {
    id: uuid('id').primaryKey(),
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id, { onDelete: 'cascade' }),
    twitchUserId: text('twitch_user_id').notNull(),
    displayNameSnapshot: text('display_name_snapshot').notNull(),
    avatarUrlSnapshot: text('avatar_url_snapshot'),
    effectiveDamage: bigint('effective_damage', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    attemptedDamage: bigint('attempted_damage', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    hitCount: integer('hit_count').notNull().default(0),
    largestHit: bigint('largest_hit', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    firstHitAt: timestamp('first_hit_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lastHitAt: timestamp('last_hit_at', {
      withTimezone: true,
      mode: 'string',
    }),
    isKillingBlow: boolean('is_killing_blow').notNull().default(false),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
  },
  (table) => [
    uniqueIndex('battle_participants_battle_twitch_user_unique').on(
      table.battleId,
      table.twitchUserId,
    ),
    index('battle_participants_ranking_idx').on(
      table.battleId,
      table.effectiveDamage,
    ),
    check(
      'battle_participants_damage_check',
      sql`${table.effectiveDamage} >= 0 and ${table.attemptedDamage} >= 0`,
    ),
  ],
);

export const viewerBossCandidates = pgTable(
  'viewer_boss_candidates',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    sourceBattleId: uuid('source_battle_id')
      .notNull()
      .references(() => battles.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id').references(
      () => battleParticipants.id,
      {
        onDelete: 'set null',
      },
    ),
    twitchUserId: text('twitch_user_id').notNull(),
    displayNameSnapshot: text('display_name_snapshot').notNull(),
    avatarUrlSnapshot: text('avatar_url_snapshot'),
    selectionRule: text('selection_rule').notNull(),
    score: bigint('score', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    status: text('status').notNull().default('proposed'),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    selectedAt: timestamp('selected_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('viewer_boss_candidates_battle_rule_unique')
      .on(table.sourceBattleId, table.selectionRule)
      .where(sql`${table.selectionRule} <> 'manual'`),
    uniqueIndex('viewer_boss_candidates_one_accepted_unique')
      .on(table.streamerId)
      .where(sql`${table.status} = 'accepted'`),
    index('viewer_boss_candidates_battle_idx').on(table.sourceBattleId),
    index('viewer_boss_candidates_streamer_status_idx').on(
      table.streamerId,
      table.status,
    ),
    check(
      'viewer_boss_candidates_rule_check',
      sql`${table.selectionRule} in ('top_damage', 'killing_blow', 'random_participant', 'random_active_chatter', 'manual')`,
    ),
    check(
      'viewer_boss_candidates_status_check',
      sql`${table.status} in ('proposed', 'accepted', 'declined', 'expired', 'used')`,
    ),
    check('viewer_boss_candidates_score_check', sql`${table.score} >= 0`),
  ],
);

export const hits = pgTable(
  'hits',
  {
    id: uuid('id').primaryKey(),
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id),
    sequence: bigint('sequence', { mode: 'bigint' }).notNull(),
    inboundEventId: uuid('inbound_event_id')
      .notNull()
      .references(() => inboundEvents.id),
    paymentTransactionId: uuid('payment_transaction_id').references(
      () => paymentTransactions.id,
    ),
    participantId: uuid('participant_id')
      .notNull()
      .references(() => battleParticipants.id),
    source: text('source').notNull(),
    attemptedDamage: bigint('attempted_damage', { mode: 'bigint' }).notNull(),
    effectiveDamage: bigint('effective_damage', { mode: 'bigint' }).notNull(),
    overkillDamage: bigint('overkill_damage', { mode: 'bigint' }).notNull(),
    hpBefore: bigint('hp_before', { mode: 'bigint' }).notNull(),
    hpAfter: bigint('hp_after', { mode: 'bigint' }).notNull(),
    occurredAt: timestamp('occurred_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    appliedAt: timestamp('applied_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
  },
  (table) => [
    uniqueIndex('hits_battle_sequence_unique').on(
      table.battleId,
      table.sequence,
    ),
    uniqueIndex('hits_inbound_event_unique').on(table.inboundEventId),
    uniqueIndex('hits_payment_transaction_unique')
      .on(table.paymentTransactionId)
      .where(sql`${table.paymentTransactionId} is not null`),
    check(
      'hits_damage_check',
      sql`${table.attemptedDamage} >= 0 and ${table.effectiveDamage} >= 0 and ${table.overkillDamage} >= 0`,
    ),
    check(
      'hits_hp_check',
      sql`${table.hpBefore} >= ${table.hpAfter} and ${table.hpAfter} >= 0 and ${table.effectiveDamage} = ${table.hpBefore} - ${table.hpAfter} and ${table.overkillDamage} = ${table.attemptedDamage} - ${table.effectiveDamage}`,
    ),
  ],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: uuid('aggregate_id').notNull(),
    aggregateVersion: bigint('aggregate_version', { mode: 'bigint' }).notNull(),
    eventType: text('event_type').notNull(),
    schemaVersion: integer('schema_version').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    availableAt: timestamp('available_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    lockedAt: timestamp('locked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lockedBy: text('locked_by'),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      mode: 'string',
    }),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastError: text('last_error'),
  },
  (table) => [
    uniqueIndex('outbox_events_aggregate_event_unique').on(
      table.aggregateType,
      table.aggregateId,
      table.aggregateVersion,
      table.eventType,
    ),
    index('outbox_events_unpublished_idx')
      .on(table.availableAt, table.createdAt)
      .where(sql`${table.publishedAt} is null`),
    index('outbox_events_streamer_idx').on(table.streamerId, table.createdAt),
    check(
      'outbox_events_lock_pair_check',
      sql`(${table.lockedAt} is null) = (${table.lockedBy} is null)`,
    ),
  ],
);

export const subscriptionDamageRules = pgTable(
  'subscription_damage_rules',
  {
    damageProfileId: uuid('damage_profile_id')
      .notNull()
      .references(() => damageProfiles.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    tier: text('tier').notNull(),
    damage: bigint('damage', { mode: 'bigint' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.damageProfileId, table.source, table.tier] }),
    check(
      'subscription_damage_rules_source_check',
      sql`${table.source} in ('subscription', 'resubscription', 'gift_subscription')`,
    ),
    check(
      'subscription_damage_rules_tier_check',
      sql`${table.tier} in ('tier1', 'tier2', 'tier3')`,
    ),
    check('subscription_damage_rules_damage_check', sql`${table.damage} >= 0`),
  ],
);

export const donationDamageBands = pgTable(
  'donation_damage_bands',
  {
    id: uuid('id').primaryKey(),
    damageProfileId: uuid('damage_profile_id')
      .notNull()
      .references(() => damageProfiles.id, { onDelete: 'cascade' }),
    currency: char('currency', { length: 3 }).notNull(),
    minimumAmountMinor: bigint('minimum_amount_minor', {
      mode: 'bigint',
    }).notNull(),
    maximumAmountMinor: bigint('maximum_amount_minor', {
      mode: 'bigint',
    }),
    damage: bigint('damage', { mode: 'bigint' }).notNull(),
    displayOrder: integer('display_order').notNull().default(0),
  },
  (table) => [
    uniqueIndex('donation_damage_bands_profile_currency_min_unique').on(
      table.damageProfileId,
      table.currency,
      table.minimumAmountMinor,
    ),
    index('donation_damage_bands_profile_order_idx').on(
      table.damageProfileId,
      table.currency,
      table.displayOrder,
    ),
    check(
      'donation_damage_bands_values_check',
      sql`${table.minimumAmountMinor} >= 0 and ${table.damage} >= 0 and (${table.maximumAmountMinor} is null or ${table.maximumAmountMinor} > ${table.minimumAmountMinor})`,
    ),
  ],
);

export const channelPointDamageRules = pgTable(
  'channel_point_damage_rules',
  {
    id: uuid('id').primaryKey(),
    damageProfileId: uuid('damage_profile_id')
      .notNull()
      .references(() => damageProfiles.id, { onDelete: 'cascade' }),
    twitchRewardId: text('twitch_reward_id'),
    cost: bigint('cost', { mode: 'bigint' }).notNull(),
    damage: bigint('damage', { mode: 'bigint' }).notNull(),
    rewardSlot: integer('reward_slot').notNull(),
    managedTitle: text('managed_title').notNull(),
    syncStatus: text('sync_status').notNull().default('pending'),
    displayOrder: integer('display_order').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('channel_point_damage_rules_profile_cost_unique').on(
      table.damageProfileId,
      table.cost,
    ),
    uniqueIndex('channel_point_damage_rules_profile_slot_unique').on(
      table.damageProfileId,
      table.rewardSlot,
    ),
    uniqueIndex('channel_point_damage_rules_reward_unique')
      .on(table.twitchRewardId)
      .where(sql`${table.twitchRewardId} is not null`),
    index('channel_point_damage_rules_profile_order_idx').on(
      table.damageProfileId,
      table.displayOrder,
    ),
    check(
      'channel_point_damage_rules_values_check',
      sql`${table.cost} > 0 and ${table.damage} >= 0`,
    ),
    check(
      'channel_point_damage_rules_slot_check',
      sql`${table.rewardSlot} >= 0 and ${table.rewardSlot} < 10`,
    ),
    check(
      'channel_point_damage_rules_sync_status_check',
      sql`${table.syncStatus} in ('pending', 'synced', 'drifted', 'missing', 'error')`,
    ),
  ],
);

export const twitchConnections = pgTable(
  'twitch_connections',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    accessTokenEncrypted: text('access_token_encrypted').notNull(),
    refreshTokenEncrypted: text('refresh_token_encrypted').notNull(),
    scopes: text('scopes').array().notNull(),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    status: text('status').notNull().default('connected'),
    grantedAt: timestamp('granted_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    lastValidatedAt: timestamp('last_validated_at', {
      withTimezone: true,
      mode: 'string',
    }),
    refreshLockedAt: timestamp('refresh_locked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    refreshLockedBy: text('refresh_locked_by'),
    lastTokenError: text('last_token_error'),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'twitch_connections_status_check',
      sql`${table.status} in ('connected', 'refresh_required', 'revoked', 'scope_missing', 'error')`,
    ),
    check(
      'twitch_connections_refresh_lock_pair_check',
      sql`(${table.refreshLockedAt} is null) = (${table.refreshLockedBy} is null)`,
    ),
  ],
);

export const twitchEventSubSubscriptions = pgTable(
  'twitch_eventsub_subscriptions',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    subscriptionType: text('subscription_type').notNull(),
    subscriptionVersion: text('subscription_version').notNull(),
    condition: jsonb('condition')
      .$type<Readonly<Record<string, string>>>()
      .notNull(),
    conditionKey: char('condition_key', { length: 64 }).notNull(),
    desired: boolean('desired').notNull().default(true),
    twitchSubscriptionId: text('twitch_subscription_id'),
    status: text('status').notNull().default('pending'),
    remoteStatus: text('remote_status'),
    attemptCount: integer('attempt_count').notNull().default(0),
    availableAt: timestamp('available_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    lockedAt: timestamp('locked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    lockedBy: text('locked_by'),
    lastError: text('last_error'),
    lastReconciledAt: timestamp('last_reconciled_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('twitch_eventsub_desired_identity_unique').on(
      table.streamerId,
      table.subscriptionType,
      table.subscriptionVersion,
      table.conditionKey,
    ),
    uniqueIndex('twitch_eventsub_remote_id_unique')
      .on(table.twitchSubscriptionId)
      .where(sql`${table.twitchSubscriptionId} is not null`),
    index('twitch_eventsub_reconciliation_idx').on(
      table.availableAt,
      table.updatedAt,
    ),
    index('twitch_eventsub_streamer_idx').on(table.streamerId, table.desired),
    check(
      'twitch_eventsub_status_check',
      sql`${table.status} in ('pending', 'verification_pending', 'enabled', 'revoked', 'authorization_required', 'retry')`,
    ),
    check(
      'twitch_eventsub_lock_pair_check',
      sql`(${table.lockedAt} is null) = (${table.lockedBy} is null)`,
    ),
  ],
);

export const donationAlertsConnections = pgTable(
  'donation_alerts_connections',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    accountId: text('account_id').unique(),
    displayName: text('display_name'),
    accessTokenEncrypted: text('access_token_encrypted'),
    refreshTokenEncrypted: text('refresh_token_encrypted'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
      mode: 'string',
    }),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
);

export const donationAlertsOAuthRequests = pgTable(
  'donation_alerts_oauth_requests',
  {
    stateHash: char('state_hash', { length: 64 }).primaryKey(),
    browserNonceHash: char('browser_nonce_hash', { length: 64 }).notNull(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    connectionVersion: bigint('connection_version', {
      mode: 'bigint',
    }).notNull(),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
  },
  (table) => [index('donation_alerts_oauth_expires_idx').on(table.expiresAt)],
);

export const oauthStates = pgTable(
  'oauth_states',
  {
    stateHash: char('state_hash', { length: 64 }).primaryKey(),
    browserNonceHash: char('browser_nonce_hash', { length: 64 }).notNull(),
    provider: text('provider').notNull().default('twitch'),
    action: text('action').notNull().default('login'),
    streamerId: uuid('streamer_id').references(() => streamers.id, {
      onDelete: 'cascade',
    }),
    codeVerifier: text('code_verifier'),
    returnTo: text('return_to').notNull(),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('oauth_states_expires_idx').on(table.expiresAt),
    check(
      'oauth_states_provider_check',
      sql`${table.provider} in ('google', 'vk', 'twitch')`,
    ),
    check(
      'oauth_states_action_check',
      sql`${table.action} in ('login', 'link')`,
    ),
  ],
);

export const dashboardSessions = pgTable(
  'dashboard_sessions',
  {
    sessionHash: char('session_hash', { length: 64 }).primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    lastSeenAt: timestamp('last_seen_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'string',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('dashboard_sessions_streamer_idx').on(table.streamerId),
    index('dashboard_sessions_expires_idx').on(table.expiresAt),
  ],
);

export const overlayAccessKeys = pgTable(
  'overlay_access_keys',
  {
    id: uuid('id').primaryKey(),
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    status: text('status').notNull().default('active'),
    lastUsedAt: timestamp('last_used_at', {
      withTimezone: true,
      mode: 'string',
    }),
    revokedAt: timestamp('revoked_at', {
      withTimezone: true,
      mode: 'string',
    }),
    rotatedAt: timestamp('rotated_at', {
      withTimezone: true,
      mode: 'string',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('overlay_access_keys_token_hash_unique').on(table.tokenHash),
    uniqueIndex('overlay_access_keys_one_active_kind_unique')
      .on(table.streamerId, table.kind)
      .where(sql`${table.status} = 'active'`),
    index('overlay_access_keys_streamer_idx').on(table.streamerId, table.kind),
    check(
      'overlay_access_keys_kind_check',
      sql`${table.kind} in ('boss-bar', 'leaderboard', 'alerts')`,
    ),
    check(
      'overlay_access_keys_status_check',
      sql`${table.status} in ('active', 'revoked', 'rotated')`,
    ),
  ],
);

export type StoredModerationFilters = Readonly<{
  contentPolicy?: StoredContentPolicy;
  schemaVersion: 1;
  profanityEnabled: boolean;
  removeLinks: boolean;
  replacementWords: readonly string[];
  blockedWords?: readonly string[];
}>;

export const streamerModerators = pgTable(
  'streamer_moderators',
  {
    streamerId: uuid('streamer_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    moderatorId: uuid('moderator_id')
      .notNull()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    grantedAt: timestamp('granted_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
  },
  (table) => [
    primaryKey({ columns: [table.streamerId, table.moderatorId] }),
    check(
      'moderator_not_owner',
      sql`${table.streamerId} <> ${table.moderatorId}`,
    ),
  ],
);

export const hiddenDonorMessages = pgTable('hidden_donor_messages', {
  transactionId: uuid('transaction_id')
    .primaryKey()
    .references(() => paymentTransactions.id, { onDelete: 'cascade' }),
  streamerId: uuid('streamer_id')
    .notNull()
    .references(() => streamers.id, { onDelete: 'cascade' }),
  actorId: uuid('actor_id')
    .notNull()
    .references(() => streamers.id),
  hiddenAt: timestamp('hidden_at', {
    withTimezone: true,
    mode: 'string',
  }).notNull(),
});

export const streamerModerationSettings = pgTable(
  'streamer_moderation_settings',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    document: jsonb('document').$type<StoredModerationFilters>().notNull(),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    check('streamer_moderation_version_check', sql`${table.version} > 0`),
  ],
);

export const alertWidgetSettings = pgTable(
  'alert_widget_settings',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    document: jsonb('document').$type<StoredAlertWidgetDocument>().notNull(),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    check('alert_widget_settings_version_check', sql`${table.version} > 0`),
  ],
);

export const leaderboardWidgetSettings = pgTable(
  'leaderboard_widget_settings',
  {
    streamerId: uuid('streamer_id')
      .primaryKey()
      .references(() => streamers.id, { onDelete: 'cascade' }),
    document: jsonb('document')
      .$type<StoredLeaderboardWidgetDocument>()
      .notNull(),
    version: bigint('version', { mode: 'bigint' })
      .notNull()
      .default(sql`1`),
    ...timestamps,
  },
  (table) => [
    check(
      'leaderboard_widget_settings_version_check',
      sql`${table.version} > 0`,
    ),
  ],
);
