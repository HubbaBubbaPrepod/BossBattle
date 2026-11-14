import { describe, expect, it } from 'vitest';
import {
  normalizeClaimedEvent,
  retryDelayMs,
} from './inbound-event-processor.service.js';

describe('inbound event processor', () => {
  it('does not convert legacy queued DonationAlerts donations into damage', () => {
    expect(
      normalizeClaimedEvent({
        id: 'legacy-da-event',
        provider: 'donation_alerts',
        providerEventId: 'donation-1',
        providerEventType: 'donation.received.v1',
        streamerId: 'streamer-1',
        occurredAt: null,
        receivedAt: '2026-10-03T00:00:00.000Z',
        attemptCount: 1,
        rawPayload: {
          id: 1,
          amount: '500.00',
          currency: 'RUB',
          username: 'Viewer',
        },
      }),
    ).toEqual({ kind: 'ignored', outcome: 'ignored_donation_alerts_disabled' });
  });
  it('normalizes a claimed Twitch EventSub notification', () => {
    expect(
      normalizeClaimedEvent({
        id: 'inbox-1',
        provider: 'twitch_eventsub',
        providerEventId: 'message-1',
        providerEventType: 'channel.follow',
        streamerId: 'streamer-1',
        occurredAt: '2026-09-20T00:00:00.000Z',
        receivedAt: '2026-09-20T00:00:01.000Z',
        rawPayload: {
          event: { user_id: 'viewer-1', user_name: 'Viewer One' },
        },
        attemptCount: 1,
      }),
    ).toMatchObject({
      kind: 'damage',
      twitchUserId: 'viewer-1',
      ruleInput: { source: 'follow' },
    });
  });

  it('ignores providers owned by another adapter', () => {
    expect(
      normalizeClaimedEvent({
        id: 'inbox-1',
        provider: 'payment_provider',
        providerEventId: 'message-1',
        providerEventType: 'payment.succeeded',
        streamerId: 'streamer-1',
        occurredAt: null,
        receivedAt: '2026-09-20T00:00:01.000Z',
        rawPayload: {},
        attemptCount: 1,
      }),
    ).toEqual({ kind: 'ignored', outcome: 'unsupported_provider' });
  });

  it('normalizes an internal successful payment into bound-battle damage', () => {
    expect(
      normalizeClaimedEvent({
        id: 'inbox-payment-1',
        provider: 'boss_battle_payment',
        providerEventId: 'transaction-1',
        providerEventType: 'payment.succeeded.v1',
        streamerId: 'streamer-1',
        occurredAt: '2026-09-21T05:02:00.000Z',
        receivedAt: '2026-09-21T05:02:01.000Z',
        rawPayload: {
          transactionId: 'transaction-1',
          battleId: 'battle-from-quote',
          attemptedDamage: '250',
          twitchUserId: 'viewer-1',
          displayName: 'Viewer One',
        },
        attemptCount: 1,
      }),
    ).toEqual({
      kind: 'payment_damage',
      transactionId: 'transaction-1',
      battleId: 'battle-from-quote',
      attemptedDamage: 250n,
      twitchUserId: 'viewer-1',
      displayName: 'Viewer One',
      occurredAt: '2026-09-21T05:02:00.000Z',
    });
  });

  it('caps retry backoff at one minute', () => {
    expect(retryDelayMs(1)).toBe(1_000);
    expect(retryDelayMs(7)).toBe(60_000);
    expect(retryDelayMs(100)).toBe(60_000);
  });
});
