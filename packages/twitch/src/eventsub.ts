import { createHmac, timingSafeEqual } from 'node:crypto';

export class EventSubVerificationError extends Error {
  public constructor(
    public readonly code:
      | 'invalid_eventsub_timestamp'
      | 'stale_eventsub_message'
      | 'invalid_eventsub_signature',
  ) {
    super(code);
    this.name = 'EventSubVerificationError';
  }
}

export function verifyEventSubMessage(input: {
  secret: string;
  messageId: string;
  timestamp: string;
  signature: string;
  rawBody: Uint8Array;
  now?: Date;
  replayWindowMs?: number;
}): void {
  const messageTime = Date.parse(input.timestamp);
  if (Number.isNaN(messageTime)) {
    throw new EventSubVerificationError('invalid_eventsub_timestamp');
  }
  const now = (input.now ?? new Date()).getTime();
  const replayWindowMs = input.replayWindowMs ?? 10 * 60 * 1_000;
  if (Math.abs(now - messageTime) > replayWindowMs) {
    throw new EventSubVerificationError('stale_eventsub_message');
  }

  const expected = createHmac('sha256', input.secret)
    .update(input.messageId, 'utf8')
    .update(input.timestamp, 'utf8')
    .update(input.rawBody)
    .digest();
  const supplied = decodeSignature(input.signature);
  if (
    supplied === undefined ||
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  ) {
    throw new EventSubVerificationError('invalid_eventsub_signature');
  }
}

function decodeSignature(value: string): Buffer | undefined {
  if (!/^sha256=[0-9a-f]{64}$/i.test(value)) return undefined;
  return Buffer.from(value.slice('sha256='.length), 'hex');
}
