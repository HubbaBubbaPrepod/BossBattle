import { describe, expect, it } from 'vitest';
import type { ClaimedEventSubSubscription } from '@boss-battle/database';
import type { ObservedEventSubSubscription } from '@boss-battle/twitch';
import {
  decideReconciliationAction,
  retryDelayMs,
} from './twitch-eventsub-reconciler.service.js';

describe('Twitch EventSub reconciliation decisions', () => {
  it('creates missing desired subscriptions', () => {
    expect(
      decideReconciliationAction({
        subscription: claimed(),
        observed: [],
        callbackUrl: callback,
      }),
    ).toEqual({ kind: 'create' });
  });

  it('retains a matching healthy owned subscription', () => {
    const remote = observed();
    expect(
      decideReconciliationAction({
        subscription: claimed({ twitchSubscriptionId: remote.id }),
        observed: [remote],
        callbackUrl: callback,
      }),
    ).toEqual({ kind: 'retain', observed: remote, duplicateIds: [] });
  });

  it('removes obsolete subscriptions and replaces unhealthy ones', () => {
    expect(
      decideReconciliationAction({
        subscription: claimed({
          desired: false,
          twitchSubscriptionId: 'remote',
        }),
        observed: [observed()],
        callbackUrl: callback,
      }),
    ).toEqual({ kind: 'remove', remoteIds: ['remote'] });
    expect(
      decideReconciliationAction({
        subscription: claimed({ twitchSubscriptionId: 'remote' }),
        observed: [observed({ status: 'authorization_revoked' })],
        callbackUrl: callback,
      }),
    ).toEqual({ kind: 'replace', remoteIds: ['remote'] });
  });

  it('recovers a lost create response and deletes duplicate remotes', () => {
    const first = observed({ id: 'first' });
    const second = observed({ id: 'second' });
    expect(
      decideReconciliationAction({
        subscription: claimed(),
        observed: [first, second],
        callbackUrl: callback,
      }),
    ).toEqual({
      kind: 'retain',
      observed: first,
      duplicateIds: ['second'],
    });
  });

  it('caps retry backoff at five minutes', () => {
    expect(retryDelayMs(1)).toBe(1_000);
    expect(retryDelayMs(20)).toBe(300_000);
  });
});

const callback = 'https://boss.example/webhooks/twitch/eventsub';

function claimed(
  overrides: Partial<ClaimedEventSubSubscription> = {},
): ClaimedEventSubSubscription {
  return {
    id: 'local',
    streamerId: 'streamer',
    type: 'channel.subscribe',
    version: '1',
    condition: { broadcaster_user_id: 'broadcaster' },
    desired: true,
    twitchSubscriptionId: null,
    status: 'pending',
    attemptCount: 1,
    ...overrides,
  };
}

function observed(
  overrides: Partial<ObservedEventSubSubscription> = {},
): ObservedEventSubSubscription {
  return {
    id: 'remote',
    type: 'channel.subscribe',
    version: '1',
    condition: { broadcaster_user_id: 'broadcaster' },
    status: 'enabled',
    transport: { method: 'webhook', callback },
    ...overrides,
  };
}
