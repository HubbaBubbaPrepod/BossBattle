import type { DamageSource } from './battle.js';

export type CurrencyCode = string;
export type SubscriptionTier = 'tier1' | 'tier2' | 'tier3';

export type DonationDamageBand = Readonly<{
  currency: CurrencyCode;
  minimumAmountMinor: bigint;
  maximumAmountMinor?: bigint;
  damage: bigint;
}>;

export type ChannelPointDamageRule = Readonly<{
  twitchRewardId: string;
  cost: bigint;
  damage: bigint;
}>;

export type TierDamageRules = Readonly<Record<SubscriptionTier, bigint>>;

export type BattleDamageRules = Readonly<{
  donationBands: readonly DonationDamageBand[];
  channelPointRewards: readonly ChannelPointDamageRule[];
  followDamage: bigint;
  subscriptionDamageByTier: TierDamageRules;
  resubscriptionDamageByTier: TierDamageRules;
  giftSubscriptionDamageByTier: TierDamageRules;
}>;

export type DamageRuleInput =
  | Readonly<{
      source: 'donation';
      amountMinor: bigint;
      currency: CurrencyCode;
    }>
  | Readonly<{
      source: 'channel_points';
      twitchRewardId: string;
    }>
  | Readonly<{ source: 'follow' }>
  | Readonly<{
      source: 'subscription' | 'resubscription';
      tier: SubscriptionTier;
    }>
  | Readonly<{
      source: 'gift_subscription';
      tier: SubscriptionTier;
      quantity: bigint;
    }>;

export type DamageCalculation = Readonly<{
  source: DamageSource;
  matched: boolean;
  baseDamage: bigint;
  attemptedDamage: bigint;
  reason?: 'no_matching_band' | 'unknown_reward';
}>;

export type DamageRuleIssue = Readonly<{
  severity: 'error' | 'warning';
  code:
    | 'invalid_currency'
    | 'negative_value'
    | 'invalid_band_bounds'
    | 'overlapping_bands'
    | 'gap_between_bands'
    | 'duplicate_reward_id'
    | 'duplicate_reward_cost';
  path: string;
}>;

export function calculateDamage(
  rules: BattleDamageRules,
  input: DamageRuleInput,
): DamageCalculation {
  switch (input.source) {
    case 'donation': {
      assertNonNegative(input.amountMinor, 'amountMinor');
      const currency = normalizeCurrency(input.currency);
      const band = rules.donationBands.find(
        (candidate) =>
          normalizeCurrency(candidate.currency) === currency &&
          input.amountMinor >= candidate.minimumAmountMinor &&
          (candidate.maximumAmountMinor === undefined ||
            input.amountMinor < candidate.maximumAmountMinor),
      );
      return band === undefined
        ? unmatched(input.source, 'no_matching_band')
        : matched(input.source, band.damage);
    }

    case 'channel_points': {
      const rule = rules.channelPointRewards.find(
        (candidate) => candidate.twitchRewardId === input.twitchRewardId,
      );
      return rule === undefined
        ? unmatched(input.source, 'unknown_reward')
        : matched(input.source, rule.damage);
    }

    case 'follow':
      return matched(input.source, rules.followDamage);

    case 'subscription':
      return matched(input.source, rules.subscriptionDamageByTier[input.tier]);

    case 'resubscription':
      return matched(
        input.source,
        rules.resubscriptionDamageByTier[input.tier],
      );

    case 'gift_subscription':
      assertNonNegative(input.quantity, 'quantity');
      return matched(
        input.source,
        rules.giftSubscriptionDamageByTier[input.tier] * input.quantity,
      );

    default:
      return assertNever(input);
  }
}

