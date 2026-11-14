import type { BattleDamageRules, ProgressionPolicy } from '@boss-battle/domain';

type StoredGrowthPolicyBase = {
  roundingStep?: string;
  maximumHp?: string;
};

export type StoredProgressionPolicy =
  | (StoredGrowthPolicyBase & {
      kind: 'linear';
      growthBasisPoints: number;
    })
  | (StoredGrowthPolicyBase & {
      kind: 'exponential';
      growthBasisPoints: number;
    })
  | (StoredGrowthPolicyBase & {
      kind: 'manual_table';
      maximumHpByLevel: readonly string[];
    });

export type StoredBattleDamageRules = Readonly<{
  donationBands: readonly Readonly<{
    currency: string;
    minimumAmountMinor: string;
    maximumAmountMinor?: string;
    damage: string;
  }>[];
  channelPointRewards: readonly Readonly<{
    twitchRewardId: string;
    cost: string;
    damage: string;
    title?: string;
    rewardSlot?: number;
  }>[];
  followDamage: string;
  subscriptionDamageByTier: StoredTierDamageRules;
  resubscriptionDamageByTier: StoredTierDamageRules;
  giftSubscriptionDamageByTier: StoredTierDamageRules;
}>;

type StoredTierDamageRules = Readonly<{
  tier1: string;
  tier2: string;
  tier3: string;
}>;

export function storeBattleDamageRules(
  rules: BattleDamageRules,
): StoredBattleDamageRules {
  return {
    donationBands: rules.donationBands.map((band) => ({
      currency: band.currency,
      minimumAmountMinor: band.minimumAmountMinor.toString(),
      ...(band.maximumAmountMinor === undefined
        ? {}
        : { maximumAmountMinor: band.maximumAmountMinor.toString() }),
      damage: band.damage.toString(),
    })),
    channelPointRewards: rules.channelPointRewards.map((rule) => ({
      twitchRewardId: rule.twitchRewardId,
      cost: rule.cost.toString(),
      damage: rule.damage.toString(),
    })),
    followDamage: rules.followDamage.toString(),
    subscriptionDamageByTier: storeTierRules(rules.subscriptionDamageByTier),
    resubscriptionDamageByTier: storeTierRules(
      rules.resubscriptionDamageByTier,
    ),
    giftSubscriptionDamageByTier: storeTierRules(
      rules.giftSubscriptionDamageByTier,
    ),
  };
}

export function restoreBattleDamageRules(
  rules: StoredBattleDamageRules,
): BattleDamageRules {
  return {
    donationBands: rules.donationBands.map((band) => ({
      currency: band.currency,
      minimumAmountMinor: BigInt(band.minimumAmountMinor),
      ...(band.maximumAmountMinor === undefined
        ? {}
        : { maximumAmountMinor: BigInt(band.maximumAmountMinor) }),
      damage: BigInt(band.damage),
    })),
    channelPointRewards: rules.channelPointRewards.map((rule) => ({
      twitchRewardId: rule.twitchRewardId,
      cost: BigInt(rule.cost),
      damage: BigInt(rule.damage),
    })),
    followDamage: BigInt(rules.followDamage),
    subscriptionDamageByTier: restoreTierRules(rules.subscriptionDamageByTier),
    resubscriptionDamageByTier: restoreTierRules(
      rules.resubscriptionDamageByTier,
    ),
    giftSubscriptionDamageByTier: restoreTierRules(
      rules.giftSubscriptionDamageByTier,
    ),
  };
}

export function storeProgressionPolicy(
  policy: ProgressionPolicy,
): StoredProgressionPolicy {
  const common = {
    ...(policy.roundingStep === undefined
      ? {}
      : { roundingStep: policy.roundingStep.toString() }),
    ...(policy.maximumHp === undefined
      ? {}
      : { maximumHp: policy.maximumHp.toString() }),
  };

  switch (policy.kind) {
    case 'linear':
    case 'exponential':
      return {
        ...common,
        kind: policy.kind,
        growthBasisPoints: policy.growthBasisPoints,
      };

    case 'manual_table':
      return {
        ...common,
        kind: policy.kind,
        maximumHpByLevel: policy.maximumHpByLevel.map((value) =>
          value.toString(),
        ),
      };

    default:
      return assertNever(policy);
  }
}

export function restoreProgressionPolicy(
  policy: StoredProgressionPolicy,
): ProgressionPolicy {
  const common = {
    ...(policy.roundingStep === undefined
      ? {}
      : { roundingStep: BigInt(policy.roundingStep) }),
    ...(policy.maximumHp === undefined
      ? {}
      : { maximumHp: BigInt(policy.maximumHp) }),
  };

  switch (policy.kind) {
    case 'linear':
    case 'exponential':
      return {
        ...common,
        kind: policy.kind,
        growthBasisPoints: policy.growthBasisPoints,
      };

    case 'manual_table':
      return {
        ...common,
        kind: policy.kind,
        maximumHpByLevel: policy.maximumHpByLevel.map((value) => BigInt(value)),
      };

    default:
      return assertNever(policy);
  }
}

function assertNever(value: never): never {
  throw new TypeError(
    `Unsupported stored progression policy: ${String(value)}`,
  );
}

function storeTierRules(rules: {
  tier1: bigint;
  tier2: bigint;
  tier3: bigint;
}): StoredTierDamageRules {
  return {
    tier1: rules.tier1.toString(),
    tier2: rules.tier2.toString(),
    tier3: rules.tier3.toString(),
  };
}

function restoreTierRules(rules: StoredTierDamageRules) {
  return {
    tier1: BigInt(rules.tier1),
    tier2: BigInt(rules.tier2),
    tier3: BigInt(rules.tier3),
  };
}
