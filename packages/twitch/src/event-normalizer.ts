export type NormalizedTwitchEvent =
  | Readonly<{
      kind: 'damage';
      twitchUserId: string;
      displayName: string;
      occurredAt: string;
      ruleInput:
        | Readonly<{ source: 'channel_points'; twitchRewardId: string }>
        | Readonly<{ source: 'follow' }>
        | Readonly<{
            source: 'subscription' | 'resubscription';
            tier: 'tier1' | 'tier2' | 'tier3';
          }>
        | Readonly<{
            source: 'gift_subscription';
            tier: 'tier1' | 'tier2' | 'tier3';
            quantity: bigint;
          }>;
    }>
  | Readonly<{ kind: 'ignored'; outcome: string }>;

export function normalizeTwitchEventSub(input: {
  messageId: string;
  subscriptionType: string;
  payload: unknown;
  fallbackOccurredAt: string;
}): NormalizedTwitchEvent {
  const body = object(input.payload);
  const event = object(body?.event);
  if (event === undefined) return ignored('invalid_event_payload');

  switch (input.subscriptionType) {
    case 'channel.follow':
      return actorDamage(event, {
        source: 'follow',
        occurredAt: readTimestamp(
          event,
          'followed_at',
          input.fallbackOccurredAt,
        ),
      });
    case 'channel.channel_points_custom_reward_redemption.add': {
      const reward = object(event.reward);
      const twitchRewardId = string(reward?.id);
      if (twitchRewardId === undefined)
        return ignored('invalid_reward_payload');
      return actorDamage(event, {
        source: 'channel_points',
        twitchRewardId,
        occurredAt: readTimestamp(
          event,
          'redeemed_at',
          input.fallbackOccurredAt,
        ),
      });
    }
    case 'channel.subscribe':
      if (event.is_gift === true) return ignored('gift_recipient_subscription');
      return tierActorDamage(event, 'subscription', input.fallbackOccurredAt);
    case 'channel.subscription.message':
      return tierActorDamage(event, 'resubscription', input.fallbackOccurredAt);
    case 'channel.subscription.gift': {
      const tier = subscriptionTier(event.tier);
      const quantity = positiveBigInt(event.total);
      if (tier === undefined || quantity === undefined) {
        return ignored('invalid_gift_payload');
      }
      const anonymous = event.is_anonymous === true;
      const twitchUserId = anonymous
        ? `anonymous-gifter:${input.messageId}`
        : string(event.user_id);
      if (twitchUserId === undefined) return ignored('invalid_actor_payload');
      return {
        kind: 'damage',
        twitchUserId,
        displayName: anonymous
          ? 'Anonymous Gifter'
          : (string(event.user_name) ??
            string(event.user_login) ??
            twitchUserId),
        occurredAt: input.fallbackOccurredAt,
        ruleInput: { source: 'gift_subscription', tier, quantity },
      };
    }
    default:
      return ignored('unsupported_event_type');
  }
}

function tierActorDamage(
  event: Record<string, unknown>,
  source: 'subscription' | 'resubscription',
  fallbackOccurredAt: string,
): NormalizedTwitchEvent {
  const tier = subscriptionTier(event.tier);
  if (tier === undefined) return ignored('invalid_subscription_tier');
  return actorDamage(event, {
    source,
    tier,
    occurredAt: fallbackOccurredAt,
  });
}

function actorDamage(
  event: Record<string, unknown>,
  input:
    | Readonly<{ source: 'follow'; occurredAt: string }>
    | Readonly<{
        source: 'channel_points';
        twitchRewardId: string;
        occurredAt: string;
      }>
    | Readonly<{
        source: 'subscription' | 'resubscription';
        tier: 'tier1' | 'tier2' | 'tier3';
        occurredAt: string;
      }>,
): NormalizedTwitchEvent {
  const twitchUserId = string(event.user_id);
  if (twitchUserId === undefined) return ignored('invalid_actor_payload');
  const displayName =
    string(event.user_name) ?? string(event.user_login) ?? twitchUserId;
  const { occurredAt, ...ruleInput } = input;
  return { kind: 'damage', twitchUserId, displayName, occurredAt, ruleInput };
}

function subscriptionTier(
  value: unknown,
): 'tier1' | 'tier2' | 'tier3' | undefined {
  if (value === '1000') return 'tier1';
  if (value === '2000') return 'tier2';
  if (value === '3000') return 'tier3';
  return undefined;
}

function readTimestamp(
  input: Record<string, unknown>,
  key: string,
  fallback: string,
): string {
  const value = string(input[key]);
  return value !== undefined && !Number.isNaN(Date.parse(value))
    ? value
    : fallback;
}

function positiveBigInt(value: unknown): bigint | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return undefined;
  }
  return BigInt(value);
}

function object(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function ignored(outcome: string): NormalizedTwitchEvent {
  return { kind: 'ignored', outcome };
}
