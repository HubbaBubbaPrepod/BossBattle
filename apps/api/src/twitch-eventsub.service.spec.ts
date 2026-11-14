import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TwitchEventSubService } from './twitch-eventsub.service.js';

const originalSecret = process.env.TWITCH_EVENTSUB_SECRET;

afterEach(() => {
  if (originalSecret === undefined) delete process.env.TWITCH_EVENTSUB_SECRET;
  else process.env.TWITCH_EVENTSUB_SECRET = originalSecret;
});

describe('TwitchEventSubService', () => {
  it('authenticates and persists a verification challenge', async () => {
    process.env.TWITCH_EVENTSUB_SECRET = 'eventsub-test-secret';
    const receive = vi
      .fn()
      .mockResolvedValue({ inserted: true, id: 'inbox-1' });
    const recordWebhookStatus = vi.fn().mockResolvedValue(true);
    const service = serviceWith(
      {
        resolveStreamerId: vi.fn().mockResolvedValue('streamer-1'),
        receive,
      },
      recordWebhookStatus,
    );
    const body = payload({ challenge: 'challenge-value' });
    const request = signedRequest(body, 'webhook_callback_verification');

    await expect(service.handle(request)).resolves.toEqual({
      kind: 'challenge',
      challenge: 'challenge-value',
      duplicate: false,
    });
    expect(receive).toHaveBeenCalledWith(
      expect.objectContaining({
        providerEventId: 'message-1',
        streamerId: 'streamer-1',
        processingStatus: 'processed',
        processingOutcome: 'verification_challenge',
      }),
    );
    expect(recordWebhookStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        streamerId: 'streamer-1',
        twitchSubscriptionId: 'subscription-1',
        status: 'verification_pending',
      }),
    );
  });

  it('stores known notifications as pending and reports duplicates', async () => {
    process.env.TWITCH_EVENTSUB_SECRET = 'eventsub-test-secret';
    const receive = vi.fn().mockResolvedValue({ inserted: false });
    const service = serviceWith({
      resolveStreamerId: vi.fn().mockResolvedValue('streamer-1'),
      receive,
    });

    await expect(
      service.handle(signedRequest(payload({ event: {} }), 'notification')),
    ).resolves.toEqual({ kind: 'accepted', duplicate: true });
    expect(receive).toHaveBeenCalledWith(
      expect.objectContaining({
        processingStatus: 'pending',
        providerEventType: 'channel.follow',
      }),
    );
  });

  it('rejects a tampered payload before touching the database', async () => {
    process.env.TWITCH_EVENTSUB_SECRET = 'eventsub-test-secret';
    const receive = vi.fn();
    const service = serviceWith({
      resolveStreamerId: vi.fn(),
      receive,
    });
    const request = signedRequest(payload({ event: {} }), 'notification');

    await expect(
      service.handle({ ...request, rawBody: Buffer.from('{}') }),
    ).rejects.toMatchObject({ status: 403 });
    expect(receive).not.toHaveBeenCalled();
  });
});

function serviceWith(
  inboundEventStore: {
    resolveStreamerId: ReturnType<typeof vi.fn>;
    receive: ReturnType<typeof vi.fn>;
  },
  recordWebhookStatus = vi.fn().mockResolvedValue(true),
) {
  return new TwitchEventSubService({
    inboundEventStore,
    twitchEventSubStore: { recordWebhookStatus },
  } as never);
}

function payload(extra: Record<string, unknown>) {
  return {
    subscription: {
      id: 'subscription-1',
      type: 'channel.follow',
      version: '2',
      status: 'enabled',
      condition: { broadcaster_user_id: 'broadcaster-1' },
    },
    ...extra,
  };
}

function signedRequest(body: unknown, messageType: string) {
  const messageId = 'message-1';
  const messageTimestamp = '2026-09-20T00:00:00.000Z';
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = `sha256=${createHmac('sha256', 'eventsub-test-secret')
    .update(messageId)
    .update(messageTimestamp)
    .update(rawBody)
    .digest('hex')}`;
  return {
    messageId,
    messageTimestamp,
    messageSignature: signature,
    messageType,
    rawBody,
    body,
    now: new Date('2026-09-20T00:05:00.000Z'),
  };
}
