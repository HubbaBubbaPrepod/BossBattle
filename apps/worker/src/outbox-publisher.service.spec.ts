import { describe, expect, it } from 'vitest';
import {
  createRealtimeEnvelope,
  retryDelayMs,
} from './outbox-publisher.service.js';

describe('outbox publisher', () => {
  it('creates a JSON-safe envelope with a stable event id', () => {
    const envelope = createRealtimeEnvelope({
      id: 'event-1',
      streamerId: 'streamer-1',
      aggregateType: 'battle',
      aggregateId: 'battle-1',
      aggregateVersion: 42n,
      eventType: 'battle.hit.v1',
      schemaVersion: 1,
      payload: { damage: '500' },
      createdAt: '2026-09-19T17:00:00.000Z',
      attemptCount: 1,
    });
    expect(envelope).toMatchObject({
      eventId: 'event-1',
      streamerId: 'streamer-1',
      aggregateVersion: '42',
      sequence: '42',
      payload: { damage: '500' },
    });
    expect(() => JSON.stringify(envelope)).not.toThrow();
  });

  it('uses capped exponential retry delays', () => {
    expect(retryDelayMs(1)).toBe(1_000);
    expect(retryDelayMs(2)).toBe(2_000);
    expect(retryDelayMs(20)).toBe(60_000);
  });
});
