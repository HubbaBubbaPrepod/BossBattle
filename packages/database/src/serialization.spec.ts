import { describe, expect, it } from 'vitest';
import {
  restoreBattleDamageRules,
  restoreProgressionPolicy,
  storeBattleDamageRules,
  storeProgressionPolicy,
} from './serialization.js';

describe('progression policy persistence', () => {
  it('round-trips bigint values through JSON-safe strings', () => {
    const stored = storeProgressionPolicy({
      kind: 'manual_table',
      maximumHpByLevel: [10_000n, 15_000n, 25_000n],
      roundingStep: 100n,
      maximumHp: 1_000_000n,
    });

    expect(JSON.stringify(stored)).toContain('1000000');
    expect(restoreProgressionPolicy(stored)).toEqual({
      kind: 'manual_table',
      maximumHpByLevel: [10_000n, 15_000n, 25_000n],
      roundingStep: 100n,
      maximumHp: 1_000_000n,
    });
  });
});

describe('damage rule persistence', () => {
  it('round-trips all bigint values through JSON-safe strings', () => {
    const tiers = { tier1: 10n, tier2: 20n, tier3: 30n } as const;
    const rules = {
      donationBands: [
        {
          currency: 'RUB',
          minimumAmountMinor: 10_000n,
          maximumAmountMinor: 50_000n,
          damage: 500n,
        },
      ],
      channelPointRewards: [
        { twitchRewardId: 'reward-1', cost: 1_000n, damage: 250n },
      ],
      followDamage: 50n,
      subscriptionDamageByTier: tiers,
      resubscriptionDamageByTier: tiers,
      giftSubscriptionDamageByTier: tiers,
    };

    const stored = storeBattleDamageRules(rules);
    expect(() => JSON.stringify(stored)).not.toThrow();
    expect(restoreBattleDamageRules(stored)).toEqual(rules);
  });
});
