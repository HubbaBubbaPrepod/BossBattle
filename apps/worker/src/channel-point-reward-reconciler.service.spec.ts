import { describe, expect, it } from 'vitest';
import type { ClaimedChannelPointReward } from '@boss-battle/database';
import {
  desiredReward,
  retryDelayMs,
} from './channel-point-reward-reconciler.service.js';

describe('Channel Points reward reconciliation', () => {
  it('maps a leased slot to Twitch-owned fields', () => {
    expect(desiredReward(task())).toEqual({
      title: 'Hit boss: Quick',
      prompt: 'Deal 100 damage.',
      cost: 500n,
      enabled: true,
      skipRequestQueue: true,
    });
  });

  it('caps retry backoff at five minutes', () => {
    expect(retryDelayMs(1)).toBe(1_000);
    expect(retryDelayMs(20)).toBe(300_000);
  });
});

function task(): ClaimedChannelPointReward {
  return {
    id: 'reward-task',
    streamerId: 'streamer-1',
    broadcasterId: 'broadcaster-1',
    rewardSlot: 0,
    twitchRewardId: null,
    desiredBattleId: 'battle-1',
    desiredTitle: 'Hit boss: Quick',
    desiredPrompt: 'Deal 100 damage.',
    desiredCost: 500n,
    desiredEnabled: true,
    syncStatus: 'pending_create',
    attemptCount: 1,
  };
}
