import { randomUUID } from 'node:crypto';
import {
  validateDamageRules,
  type DonationDamageBand,
  type ProgressionPolicy,
  type TierDamageRules,
} from '@boss-battle/domain';
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';
import type { Database } from './client.js';
import type { StoredBossAppearance } from './schema.js';
import {
  bossProgress,
  bossBarTemplates,
  bossTemplates,
  channelPointDamageRules,
  damageProfiles,
  donationDamageBands,
  streamers,
  subscriptionDamageRules,
  streamerDamageProfiles,
} from './schema.js';
import { storeProgressionPolicy } from './serialization.js';
import { refreshBossPresentation } from './boss-presentation.js';

export type UpsertStreamerCommand = Readonly<{
  twitchBroadcasterId: string;
  twitchLogin: string;
  twitchDisplayName: string;
  twitchAvatarUrl?: string;
  publicSlug: string;
}>;

export type CreateBossCommand = Readonly<{
  bossTemplateId?: string;
  damageProfileId?: string;
  streamerId: string;
  name: string;
  description?: string;
  baseMaximumHp: bigint;
  progressionPolicy: ProgressionPolicy;
  appearance?: StoredBossAppearance;
  bossBarTemplateId?: string;
  damageProfile?: Readonly<{
    name: string;
    defaultCurrency: string;
    followDamage: bigint;
    donationBands: readonly DonationDamageBand[];
    channelPointTiers: readonly Readonly<{
      cost: bigint;
      damage: bigint;
      managedTitle: string;
    }>[];
    subscriptionDamageByTier: TierDamageRules;
    resubscriptionDamageByTier: TierDamageRules;
    giftSubscriptionDamageByTier: TierDamageRules;
  }>;
}>;

export type CreatedBoss = Readonly<{
  id: string;
  streamerId: string;
  name: string;
  baseMaximumHp: bigint;
  damageProfileId: string;
  bossBarTemplateId?: string;
  currentLevel: number;
  version: bigint;
}>;

export type BossSummary = Readonly<{
  id: string;
  name: string;
  status: string;
  baseMaximumHp: bigint;
  damageProfileId: string;
  bossBarTemplateId: string | null;
  currentLevel: number;
  defeatedCount: number;
  version: bigint;
  appearance?: StoredBossAppearance;
}>;

export type BossDetail = BossSummary &
  Readonly<{
    description: string;
    progressionPolicy: ReturnType<typeof storeProgressionPolicy>;
    appearance: StoredBossAppearance;
  }>;

export class BossVersionConflictError extends Error {
  public constructor(public readonly currentVersion: bigint) {
    super('Boss version does not match the expected version.');
    this.name = 'BossVersionConflictError';
  }
}

export class BossNotFoundError extends Error {
  public constructor() {
    super('Boss was not found.');
    this.name = 'BossNotFoundError';
  }
}

export class BossQueueStateError extends Error {
  public constructor() {
    super('Archived bosses cannot be changed in the queue.');
    this.name = 'BossQueueStateError';
  }
}

export type BossQueueAction = 'move_up' | 'move_down' | 'enable' | 'disable';

export class BossStore {
  public constructor(private readonly db: Database) {}

  public async upsertStreamer(command: UpsertStreamerCommand): Promise<string> {
    const proposedId = randomUUID();
    const [streamer] = await this.db
      .insert(streamers)
      .values({
        id: proposedId,
        displayName: command.twitchDisplayName,
        twitchBroadcasterId: command.twitchBroadcasterId,
        twitchLogin: command.twitchLogin,
        twitchDisplayName: command.twitchDisplayName,
        twitchAvatarUrl: command.twitchAvatarUrl,
        publicSlug: command.publicSlug,
      })
      .onConflictDoUpdate({
        target: streamers.twitchBroadcasterId,
        set: {
          displayName: command.twitchDisplayName,
          twitchLogin: command.twitchLogin,
          twitchDisplayName: command.twitchDisplayName,
          twitchAvatarUrl: command.twitchAvatarUrl,
        },
      })
      .returning({ id: streamers.id });

    if (streamer === undefined) {
      throw new Error('Streamer could not be saved.');
    }
    return streamer.id;
  }

