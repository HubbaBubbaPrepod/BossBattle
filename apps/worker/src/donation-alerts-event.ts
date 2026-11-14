import type {
  ClaimedInboundEvent,
  InboundEventStore,
} from '@boss-battle/database';

import { readDonationAlertsResource as readDonation } from '@boss-battle/database';
const provider = 'donation_alerts';
const eventType = 'donation.received.v1';

/** Only call with resources fetched through the owner's authenticated DA connection.
 * This is not a public webhook: parsing a resource does not authenticate its sender.
 */
export async function receiveDonationAlertsDonation(
  inbox: Pick<InboundEventStore, 'receive'>,
  input: Readonly<{
    streamerId: string;
    accountId: string;
    resource: unknown;
    receivedAt: string;
  }>,
) {
  if (
    !/^[1-9]\d{0,19}$/.test(input.accountId) ||
    !input.streamerId ||
    !isInstant(input.receivedAt)
  ) {
    throw new TypeError('Invalid DonationAlerts connection context');
  }
  const donation = readDonation(input.resource);
  if (!donation)
    return {
      inserted: false,
      outcome: 'invalid_donation_alerts_resource',
    } as const;
  return inbox.receive({
    provider,
    // Transport-independent: history and realtime must use exactly this key.
    providerEventId: `${input.accountId}:${donation.id}`,
    providerEventType: eventType,
    streamerId: input.streamerId,
    receivedAt: input.receivedAt,
    // DA documents a wall-clock date without a timezone. Never parse it in the
    // host's local timezone or fabricate UTC; retain it in the raw resource.
    occurredAt: input.receivedAt,
    rawPayload: { accountId: input.accountId, donation: input.resource },
  });
}

export function normalizeDonationAlertsEvent(event: ClaimedInboundEvent) {
  const envelope = record(event.rawPayload);
  const accountId = envelope?.accountId;
  const donation = readDonation(envelope?.donation);
  if (
    event.providerEventType !== eventType ||
    typeof accountId !== 'string' ||
    !/^[1-9]\d{0,19}$/.test(accountId) ||
    !donation ||
    event.providerEventId !== `${accountId}:${donation.id}` ||
    !isInstant(event.receivedAt)
  ) {
    return {
      kind: 'ignored',
      outcome: 'invalid_donation_alerts_event',
    } as const;
  }
  return {
    kind: 'damage',
    // The API provides a chosen name, not a verified Twitch identity. Do not
    // merge this donor into a Twitch participant or grant viewer-boss access.
    twitchUserId: `donation-alerts:${accountId}:${donation.id}`,
    displayName: donation.username,
    ...(donation.message === undefined
      ? {}
      : { externalDonorMessage: donation.message }),
    occurredAt: event.receivedAt,
    ruleInput: {
      source: 'donation',
      amountMinor: donation.amountMinor,
      currency: donation.currency,
    },
  } as const;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isInstant(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