export function validateDamageRules(
  rules: BattleDamageRules,
): readonly DamageRuleIssue[] {
  const issues: DamageRuleIssue[] = [];
  validateNonNegativeDamage(issues, 'followDamage', rules.followDamage);
  validateTierRules(
    issues,
    'subscriptionDamageByTier',
    rules.subscriptionDamageByTier,
  );
  validateTierRules(
    issues,
    'resubscriptionDamageByTier',
    rules.resubscriptionDamageByTier,
  );
  validateTierRules(
    issues,
    'giftSubscriptionDamageByTier',
    rules.giftSubscriptionDamageByTier,
  );

  const bandsByCurrency = new Map<
    string,
    Array<{ band: DonationDamageBand; index: number }>
  >();
  rules.donationBands.forEach((band, index) => {
    const path = `donationBands[${index}]`;
    let currency: string;
    try {
      currency = normalizeCurrency(band.currency);
    } catch {
      issues.push({
        severity: 'error',
        code: 'invalid_currency',
        path: `${path}.currency`,
      });
      return;
    }
    validateNonNegativeDamage(
      issues,
      `${path}.minimumAmountMinor`,
      band.minimumAmountMinor,
    );
    validateNonNegativeDamage(issues, `${path}.damage`, band.damage);
    if (band.maximumAmountMinor !== undefined) {
      validateNonNegativeDamage(
        issues,
        `${path}.maximumAmountMinor`,
        band.maximumAmountMinor,
      );
      if (band.maximumAmountMinor <= band.minimumAmountMinor) {
        issues.push({ severity: 'error', code: 'invalid_band_bounds', path });
      }
    }
    const list = bandsByCurrency.get(currency) ?? [];
    list.push({ band, index });
    bandsByCurrency.set(currency, list);
  });

  for (const entries of bandsByCurrency.values()) {
    entries.sort((left, right) =>
      left.band.minimumAmountMinor < right.band.minimumAmountMinor ? -1 : 1,
    );
    for (let index = 1; index < entries.length; index += 1) {
      const previous = entries[index - 1];
      const current = entries[index];
      if (previous === undefined || current === undefined) continue;
      if (
        previous.band.maximumAmountMinor === undefined ||
        current.band.minimumAmountMinor < previous.band.maximumAmountMinor
      ) {
        issues.push({
          severity: 'error',
          code: 'overlapping_bands',
          path: `donationBands[${current.index}]`,
        });
      } else if (
        current.band.minimumAmountMinor > previous.band.maximumAmountMinor
      ) {
        issues.push({
          severity: 'warning',
          code: 'gap_between_bands',
          path: `donationBands[${current.index}]`,
        });
      }
    }
  }

  const rewardIds = new Set<string>();
  const rewardCosts = new Set<string>();
  rules.channelPointRewards.forEach((rule, index) => {
    const path = `channelPointRewards[${index}]`;
    validateNonNegativeDamage(issues, `${path}.cost`, rule.cost);
    validateNonNegativeDamage(issues, `${path}.damage`, rule.damage);
    if (rewardIds.has(rule.twitchRewardId)) {
      issues.push({ severity: 'error', code: 'duplicate_reward_id', path });
    }
    if (rewardCosts.has(rule.cost.toString())) {
      issues.push({ severity: 'error', code: 'duplicate_reward_cost', path });
    }
    rewardIds.add(rule.twitchRewardId);
    rewardCosts.add(rule.cost.toString());
  });

  return issues;
}

function matched(source: DamageSource, damage: bigint): DamageCalculation {
  assertNonNegative(damage, 'damage');
  return { source, matched: true, baseDamage: damage, attemptedDamage: damage };
}

function unmatched(
  source: DamageSource,
  reason: 'no_matching_band' | 'unknown_reward',
): DamageCalculation {
  return {
    source,
    matched: false,
    baseDamage: 0n,
    attemptedDamage: 0n,
    reason,
  };
}

function normalizeCurrency(currency: string): string {
  const normalized = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new TypeError('currency must be a three-letter ISO code.');
  }
  return normalized;
}

function validateTierRules(
  issues: DamageRuleIssue[],
  path: string,
  rules: TierDamageRules,
): void {
  for (const tier of ['tier1', 'tier2', 'tier3'] as const) {
    validateNonNegativeDamage(issues, `${path}.${tier}`, rules[tier]);
  }
}

function validateNonNegativeDamage(
  issues: DamageRuleIssue[],
  path: string,
  value: bigint,
): void {
  if (value < 0n) {
    issues.push({ severity: 'error', code: 'negative_value', path });
  }
}

function assertNonNegative(value: bigint, name: string): void {
  if (value < 0n) throw new RangeError(`${name} must not be negative.`);
}

function assertNever(value: never): never {
  throw new TypeError(`Unsupported damage source: ${String(value)}`);
}
