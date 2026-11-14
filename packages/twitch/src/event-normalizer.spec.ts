import { describe, expect, it } from 'vitest';
import { normalizeTwitchEventSub } from './event-normalizer.js';

describe('normalizeTwitchEventSub', () => {
  it('normalizes follow and channel point actors', () => {
    expect(
      normalize('channel.follow', {
        user_id: 'viewer-1',
        user_name: 'Viewer One',
        followed_at: '2026-09-20T00:01:00.000Z',
      }),
    ).toMatchObject({
      kind: 'damage',
      twitchUserId: 'viewer-1',
      ruleInput: { source: 'follow' },
    });
    expect(
      normalize('channel.channel_points_custom_reward_redemption.add', {
        user_id: 'viewer-2',
        user_name: 'Viewer Two',
        reward: { id: 'reward-500' },
      }),
    ).toMatchObject({
      kind: 'damage',
      ruleInput: { source: 'channel_points', twitchRewardId: 'reward-500' },
    });
  });

  it('does not double count gifted recipient subscriptions', () => {
    expect(
      normalize('channel.subscribe', {
        user_id: 'recipient',
        user_name: 'Recipient',
        tier: '1000',
        is_gift: true,
      }),
    ).toEqual({ kind: 'ignored', outcome: 'gift_recipient_subscription' });
  });

  it('normalizes a gift batch once with quantity and anonymous identity', () => {
    expect(
      normalizeTwitchEventSub({
        messageId: 'gift-message',
        subscriptionType: 'channel.subscription.gift',
        payload: {
          event: { is_anonymous: true, tier: '2000', total: 5 },
        },
        fallbackOccurredAt: '2026-09-20T00:00:00.000Z',
      }),
    ).toEqual({
      kind: 'damage',
      twitchUserId: 'anonymous-gifter:gift-message',
      displayName: 'Anonymous Gifter',
      occurredAt: '2026-09-20T00:00:00.000Z',
      ruleInput: {
        source: 'gift_subscription',
        tier: 'tier2',
        quantity: 5n,
      },
    });
  });
});

function normalize(subscriptionType: string, event: Record<string, unknown>) {
  return normalizeTwitchEventSub({
    messageId: 'message-1',
    subscriptionType,
    payload: { event },
    fallbackOccurredAt: '2026-09-20T00:00:00.000Z',
  });
}
