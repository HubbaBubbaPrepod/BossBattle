export const supportedEventSubSubscriptions = [
  {
    type: 'channel.follow',
    version: '2',
    requiredScopes: ['moderator:read:followers'],
  },
  {
    type: 'channel.channel_points_custom_reward_redemption.add',
    version: '1',
    requiredScopes: ['channel:manage:redemptions', 'channel:read:redemptions'],
    anyScope: true,
  },
  {
    type: 'channel.subscribe',
    version: '1',
    requiredScopes: ['channel:read:subscriptions'],
  },
  {
    type: 'channel.subscription.gift',
    version: '1',
    requiredScopes: ['channel:read:subscriptions'],
  },
  {
    type: 'channel.subscription.message',
    version: '1',
    requiredScopes: ['channel:read:subscriptions'],
  },
] as const;

export type DesiredEventSubSubscription = Readonly<{
  type: string;
  version: string;
  condition: Readonly<Record<string, string>>;
}>;

export type UnavailableEventSubSubscription = Readonly<{
  type: string;
  version: string;
  missingScopes: readonly string[];
}>;

export type DesiredEventSubPlan = Readonly<{
  subscriptions: readonly DesiredEventSubSubscription[];
  unavailable: readonly UnavailableEventSubSubscription[];
}>;

export type ObservedEventSubSubscription = Readonly<{
  id: string;
  type: string;
  version: string;
  status: string;
  condition: Readonly<Record<string, string>>;
  transport: Readonly<{ method: string; callback?: string }>;
}>;

export type EventSubReconciliationPlan = Readonly<{
  create: readonly DesiredEventSubSubscription[];
  remove: readonly ObservedEventSubSubscription[];
  retained: readonly ObservedEventSubSubscription[];
}>;

export function buildDesiredEventSubPlan(input: {
  broadcasterId: string;
  grantedScopes: readonly string[];
}): DesiredEventSubPlan {
  const granted = new Set(input.grantedScopes);
  const subscriptions: DesiredEventSubSubscription[] = [];
  const unavailable: UnavailableEventSubSubscription[] = [];

  for (const definition of supportedEventSubSubscriptions) {
    const anyScope = 'anyScope' in definition && definition.anyScope;
    const hasAuthorization = anyScope
      ? definition.requiredScopes.some((scope) => granted.has(scope))
      : definition.requiredScopes.every((scope) => granted.has(scope));
    if (!hasAuthorization) {
      unavailable.push({
        type: definition.type,
        version: definition.version,
        missingScopes: anyScope
          ? [...definition.requiredScopes]
          : definition.requiredScopes.filter((scope) => !granted.has(scope)),
      });
      continue;
    }
    subscriptions.push({
      type: definition.type,
      version: definition.version,
      condition:
        definition.type === 'channel.follow'
          ? {
              broadcaster_user_id: input.broadcasterId,
              moderator_user_id: input.broadcasterId,
            }
          : { broadcaster_user_id: input.broadcasterId },
    });
  }

  return { subscriptions, unavailable };
}

export function planEventSubReconciliation(input: {
  desired: readonly DesiredEventSubSubscription[];
  observed: readonly ObservedEventSubSubscription[];
  callbackUrl: string;
}): EventSubReconciliationPlan {
  const desiredKeys = new Set(input.desired.map(subscriptionKey));
  const owned = input.observed.filter(
    (subscription) =>
      subscription.transport.method === 'webhook' &&
      subscription.transport.callback === input.callbackUrl,
  );
  const create: DesiredEventSubSubscription[] = [];
  const remove: ObservedEventSubSubscription[] = [];
  const retained: ObservedEventSubSubscription[] = [];

  for (const desired of input.desired) {
    const matches = owned.filter(
      (subscription) =>
        subscriptionKey(subscription) === subscriptionKey(desired),
    );
    const healthy = matches.filter((subscription) =>
      ['enabled', 'webhook_callback_verification_pending'].includes(
        subscription.status,
      ),
    );
    const keeper =
      healthy.find((subscription) => subscription.status === 'enabled') ??
      healthy[0];
    if (keeper === undefined) create.push(desired);
    else retained.push(keeper);
    remove.push(...matches.filter((subscription) => subscription !== keeper));
  }

  remove.push(
    ...owned.filter(
      (subscription) => !desiredKeys.has(subscriptionKey(subscription)),
    ),
  );

  return {
    create,
    remove: uniqueById(remove),
    retained,
  };
}

export function subscriptionKey(input: {
  type: string;
  version: string;
  condition: Readonly<Record<string, string>>;
}): string {
  const condition = Object.entries(input.condition).sort(([left], [right]) =>
    left.localeCompare(right),
  );
  return JSON.stringify([input.type, input.version, condition]);
}

function uniqueById(
  subscriptions: readonly ObservedEventSubSubscription[],
): readonly ObservedEventSubSubscription[] {
  return [...new Map(subscriptions.map((item) => [item.id, item])).values()];
}
