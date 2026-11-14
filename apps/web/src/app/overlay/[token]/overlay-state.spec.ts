import { describe, expect, it } from 'vitest';
import {
  mergeBossPresentationSnapshot,
  readAlertEvent,
  reduceRealtimeEvent,
  type RealtimeEnvelope,
  type Snapshot,
} from './overlay-state';
import { overlayRealtimeEventNames } from './overlay-client';

const snapshot: Snapshot = {
  type: 'battle.snapshot.v1',
  schemaVersion: 1,
  overlayKind: 'boss-bar',
  battle: {
    id: 'battle-1',
    level: 1,
    status: 'active',
    maximumHp: '100',
    currentHp: '80',
    version: '2',
    sequence: '2',
  },
  leaderboard: null,
  latestSequence: '2',
  generatedAt: '2026-09-20T00:00:00.000Z',
};

function event(overrides: Partial<RealtimeEnvelope> = {}): RealtimeEnvelope {
  return {
    eventId: 'event-1',
    streamerId: 'streamer-1',
    type: 'battle.hit.v1',
    aggregateId: 'battle-1',
    aggregateVersion: '3',
    sequence: '3',
    payload: {
      battleId: 'battle-1',
      hit: { hpAfter: '65', sequence: '3' },
    },
    ...overrides,
  };
}