  public async listBosses(streamerId: string): Promise<readonly BossSummary[]> {
    return this.db
      .select({
        id: bossTemplates.id,
        name: bossTemplates.name,
        appearance: bossTemplates.appearance,
        status: bossTemplates.status,
        baseMaximumHp: bossTemplates.baseMaximumHp,
        damageProfileId: bossTemplates.damageProfileId,
        bossBarTemplateId: bossTemplates.bossBarTemplateId,
        currentLevel: bossProgress.currentLevel,
        defeatedCount: bossProgress.defeatedCount,
        version: bossTemplates.version,
      })
      .from(bossTemplates)
      .innerJoin(
        bossProgress,
        eq(bossProgress.bossTemplateId, bossTemplates.id),
      )
      .where(eq(bossTemplates.streamerId, streamerId))
      .orderBy(
        asc(bossTemplates.displayOrder),
        asc(bossTemplates.createdAt),
        asc(bossTemplates.id),
      );
  }

  public async getBoss(
    streamerId: string,
    bossTemplateId: string,
  ): Promise<BossDetail | undefined> {
    const [row] = await this.db
      .select({
        id: bossTemplates.id,
        name: bossTemplates.name,
        description: bossTemplates.description,
        status: bossTemplates.status,
        baseMaximumHp: bossTemplates.baseMaximumHp,
        progressionPolicy: bossTemplates.progressionPolicy,
        appearance: bossTemplates.appearance,
        damageProfileId: bossTemplates.damageProfileId,
        bossBarTemplateId: bossTemplates.bossBarTemplateId,
        currentLevel: bossProgress.currentLevel,
        defeatedCount: bossProgress.defeatedCount,
        version: bossTemplates.version,
      })
      .from(bossTemplates)
      .innerJoin(
        bossProgress,
        eq(bossProgress.bossTemplateId, bossTemplates.id),
      )
      .where(
        and(
          eq(bossTemplates.streamerId, streamerId),
          eq(bossTemplates.id, bossTemplateId),
        ),
      );
    return row === undefined
      ? undefined
      : { ...row, description: row.description ?? '' };
  }

  public async updateBoss(input: {
    streamerId: string;
    bossTemplateId: string;
    expectedVersion: bigint;
    name: string;
    description: string;
    baseMaximumHp: bigint;
    progressionPolicy: ProgressionPolicy;
    appearance?: StoredBossAppearance;
    updatedAt: string;
  }): Promise<BossDetail> {
    assertNonEmpty(input.name, 'name');
    if (input.baseMaximumHp <= 0n) {
      throw new RangeError('baseMaximumHp must be positive.');
    }
    await this.db.transaction(async (transaction) => {
      const [boss] = await transaction
        .select({ version: bossTemplates.version })
        .from(bossTemplates)
        .where(
          and(
            eq(bossTemplates.id, input.bossTemplateId),
            eq(bossTemplates.streamerId, input.streamerId),
          ),
        )
        .for('update');
      if (boss === undefined) throw new BossNotFoundError();
      if (boss.version !== input.expectedVersion) {
        throw new BossVersionConflictError(boss.version);
      }
      await transaction
        .update(bossTemplates)
        .set({
          name: input.name,
          description: input.description,
          baseMaximumHp: input.baseMaximumHp,
          progressionPolicy: storeProgressionPolicy(input.progressionPolicy),
          ...(input.appearance === undefined
            ? {}
            : { appearance: input.appearance }),
          version: boss.version + 1n,
          updatedAt: input.updatedAt,
        })
        .where(eq(bossTemplates.id, input.bossTemplateId));
      await refreshBossPresentation(transaction, {
        streamerId: input.streamerId,
        bossTemplateId: input.bossTemplateId,
        now: input.updatedAt,
      });
    });
    const updated = await this.getBoss(input.streamerId, input.bossTemplateId);
    if (updated === undefined) throw new BossNotFoundError();
    return updated;
  }

