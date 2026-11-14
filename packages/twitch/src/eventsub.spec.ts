import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  EventSubVerificationError,
  verifyEventSubMessage,
} from './eventsub.js';

describe('verifyEventSubMessage', () => {
  const secret = 'eventsub-test-secret';
  const messageId = 'message-1';
  const timestamp = '2026-09-20T00:00:00.000Z';
  const rawBody = Buffer.from('{"event":{"user_id":"viewer-1"}}');

  it('accepts the exact signed raw request body', () => {
    expect(() =>
      verifyEventSubMessage({
        secret,
        messageId,
        timestamp,
        rawBody,
        signature: sign(secret, messageId, timestamp, rawBody),
        now: new Date('2026-09-20T00:05:00.000Z'),
      }),
    ).not.toThrow();
  });

  it('rejects body tampering and stale delivery', () => {
    expect(() =>
      verifyEventSubMessage({
        secret,
        messageId,
        timestamp,
        rawBody: Buffer.from('{}'),
        signature: sign(secret, messageId, timestamp, rawBody),
        now: new Date('2026-09-20T00:05:00.000Z'),
      }),
    ).toThrowError(EventSubVerificationError);
    expect(() =>
      verifyEventSubMessage({
        secret,
        messageId,
        timestamp,
        rawBody,
        signature: sign(secret, messageId, timestamp, rawBody),
        now: new Date('2026-09-20T00:11:00.001Z'),
      }),
    ).toThrow('stale_eventsub_message');
  });
});

function sign(
  secret: string,
  messageId: string,
  timestamp: string,
  rawBody: Uint8Array,
): string {
  return `sha256=${createHmac('sha256', secret)
    .update(messageId)
    .update(timestamp)
    .update(rawBody)
    .digest('hex')}`;
}
