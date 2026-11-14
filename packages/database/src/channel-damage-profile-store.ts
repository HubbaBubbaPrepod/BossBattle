import { randomUUID } from 'node:crypto';
import {
  validateDamageRules,
  type DonationDamageBand,
  type TierDamageRules,
} from '@boss-battle/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  channelPointDamageRules,
  damageProfiles,
  donationDamageBands,
  streamerDamageProfiles,
  streamers,
  subscriptionDamageRules,
  battles,
  outboxEvents,
} from './schema.js';

export type ChannelDamageProfileInput = Readonly<{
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

export type ChannelDamageProfile = ChannelDamageProfileInput &
  Readonly<{
    id: string;
    streamerId: string;
    version: bigint;
    createdAt: string;
    updatedAt: string;
  }>;

export class ChannelDamageProfileVersionConflictError extends Error {
  public constructor(public readonly currentVersion: bigint | null) {
    super(
      'Channel damage profile version does not match the expected version.',
    );
    this.name = 'ChannelDamageProfileVersionConflictError';
  }
}

export class ChannelDamageProfileStore {
  public constructor(private readonly db: Database) {}

  public get(streamerId: string): Promise<ChannelDamageProfile | undefined> {
    return readProfile(this.db, streamerId);
  }

  public async save(input: {
    streamerId: string;
    profile: ChannelDamageProfileInput;
    expectedVersion: bigint | null;
    now: string;
  }): Promise<ChannelDamageProfile> {
    validateProfile(input.profile);
    return this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select({ id: streamers.id })
        .from(streamers)
        .where(eq(streamers.id, input.streamerId))
        .for('key share');
      if (streamer === undefined) throw new Error('Streamer was not found.');

      const [binding] = await transaction
        .select()
        .from(streamerDamageProfiles)
        .where(eq(streamerDamageProfiles.streamerId, input.streamerId))
        .for('update');

      if (binding === undefined) {
        if (input.expectedVersion !== null) {
          throw new ChannelDamageProfileVersionConflictError(null);
        }
        const damageProfileId = randomUUID();
        await transaction.insert(damageProfiles).values({
          id: damageProfileId,
          streamerId: input.streamerId,
          name: input.profile.name.trim(),
          defaultCurrency: normalizeCurrency(input.profile.defaultCurrency),
          followDamage: input.profile.followDamage,
          createdAt: input.now,
          updatedAt: input.now,
        });
        await replaceRules(transaction, damageProfileId, input.profile);
        await transaction.insert(streamerDamageProfiles).values({
          streamerId: input.streamerId,
          damageProfileId,
          version: 1n,
          createdAt: input.now,
          updatedAt: input.now,
        });
      } else {
        if (input.expectedVersion !== binding.version) {
          throw new ChannelDamageProfileVersionConflictError(binding.version);
        }
        const [profile] = await transaction
          .select()
          .from(damageProfiles)
          .where(eq(damageProfiles.id, binding.damageProfileId))
          .for('update');
        if (profile === undefined || profile.streamerId !== input.streamerId) {
          throw new Error('Bound channel damage profile was not found.');
        }
        await transaction
          .update(damageProfiles)
          .set({
            name: input.profile.name.trim(),
            defaultCurrency: normalizeCurrency(input.profile.defaultCurrency),
            followDamage: input.profile.followDamage,
            status: 'enabled',
            revision: profile.revision + 1,
            version: profile.version + 1n,
            updatedAt: input.now,
          })
          .where(eq(damageProfiles.id, profile.id));
        await replaceRules(transaction, profile.id, input.profile);
        await transaction
          .update(streamerDamageProfiles)
          .set({
            version: binding.version + 1n,
            updatedAt: input.now,
          })
          .where(eq(streamerDamageProfiles.streamerId, input.streamerId));
      }

      const saved = await readProfile(transaction, input.streamerId);
      if (saved === undefined) {
        throw new Error('Channel damage profile was not saved.');
      }
      // Future quotes use the newly saved currency tables; existing quotes retain
      // their frozen expected damage. Do not touch HP or synchronized Twitch tiers.
      const active = await transaction
        .select()
        .from(battles)
        .where(
          and(
            eq(battles.streamerId, input.streamerId),
            inArray(battles.status, ['preparing', 'active']),
          ),
        )
        .for('update');
      for (const battle of active) {
        await transaction
          .update(battles)
          .set({
            damageRulesSnapshot: {
              ...battle.damageRulesSnapshot,
              donationBands: saved.donationBands.map((band) => ({
                currency: band.currency,
                minimumAmountMinor: band.minimumAmountMinor.toString(),
                ...(band.maximumAmountMinor === undefined
                  ? {}
                  : { maximumAmountMinor: band.maximumAmountMinor.toString() }),
                damage: band.damage.toString(),
              })),
            },
          })
          .where(eq(battles.id, battle.id));
        await transaction
          .insert(outboxEvents)
          .values({
            id: randomUUID(),
            streamerId: input.streamerId,
            aggregateType: 'donation_rules',
            aggregateId: randomUUID(),
            aggregateVersion: 1n,
            eventType: 'overlay.settings.updated.v1',
            schemaVersion: 1,
            payload: { kind: 'boss-bar' },
            createdAt: input.now,
          });
      }
      return saved;
    });
  }
}

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
type Queryable = Database | Transaction;

