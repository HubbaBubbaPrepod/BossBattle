import { describe, expect, it } from 'vitest';
import {
  buildDesiredEventSubPlan,
  planEventSubReconciliation,
  type DesiredEventSubSubscription,
  type ObservedEventSubSubscription,
} from './eventsub-subscriptions.js';

describe('EventSub subscription planning', () => {
  it('builds every combat subscription with Twitch-required conditions', () => {
    const plan = buildDesiredEventSubPlan({
      broadcasterId: 'broadcaster-1',
      grantedScopes: [
        'channel:manage:redemptions',
        'channel:read:subscriptions',
        'moderator:read:followers',
      ],
    });

    expect(plan.unavailable).toEqual([]);
    expect(plan.subscriptions).toHaveLength(5);
    expect(plan.subscriptions[0]).toEqual({
      type: 'channel.follow',
      version: '2',
      condition: {
        broadcaster_user_id: 'broadcaster-1',
        moderator_user_id: 'broadcaster-1',
      },
    });
  });

  it('reports unavailable event types without disabling authorized ones', () => {
    const plan = buildDesiredEventSubPlan({
      broadcasterId: 'broadcaster-1',
      grantedScopes: ['channel:read:redemptions'],
    });

    expect(plan.subscriptions.map((item) => item.type)).toEqual([
      'channel.channel_points_custom_reward_redemption.add',
    ]);
    expect(plan.unavailable.map((item) => item.type)).toEqual([
      'channel.follow',
      'channel.subscribe',
      'channel.subscription.gift',
      'channel.subscription.message',
    ]);
  });

  it('creates missing subscriptions and removes only owned stale or duplicate ones', () => {
    const follow: DesiredEventSubSubscription = {
      type: 'channel.follow',
      version: '2',
      condition: {
        broadcaster_user_id: 'broadcaster-1',
        moderator_user_id: 'broadcaster-1',
      },
    };
    const subscription: DesiredEventSubSubscription = {
      type: 'channel.subscribe',
      version: '1',
      condition: { broadcaster_user_id: 'broadcaster-1' },
    };
    const observed: ObservedEventSubSubscription[] = [
      remote('follow-enabled', follow, 'enabled'),
      remote('follow-duplicate', follow, 'enabled'),
      remote(
        'obsolete',
        {
          type: 'stream.online',
          version: '1',
          condition: { broadcaster_user_id: 'broadcaster-1' },
        },
        'enabled',
      ),
      remote(
        'foreign',
        subscription,
        'enabled',
        'https://other.example/eventsub',
      ),
    ];

    const plan = planEventSubReconciliation({
      desired: [follow, subscription],
      observed,
      callbackUrl: 'https://boss.example/webhooks/twitch/eventsub',
    });

    expect(plan.retained.map((item) => item.id)).toEqual(['follow-enabled']);
    expect(plan.create).toEqual([subscription]);
    expect(plan.remove.map((item) => item.id)).toEqual([
      'follow-duplicate',
      'obsolete',
    ]);
  });
});

function remote(
  id: string,
  desired: DesiredEventSubSubscription,
  status: string,
  callback = 'https://boss.example/webhooks/twitch/eventsub',
): ObservedEventSubSubscription {
  return {
    id,
    ...desired,
    status,
    transport: { method: 'webhook', callback },
  };
}