describe('overlay realtime state', () => {
  it('applies saved appearance from HTTP without reverting a concurrent hit', () => {
    const hit = reduceRealtimeEvent(snapshot, event());
    if (hit.action !== 'apply') throw new Error('Expected hit');
    const saved: Snapshot = {
      ...snapshot,
      generatedAt: '2026-09-20T00:00:01Z',
      battle: {
        ...snapshot.battle!,
        boss: {
          name: 'Saved boss',
          appearance: {
            accentColor: '#35d998',
            images: {},
            sounds: {},
            presentation: {
              visible: false,
              placement: 'below',
              eventOnly: true,
              eventDurationMs: 2500,
            },
          },
        },
      },
    };
    const merged = mergeBossPresentationSnapshot(hit.snapshot, saved);
    expect(merged).toMatchObject({
      latestSequence: '3',
      generatedAt: saved.generatedAt,
      battle: {
        currentHp: '65',
        maximumHp: '100',
        version: '3',
        sequence: '3',
        status: 'active',
        boss: saved.battle!.boss,
      },
    });
    expect(hit.snapshot.battle).not.toHaveProperty('boss');
  });

  it('does not attach an old boss presentation to the next battle', () => {
    const next = {
      ...snapshot,
      battle: { ...snapshot.battle!, id: 'battle-2' },
    };
    expect(mergeBossPresentationSnapshot(next, snapshot)).toBeUndefined();
    expect(
      mergeBossPresentationSnapshot({ ...snapshot, battle: null }, snapshot),
    ).toBeUndefined();
  });

  it('does not depend on synchronized clocks between API servers', () => {
    expect(
      mergeBossPresentationSnapshot(
        { ...snapshot, generatedAt: '2026-09-20T00:00:02Z' },
        snapshot,
      ),
    ).toBe(snapshot);
  });

  it('accepts a fully newer HTTP snapshot and removes cleared presentation fields', () => {
    const incoming = {
      ...snapshot,
      latestSequence: '4',
      battle: { ...snapshot.battle!, currentHp: '50', sequence: '4' },
    };
    expect(mergeBossPresentationSnapshot(snapshot, incoming)).toBe(incoming);
    const current = {
      ...snapshot,
      latestSequence: '3',
      battle: { ...snapshot.battle!, boss: { name: 'Removed' } },
    };
    expect(
      mergeBossPresentationSnapshot(current, snapshot)?.battle,
    ).not.toHaveProperty('boss');
  });

  it('rejects malformed sequences and non-boss snapshots', () => {
    expect(
      mergeBossPresentationSnapshot(snapshot, {
        ...snapshot,
        latestSequence: 'bad',
      }),
    ).toBeUndefined();
    expect(
      mergeBossPresentationSnapshot(snapshot, {
        ...snapshot,
        overlayKind: 'alerts',
      }),
    ).toBeUndefined();
  });

  it('subscribes the OBS client to ephemeral alert tests', () => {
    expect(overlayRealtimeEventNames).toContain('overlay.alert.test.v1');
  });

  it('applies the next ordered hit', () => {
    expect(reduceRealtimeEvent(snapshot, event())).toMatchObject({
      action: 'apply',
      animateHit: true,
      snapshot: {
        latestSequence: '3',
        battle: { currentHp: '65', version: '3', sequence: '3' },
      },
    });
  });

  it('refreshes on a sequence gap or malformed event', () => {
    expect(reduceRealtimeEvent(snapshot, event({ sequence: '4' }))).toEqual({
      action: 'refresh',
    });
    expect(
      reduceRealtimeEvent(snapshot, event({ sequence: 'not-a-number' })),
    ).toEqual({ action: 'refresh' });
    expect(
      reduceRealtimeEvent(snapshot, event({ payload: { invalid: true } })),
    ).toEqual({ action: 'refresh' });
  });

  it('ignores duplicates, stale events, and events for an old battle', () => {
    expect(reduceRealtimeEvent(snapshot, event({ sequence: '2' }))).toEqual({
      action: 'ignore',
    });
    expect(reduceRealtimeEvent(snapshot, event({ sequence: '1' }))).toEqual({
      action: 'ignore',
    });
    expect(
      reduceRealtimeEvent(snapshot, event({ aggregateId: 'old-battle' })),
    ).toEqual({ action: 'ignore' });
  });

  it('always refreshes when a new battle starts', () => {
    expect(
      reduceRealtimeEvent(
        snapshot,
        event({
          type: 'battle.started.v1',
          aggregateId: 'battle-2',
          sequence: '0',
        }),
      ),
    ).toEqual({ action: 'refresh' });
  });

  it('extracts a safe on-screen alert from an enriched hit event', () => {
    expect(
      readAlertEvent(
        event({
          payload: {
            battleId: 'battle-1',
            hit: {
              source: 'channel_points',
              effectiveDamage: '15',
              hpAfter: '65',
              occurredAt: '2026-09-20T00:00:03.000Z',
            },
            actor: {
              displayName: 'Viewer One',
              avatarUrl: 'https://example.com/avatar.png',
            },
          },
        }),
      ),
    ).toEqual({
      id: 'event-1',
      source: 'channel_points',
      displayName: 'Viewer One',
      avatarUrl: 'https://example.com/avatar.png',
      effectiveDamage: '15',
      occurredAt: '2026-09-20T00:00:03.000Z',
    });
  });

  it('extracts a test event without treating it as battle damage', () => {
    const testEvent = event({
      type: 'overlay.alert.test.v1',
      sequence: '0',
      payload: {
        hit: {
          source: 'follow',
          effectiveDamage: '100',
          occurredAt: '2026-09-20T00:00:03.000Z',
        },
        actor: { displayName: 'TEST_RAIDER' },
      },
    });

    expect(readAlertEvent(testEvent)).toMatchObject({
      source: 'follow',
      displayName: 'TEST_RAIDER',
      effectiveDamage: '100',
    });
    expect(reduceRealtimeEvent(snapshot, testEvent)).toEqual({
      action: 'ignore',
    });
  });

  it('keeps donation amount and only safe audio-message URLs', () => {
    const payload = {
      hit: {
        source: 'donation',
        effectiveDamage: '200',
        amountMinor: '5000',
        currency: 'USD',
        occurredAt: '2026-09-20T00:00:03.000Z',
      },
      actor: { displayName: 'Viewer One' },
      donorMessage: 'Finish him!',
      audioMessageUrl: '/api/v1/public/media/voice-test',
    };
    expect(readAlertEvent(event({ payload }))).toMatchObject({
      amountMinor: '5000',
      currency: 'USD',
      donorMessage: 'Finish him!',
      audioMessageUrl: '/api/v1/public/media/voice-test',
    });
    expect(
      readAlertEvent(
        event({
          payload: { ...payload, audioMessageUrl: 'javascript:alert(1)' },
        }),
      ),
    ).not.toHaveProperty('audioMessageUrl');
    expect(
      readAlertEvent(
        event({ payload: { ...payload, donorMessage: 'x'.repeat(501) } }),
      ),
    ).not.toHaveProperty('donorMessage');
  });

  it('extracts a targeted OBS test without treating target ids as live data', () => {
    const hit = {
      source: 'donation',
      effectiveDamage: '100',
      occurredAt: '2026-09-28T00:00:00.000Z',
      groupId: 'main',
      variationId: 'donation-basic',
    };
    const payload = { hit, actor: { displayName: 'TEST_RAIDER' } };
    expect(
      readAlertEvent(event({ type: 'overlay.alert.test.v1', payload })),
    ).toMatchObject({ testGroupId: 'main', testVariationId: 'donation-basic' });
    expect(readAlertEvent(event({ payload }))).not.toHaveProperty(
      'testGroupId',
    );
  });

  it('rejects malformed and unsupported alert payloads', () => {
    expect(readAlertEvent(event({ payload: { hit: {} } }))).toBeUndefined();
    expect(
      readAlertEvent(
        event({
          payload: {
            hit: {
              source: 'development',
              effectiveDamage: '15',
              occurredAt: '2026-09-20T00:00:03.000Z',
            },
            actor: { displayName: 'Viewer One' },
          },
        }),
      ),
    ).toBeUndefined();
  });
});