async function readProfile(
  queryable: Queryable,
  streamerId: string,
): Promise<ChannelDamageProfile | undefined> {
  const [profile] = await queryable
    .select({
      id: damageProfiles.id,
      streamerId: damageProfiles.streamerId,
      name: damageProfiles.name,
      defaultCurrency: damageProfiles.defaultCurrency,
      followDamage: damageProfiles.followDamage,
      status: damageProfiles.status,
      version: streamerDamageProfiles.version,
      createdAt: streamerDamageProfiles.createdAt,
      updatedAt: streamerDamageProfiles.updatedAt,
    })
    .from(streamerDamageProfiles)
    .innerJoin(
      damageProfiles,
      eq(damageProfiles.id, streamerDamageProfiles.damageProfileId),
    )
    .where(eq(streamerDamageProfiles.streamerId, streamerId));
  if (profile === undefined) return undefined;
  if (profile.status !== 'enabled' || profile.streamerId !== streamerId) {
    throw new Error('Bound channel damage profile is invalid.');
  }

  const [bands, rewards, subscriptionRules] = await Promise.all([
    queryable
      .select()
      .from(donationDamageBands)
      .where(eq(donationDamageBands.damageProfileId, profile.id))
      .orderBy(
        asc(donationDamageBands.currency),
        asc(donationDamageBands.displayOrder),
      ),
    queryable
      .select()
      .from(channelPointDamageRules)
      .where(eq(channelPointDamageRules.damageProfileId, profile.id))
      .orderBy(asc(channelPointDamageRules.displayOrder)),
    queryable
      .select()
      .from(subscriptionDamageRules)
      .where(eq(subscriptionDamageRules.damageProfileId, profile.id)),
  ]);
  const emptyTiers = (): {
    tier1: bigint;
    tier2: bigint;
    tier3: bigint;
  } => ({
    tier1: 0n,
    tier2: 0n,
    tier3: 0n,
  });
  const bySource = {
    subscription: emptyTiers(),
    resubscription: emptyTiers(),
    gift_subscription: emptyTiers(),
  };
  for (const rule of subscriptionRules) {
    if (!isSubscriptionSource(rule.source) || !isTier(rule.tier)) {
      throw new Error('Stored subscription damage rule is invalid.');
    }
    bySource[rule.source][rule.tier] = rule.damage;
  }
  return {
    id: profile.id,
    streamerId,
    name: profile.name,
    defaultCurrency: profile.defaultCurrency,
    followDamage: profile.followDamage,
    donationBands: bands.map((band) => ({
      currency: band.currency,
      minimumAmountMinor: band.minimumAmountMinor,
      ...(band.maximumAmountMinor === null
        ? {}
        : { maximumAmountMinor: band.maximumAmountMinor }),
      damage: band.damage,
    })),
    channelPointTiers: rewards.map((reward) => ({
      cost: reward.cost,
      damage: reward.damage,
      managedTitle: reward.managedTitle,
    })),
    subscriptionDamageByTier: bySource.subscription,
    resubscriptionDamageByTier: bySource.resubscription,
    giftSubscriptionDamageByTier: bySource.gift_subscription,
    version: profile.version,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

async function replaceRules(
  transaction: Transaction,
  damageProfileId: string,
  profile: ChannelDamageProfileInput,
): Promise<void> {
  await transaction
    .delete(subscriptionDamageRules)
    .where(eq(subscriptionDamageRules.damageProfileId, damageProfileId));
  await transaction
    .delete(channelPointDamageRules)
    .where(eq(channelPointDamageRules.damageProfileId, damageProfileId));
  await transaction
    .delete(donationDamageBands)
    .where(eq(donationDamageBands.damageProfileId, damageProfileId));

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
        managedTitle: tier.managedTitle.trim(),
        displayOrder: index,
      })),
    );
  }
  await transaction
    .insert(subscriptionDamageRules)
    .values(subscriptionRows(damageProfileId, profile));
}

