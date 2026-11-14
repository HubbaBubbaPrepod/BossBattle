import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  parseRealtimeEnvelope,
  waitForRedisDisconnect,
} from './realtime-subscriber.service.js';

describe('realtime subscriber', () => {
  it('accepts versioned streamer envelopes', () => {
    const envelope = {
      eventId: 'event-1',
      streamerId: 'streamer-1',
      type: 'battle.hit.v1',
      schemaVersion: 1,
      aggregateType: 'battle',
      aggregateId: 'battle-1',
      aggregateVersion: '2',
      sequence: '1',
      occurredAt: '2026-09-19T18:00:00.000Z',
      payload: { damage: '10' },
    };
    expect(parseRealtimeEnvelope(JSON.stringify(envelope))).toEqual(envelope);
  });

  it('drops malformed messages', () => {
    expect(parseRealtimeEnvelope('not-json')).toBeUndefined();
    expect(
      parseRealtimeEnvelope(JSON.stringify({ eventId: 'missing-fields' })),
    ).toBeUndefined();
  });

  it.each(['error', 'end'] as const)(
    'reconnects after the Redis %s signal',
    async (event) => {
      const source = new EventEmitter();
      const disconnected = waitForRedisDisconnect(source);
      source.emit(event, new Error('Redis unavailable'));
      await expect(disconnected).resolves.toBeUndefined();
      expect(source.listenerCount('error')).toBe(0);
      expect(source.listenerCount('end')).toBe(0);
    },
  );
});
