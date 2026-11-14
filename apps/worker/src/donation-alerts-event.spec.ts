import { describe, expect, it, vi } from 'vitest';
import type { ClaimedInboundEvent } from '@boss-battle/database';
import { receiveDonationAlertsDonation } from './donation-alerts-event.js';
import { normalizeClaimedEvent } from './inbound-event-processor.service.js';

const resource = {
  id: 30530030,
  name: 'donation',
  username: 'Ivan',
  message: 'Hello!',
  message_type: 'text',
  amount: 500,
  currency: 'RUB',
  is_shown: 1,
  created_at: '2019-09-29 09:00:00',
  shown_at: null,
};
const receivedAt = '2026-10-03T00:00:00.000Z';
const context = { streamerId: 'streamer-1', accountId: '3', receivedAt };
function event(donation: unknown = resource): ClaimedInboundEvent {
  return {
    id: 'inbox-1',
    provider: 'donation_alerts',
    providerEventId: '3:30530030',
    providerEventType: 'donation.received.v1',
    streamerId: context.streamerId,
    receivedAt,
    occurredAt: null,
    attemptCount: 1,
    rawPayload: { accountId: '3', donation },
  };
}

describe('DonationAlerts ingestion', () => {
  it.each(['audio', 'unknown', undefined])(
    'never forwards %s messages to public text or audio playback',
    (message_type) => {
      const result = normalizeClaimedEvent(
        event({
          ...resource,
          message_type,
          message: 'https://example.com/private-audio.mp3',
        }),
      );
      expect(result).toMatchObject({ kind: 'damage' });
      expect(result).not.toHaveProperty('externalDonorMessage');
    },
  );

  it('bounds text but leaves moderation to the transactional damage store', () => {
    expect(
      normalizeClaimedEvent(event({ ...resource, message: 'x'.repeat(3000) })),
    ).toMatchObject({ externalDonorMessage: 'x'.repeat(2000) });
    expect(
      normalizeClaimedEvent(event({ ...resource, message: ' ' })),
    ).not.toHaveProperty('externalDonorMessage');
  });
  it('uses one inbox key for history and realtime without payment ledger fields', async () => {
    const receive = vi.fn(async () => ({ inserted: true, id: 'inbox-1' }));
    await receiveDonationAlertsDonation({ receive }, { ...context, resource });
    await receiveDonationAlertsDonation(
      { receive },
      {
        ...context,
        resource: { ...resource, reason: 'create', is_shown: 0 },
      },
    );
    expect(receive).toHaveBeenCalledTimes(2);
    for (const [input] of receive.mock.calls as unknown as [
      Record<string, unknown>,
    ][]) {
      expect(input).toMatchObject({
        provider: 'donation_alerts',
        providerEventId: '3:30530030',
        providerEventType: 'donation.received.v1',
        streamerId: 'streamer-1',
        occurredAt: receivedAt,
      });
      expect(input).not.toHaveProperty('paymentTransactionId');
    }
    expect(normalizeClaimedEvent(event())).toEqual({
      kind: 'damage',
      twitchUserId: 'donation-alerts:3:30530030',
      displayName: 'Ivan',
      externalDonorMessage: 'Hello!',
      occurredAt: receivedAt,
      ruleInput: { source: 'donation', amountMinor: 50000n, currency: 'RUB' },
    });
  });

  it.each([
    [1.01, 'USD', 101n],
    ['19.99', 'EUR', 1999n],
    [0.29, 'RUB', 29n],
    ['0.01', 'TRY', 1n],
    ['100', 'KZT', 10000n],
  ])('preserves exact minor units for %s %s', (amount, currency, expected) => {
    expect(
      normalizeClaimedEvent(event({ ...resource, amount, currency })),
    ).toMatchObject({
      kind: 'damage',
      ruleInput: { amountMinor: expected, currency },
    });
  });

  it.each([
    NaN,
    Infinity,
    -1,
    0,
    1.001,
    '1e3',
    ' 1 ',
    '1,00',
    true,
    null,
    '999999999999999',
  ])('rejects invalid or imprecise money %s', async (amount) => {
    const receive = vi.fn();
    expect(
      await receiveDonationAlertsDonation(
        { receive },
        {
          ...context,
          resource: { ...resource, amount },
        },
      ),
    ).toEqual({ inserted: false, outcome: 'invalid_donation_alerts_resource' });
    expect(receive).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'custom' },
    { name: 'merchandise-sale' },
    { currency: 'JPY' },
    { id: Number.MAX_SAFE_INTEGER + 1 },
    { username: '' },
  ])('rejects non-donation or invalid resources %j', async (patch) => {
    const receive = vi.fn();
    await receiveDonationAlertsDonation(
      { receive },
      { ...context, resource: { ...resource, ...patch } },
    );
    expect(receive).not.toHaveBeenCalled();
  });

  it('rejects a mismatched account, donation ID or event type', () => {
    for (const patch of [
      { providerEventId: '4:30530030' },
      { providerEventId: '3:1' },
      { providerEventType: 'custom.alert' },
    ]) {
      expect(normalizeClaimedEvent({ ...event(), ...patch })).toEqual({
        kind: 'ignored',
        outcome: 'invalid_donation_alerts_event',
      });
    }
  });

  it('does not mistake unzoned provider timestamps for UTC', () => {
    expect(normalizeClaimedEvent(event())).toMatchObject({
      occurredAt: receivedAt,
    });
  });

  it('rejects an invalid trusted connection context before persistence', async () => {
    const receive = vi.fn();
    await expect(
      receiveDonationAlertsDonation(
        { receive },
        {
          ...context,
          accountId: '3:4',
          resource,
        },
      ),
    ).rejects.toThrow(TypeError);
    expect(receive).not.toHaveBeenCalled();
  });
});
