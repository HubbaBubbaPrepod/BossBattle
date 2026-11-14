import { describe, expect, it } from 'vitest';
import {
  calculateDamage,
  validateDamageRules,
  type BattleDamageRules,
} from './damage-rules.js';

const tierRules = { tier1: 100n, tier2: 250n, tier3: 500n } as const;
const rules: BattleDamageRules = {
  donationBands: [
    {
      currency: 'RUB',
      minimumAmountMinor: 10_000n,
      maximumAmountMinor: 30_000n,
      damage: 100n,
    },
    {
      currency: 'RUB',
      minimumAmountMinor: 30_000n,
      maximumAmountMinor: 50_000n,
      damage: 400n,
    },
    { currency: 'RUB', minimumAmountMinor: 50_000n, damage: 800n },
  ],
  channelPointRewards: [
    { twitchRewardId: 'reward-500', cost: 500n, damage: 100n },
    { twitchRewardId: 'reward-2000', cost: 2_000n, damage: 500n },
  ],
  followDamage: 50n,
  subscriptionDamageByTier: tierRules,
  resubscriptionDamageByTier: tierRules,
  giftSubscriptionDamageByTier: tierRules,
};

describe('damage rules', () => {
  it('uses inclusive lower and exclusive upper donation bounds', () => {
    expect(
      calculateDamage(rules, {
        source: 'donation',
        amountMinor: 29_999n,
        currency: 'rub',
      }).baseDamage,
    ).toBe(100n);
    expect(
      calculateDamage(rules, {
        source: 'donation',
        amountMinor: 30_000n,
        currency: 'RUB',
      }).baseDamage,
    ).toBe(400n);
    expect(
      calculateDamage(rules, {
        source: 'donation',
        amountMinor: 500_000n,
        currency: 'RUB',
      }).baseDamage,
    ).toBe(800n);
  });

  it('returns zero damage for a donation without a matching band', () => {
    expect(
      calculateDamage(rules, {
        source: 'donation',
        amountMinor: 9_999n,
        currency: 'RUB',
      }),
    ).toMatchObject({
      matched: false,
      baseDamage: 0n,
      reason: 'no_matching_band',
    });
  });

  it('matches Channel Points only by managed reward id', () => {
    expect(
      calculateDamage(rules, {
        source: 'channel_points',
        twitchRewardId: 'reward-2000',
      }).baseDamage,
    ).toBe(500n);
    expect(
      calculateDamage(rules, {
        source: 'channel_points',
        twitchRewardId: 'renamed-but-unknown',
      }).reason,
    ).toBe('unknown_reward');
  });

  it('multiplies gift damage by the gift quantity', () => {
    expect(
      calculateDamage(rules, {
        source: 'gift_subscription',
        tier: 'tier2',
        quantity: 5n,
      }).baseDamage,
    ).toBe(1_250n);
  });

  it('reports overlaps as errors and gaps as warnings', () => {
    const issues = validateDamageRules({
      ...rules,
      donationBands: [
        {
          currency: 'USD',
          minimumAmountMinor: 100n,
          maximumAmountMinor: 300n,
          damage: 10n,
        },
        {
          currency: 'USD',
          minimumAmountMinor: 250n,
          maximumAmountMinor: 400n,
          damage: 20n,
        },
        { currency: 'USD', minimumAmountMinor: 500n, damage: 30n },
      ],
    });
    expect(issues.map((issue) => issue.code)).toEqual([
      'overlapping_bands',
      'gap_between_bands',
    ]);
  });
});