function subscriptionRows(
  damageProfileId: string,
  profile: ChannelDamageProfileInput,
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

function validateProfile(profile: ChannelDamageProfileInput): void {
  if (profile.name.trim().length < 1 || profile.name.trim().length > 80) {
    throw new RangeError('Damage profile name must contain 1-80 characters.');
  }
  normalizeCurrency(profile.defaultCurrency);
  if (profile.channelPointTiers.length > 10) {
    throw new RangeError(
      'A damage profile may contain at most 10 Channel Points tiers.',
    );
  }
  const titles = new Set<string>();
  for (const tier of profile.channelPointTiers) {
    const title = tier.managedTitle.trim();
    if (title.length < 1 || title.length > 45) {
      throw new RangeError(
        'A managed Twitch reward title must contain 1-45 characters.',
      );
    }
    const normalized = title.toLocaleLowerCase();
    if (titles.has(normalized)) {
      throw new RangeError('Managed Twitch reward titles must be unique.');
    }
    titles.add(normalized);
  }
  const issues = validateDamageRules({
    donationBands: profile.donationBands,
    channelPointRewards: profile.channelPointTiers.map((tier, index) => ({
      twitchRewardId: `pending-${index}`,
      cost: tier.cost,
      damage: tier.damage,
    })),
    followDamage: profile.followDamage,
    subscriptionDamageByTier: profile.subscriptionDamageByTier,
    resubscriptionDamageByTier: profile.resubscriptionDamageByTier,
    giftSubscriptionDamageByTier: profile.giftSubscriptionDamageByTier,
  });
  const errors = issues.filter((issue) => issue.severity === 'error');
  if (errors.length > 0) {
    throw new TypeError(
      `Damage profile is invalid: ${errors.map((issue) => issue.code).join(', ')}.`,
    );
  }
}

function normalizeCurrency(value: string): string {
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new TypeError('defaultCurrency must be a three-letter ISO code.');
  }
  return currency;
}

function isSubscriptionSource(
  value: string,
): value is 'subscription' | 'resubscription' | 'gift_subscription' {
  return (
    value === 'subscription' ||
    value === 'resubscription' ||
    value === 'gift_subscription'
  );
}

function isTier(value: string): value is keyof TierDamageRules {
  return value === 'tier1' || value === 'tier2' || value === 'tier3';
}