  public async updateQueue(input: {
    streamerId: string;
    bossTemplateId: string;
    expectedVersion: bigint;
    action: BossQueueAction;
    updatedAt: string;
  }): Promise<readonly BossSummary[]> {
    await this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, input.streamerId))
        .for('update');
      if (streamer === undefined) throw new BossNotFoundError();

      const rows = await transaction
        .select({
          id: bossTemplates.id,
          status: bossTemplates.status,
          version: bossTemplates.version,
          displayOrder: bossTemplates.displayOrder,
        })
        .from(bossTemplates)
        .where(eq(bossTemplates.streamerId, input.streamerId))
        .orderBy(
          asc(bossTemplates.displayOrder),
          asc(bossTemplates.createdAt),
          asc(bossTemplates.id),
        )
        .for('update');
      const target = rows.find((row) => row.id === input.bossTemplateId);
      if (target === undefined) throw new BossNotFoundError();
      if (target.version !== input.expectedVersion) {
        throw new BossVersionConflictError(target.version);
      }
      if (target.status === 'archived') throw new BossQueueStateError();

      if (input.action === 'enable' || input.action === 'disable') {
        const status = input.action === 'enable' ? 'enabled' : 'disabled';
        if (target.status === status) return;
        await transaction
          .update(bossTemplates)
          .set({
            status,
            version: target.version + 1n,
            updatedAt: input.updatedAt,
          })
          .where(eq(bossTemplates.id, target.id));
        return;
      }

      const queue = rows.filter((row) => row.status !== 'archived');
      const currentIndex = queue.findIndex((row) => row.id === target.id);
      const nextIndex = currentIndex + (input.action === 'move_up' ? -1 : 1);
      if (nextIndex < 0 || nextIndex >= queue.length) return;
      const [moved] = queue.splice(currentIndex, 1);
      if (moved === undefined) return;
      queue.splice(nextIndex, 0, moved);
      for (const [index, row] of queue.entries()) {
        if (row.displayOrder === index) continue;
        await transaction
          .update(bossTemplates)
          .set({
            displayOrder: index,
            version: row.version + 1n,
            updatedAt: input.updatedAt,
          })
          .where(eq(bossTemplates.id, row.id));
      }
    });
    return this.listBosses(input.streamerId);
  }

  public async createBoss(command: CreateBossCommand): Promise<CreatedBoss> {
    assertNonEmpty(command.name, 'name');
    if (command.baseMaximumHp <= 0n) {
      throw new RangeError('baseMaximumHp must be positive.');
    }
    if (
      command.damageProfile !== undefined &&
      command.damageProfile.channelPointTiers.length > 10
    ) {
      throw new RangeError(
        'A damage profile may contain at most 10 Channel Points tiers.',
      );
    }
    const rewardTitles = new Set<string>();
    for (const tier of command.damageProfile?.channelPointTiers ?? []) {
      if (tier.managedTitle.length < 1 || tier.managedTitle.length > 45) {
        throw new RangeError(
          'A managed Twitch reward title must contain 1-45 characters.',
        );
      }
      const normalizedTitle = tier.managedTitle.trim().toLocaleLowerCase();
      if (rewardTitles.has(normalizedTitle)) {
        throw new RangeError('Managed Twitch reward titles must be unique.');
      }
      rewardTitles.add(normalizedTitle);
    }

    const validationIssues = command.damageProfile
      ? validateDamageRules({
          donationBands: command.damageProfile.donationBands,
          channelPointRewards: command.damageProfile.channelPointTiers.map(
            (tier, index) => ({
              twitchRewardId: `pending-${index}`,
              cost: tier.cost,
              damage: tier.damage,
            }),
          ),
          followDamage: command.damageProfile.followDamage,
          subscriptionDamageByTier:
            command.damageProfile.subscriptionDamageByTier,
          resubscriptionDamageByTier:
            command.damageProfile.resubscriptionDamageByTier,
          giftSubscriptionDamageByTier:
            command.damageProfile.giftSubscriptionDamageByTier,
        })
      : [];
    const errors = validationIssues.filter(
      (issue) => issue.severity === 'error',
    );
    if (errors.length > 0) {
      throw new TypeError(
        `Damage profile is invalid: ${errors.map((issue) => issue.code).join(', ')}.`,
      );
    }

    return this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, command.streamerId))
        .for('update');
      if (streamer === undefined) {
        throw new Error('Streamer was not found.');
      }

      const bossTemplateId = command.bossTemplateId ?? randomUUID();
      const [lastBoss] = await transaction
        .select({ displayOrder: bossTemplates.displayOrder })
        .from(bossTemplates)
        .where(eq(bossTemplates.streamerId, command.streamerId))
        .orderBy(desc(bossTemplates.displayOrder))
        .limit(1);
      const displayOrder = (lastBoss?.displayOrder ?? -1) + 1;
      const [binding] = await transaction
        .select({ damageProfileId: streamerDamageProfiles.damageProfileId })
        .from(streamerDamageProfiles)
        .where(eq(streamerDamageProfiles.streamerId, command.streamerId))
        .for('key share');
      const damageProfileId =
        binding?.damageProfileId ?? command.damageProfileId ?? randomUUID();

      if (command.bossBarTemplateId !== undefined) {
        const [barTemplate] = await transaction
          .select({ id: bossBarTemplates.id })
          .from(bossBarTemplates)
          .where(
            and(
              eq(bossBarTemplates.id, command.bossBarTemplateId),
              eq(bossBarTemplates.streamerId, command.streamerId),
              eq(bossBarTemplates.status, 'active'),
              isNotNull(bossBarTemplates.publishedRevision),
            ),
          )
          .for('key share');
        if (barTemplate === undefined) {
          throw new Error(
            'Published boss bar template owned by the streamer was not found.',
          );
        }
      }

      if (binding === undefined) {
        const profile = command.damageProfile;
        if (profile === undefined) {
          throw new Error('Channel damage profile was not configured.');
        }
        assertNonEmpty(profile.name, 'damageProfile.name');
        await transaction.insert(damageProfiles).values({
          id: damageProfileId,
          streamerId: command.streamerId,
          name: profile.name,
          defaultCurrency: normalizeCurrency(profile.defaultCurrency),
          followDamage: profile.followDamage,
        });

        if (profile.donationBands.length > 0) {
          await transaction.insert(donationDamageBands).values(
            profile.donationBands.map((band, index) => ({
              id: randomUUID(),
              damageProfileId,
              currency: normalizeCurrency(band.currency),
              minimumAmountMinor: band.minimumAmountMinor,
              maximumAmountMinor: band.maximumAmountMinor,
              damage: band.damage,
              displayOrder: index,
            })),
          );
        }

        if (profile.channelPointTiers.length > 0) {
          await transaction.insert(channelPointDamageRules).values(
            profile.channelPointTiers.map((tier, index) => ({
              id: randomUUID(),
              damageProfileId,
              cost: tier.cost,
              damage: tier.damage,
              rewardSlot: index,
              managedTitle: tier.managedTitle,
              displayOrder: index,
            })),
          );
        }

        await transaction
          .insert(subscriptionDamageRules)
          .values(subscriptionRows(profile, damageProfileId));
        await transaction.insert(streamerDamageProfiles).values({
          streamerId: command.streamerId,
          damageProfileId,
        });
      }

      await transaction.insert(bossTemplates).values({
        id: bossTemplateId,
        streamerId: command.streamerId,
        displayOrder,
        name: command.name,
        description: command.description,
        baseMaximumHp: command.baseMaximumHp,
        progressionPolicy: storeProgressionPolicy(command.progressionPolicy),
        appearance: command.appearance,
        damageProfileId,
        bossBarTemplateId: command.bossBarTemplateId,
      });
      await transaction.insert(bossProgress).values({ bossTemplateId });

      return {
        id: bossTemplateId,
        streamerId: command.streamerId,
        name: command.name,
        baseMaximumHp: command.baseMaximumHp,
        damageProfileId,
        ...(command.bossBarTemplateId === undefined
          ? {}
          : { bossBarTemplateId: command.bossBarTemplateId }),
        currentLevel: 1,
        version: 1n,
      };
    });
  }

  public async assignBossBarTemplate(input: {
    streamerId: string;
    bossTemplateId: string;
    bossBarTemplateId: string | null;
    expectedVersion: bigint;
    updatedAt: string;
  }): Promise<BossSummary> {
    return this.db.transaction(async (transaction) => {
      const [boss] = await transaction
        .select()
        .from(bossTemplates)
        .where(
          and(
            eq(bossTemplates.id, input.bossTemplateId),
            eq(bossTemplates.streamerId, input.streamerId),
          ),
        )
        .for('update');
      if (boss === undefined) throw new BossNotFoundError();
      if (boss.version !== input.expectedVersion) {
        throw new BossVersionConflictError(boss.version);
      }

      if (input.bossBarTemplateId !== null) {
        const [barTemplate] = await transaction
          .select({ id: bossBarTemplates.id })
          .from(bossBarTemplates)
          .where(
            and(
              eq(bossBarTemplates.id, input.bossBarTemplateId),
              eq(bossBarTemplates.streamerId, input.streamerId),
              eq(bossBarTemplates.status, 'active'),
              isNotNull(bossBarTemplates.publishedRevision),
            ),
          )
          .for('key share');
        if (barTemplate === undefined) {
          throw new Error(
            'Published boss bar template owned by the streamer was not found.',
          );
        }
      }

      await transaction
        .update(bossTemplates)
        .set({
          bossBarTemplateId: input.bossBarTemplateId,
          version: input.expectedVersion + 1n,
          updatedAt: input.updatedAt,
        })
        .where(eq(bossTemplates.id, input.bossTemplateId));

      const [progress] = await transaction
        .select()
        .from(bossProgress)
        .where(eq(bossProgress.bossTemplateId, input.bossTemplateId));
      await refreshBossPresentation(transaction, {
        streamerId: input.streamerId,
        bossTemplateId: input.bossTemplateId,
        now: input.updatedAt,
      });
      if (progress === undefined) throw new Error('Boss progress is missing.');
      return {
        id: boss.id,
        name: boss.name,
        status: boss.status,
        baseMaximumHp: boss.baseMaximumHp,
        damageProfileId: boss.damageProfileId,
        bossBarTemplateId: input.bossBarTemplateId,
        currentLevel: progress.currentLevel,
        defeatedCount: progress.defeatedCount,
        version: input.expectedVersion + 1n,
      };
    });
  }
}

function subscriptionRows(
  profile: NonNullable<CreateBossCommand['damageProfile']>,
  damageProfileId: string,
) {
  const sources = [
    ['subscription', profile.subscriptionDamageByTier],
    ['resubscription', profile.resubscriptionDamageByTier],
    ['gift_subscription', profile.giftSubscriptionDamageByTier],
  ] as const;
  return sources.flatMap(([source, rules]) =>
    (['tier1', 'tier2', 'tier3'] as const).map((tier) => ({
      damageProfileId,
      source,
      tier,
      damage: rules[tier],
    })),
  );
}

function normalizeCurrency(value: string): string {
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new TypeError('defaultCurrency must be a three-letter ISO code.');
  }
  return currency;
}

function assertNonEmpty(value: string, name: string): void {
  if (value.trim().length === 0) {
    throw new TypeError(`${name} must not be empty.`);
  }
}
