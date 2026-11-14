import { describe, expect, it, vi } from 'vitest';
import {
  OverlayKeysController,
  buildAlertTestEnvelope,
  buildBossTestEnvelope,
  parseBossTestKind,
  parseAlertTestSource,
  parseOverlayKind,
} from './overlay.controller.js';

describe('overlay kind parsing', () => {
  it('accepts every supported read-only overlay', () => {
    expect(parseOverlayKind('boss-bar')).toBe('boss-bar');
    expect(parseOverlayKind('leaderboard')).toBe('leaderboard');
    expect(parseOverlayKind('alerts')).toBe('alerts');
  });

  it('rejects unknown overlay kinds', () => {
    expect(() => parseOverlayKind('dashboard')).toThrow();
  });
});

describe('boss overlay tests', () => {
  it('builds an ephemeral hit event for the OBS boss-bar source', () => {
    expect(parseBossTestKind('hit')).toBe('hit');
    expect(parseBossTestKind('death')).toBe('death');
    expect(() => parseBossTestKind('spawn')).toThrow();
    expect(
      buildBossTestEnvelope('streamer-1', 'hit', 'TEST BOSS', {
        accentColor: '#ff3b20',
        images: {
          hit: '/api/v1/public/media/00000000-0000-0000-0000-000000000001.png',
        },
        sounds: {},
      }),
    ).toMatchObject({
      streamerId: 'streamer-1',
      type: 'overlay.boss.test.v1',
      sequence: '0',
      payload: { kind: 'hit', name: 'TEST BOSS' },
    });
  });

  it('broadcasts a draft preview only to the boss-bar overlay', async () => {
    const broadcastToOverlay = vi.fn().mockResolvedValue(1);
    const controller = new OverlayKeysController(
      {} as never,
      {} as never,
      { broadcastToOverlay } as never,
    );
    const result = await controller.testBoss(
      { streamerId: 'streamer-1' } as never,
      {
        kind: 'death',
        name: 'TEST BOSS',
        preview: { maximumHp: '7777', level: 5 },
        appearance: { accentColor: '#ff3b20', images: {}, sounds: {} },
      },
    );
    expect(result.delivered).toBe(1);
    expect(broadcastToOverlay).toHaveBeenCalledWith(
      'streamer-1',
      'boss-bar',
      expect.objectContaining({
        type: 'overlay.boss.test.v1',
        payload: expect.objectContaining({
          preview: { maximumHp: '7777', level: 5 },
        }),
      }),
    );
  });

  it.each([
    null,
    {},
    { maximumHp: '0', level: 1 },
    { maximumHp: '9223372036854775808', level: 1 },
    { maximumHp: '100', level: 0 },
    { maximumHp: '100', level: 1001 },
    { maximumHp: '100', level: 1.5 },
  ])(
    'rejects invalid preview context before broadcasting (%j)',
    async (preview) => {
      const broadcastToOverlay = vi.fn();
      const controller = new OverlayKeysController(
        {} as never,
        {} as never,
        { broadcastToOverlay } as never,
      );
      await expect(
        controller.testBoss({ streamerId: 'streamer-1' } as never, {
          kind: 'hit',
          name: 'Boss',
          preview,
          appearance: { accentColor: '#123456', images: {}, sounds: {} },
        }),
      ).rejects.toThrow();
      expect(broadcastToOverlay).not.toHaveBeenCalled();
    },
  );
});

describe('alert tests', () => {
  it('accepts supported sources and builds an ephemeral overlay event', () => {
    expect(parseAlertTestSource('channel_points')).toBe('channel_points');
    expect(
      buildAlertTestEnvelope(
        'streamer-1',
        'channel_points',
        '2026-09-27T12:00:00.000Z',
      ),
    ).toMatchObject({
      streamerId: 'streamer-1',
      type: 'overlay.alert.test.v1',
      sequence: '0',
      payload: {
        hit: {
          source: 'channel_points',
          effectiveDamage: '2500',
          occurredAt: '2026-09-27T12:00:00.000Z',
        },
        actor: { displayName: 'TEST_RAIDER' },
      },
    });
  });

  it('rejects unsupported sources', () => {
    expect(() => parseAlertTestSource('development')).toThrow();
  });

  it('sends a monetary amount with donation tests', () => {
    expect(buildAlertTestEnvelope('streamer-1', 'donation')).toMatchObject({
      payload: { hit: { source: 'donation', amountMinor: '5000' } },
    });
  });

  it('targets a group and variation when testing in OBS', () => {
    expect(
      buildAlertTestEnvelope(
        'streamer-1',
        'donation',
        '2026-09-27T12:00:00.000Z',
        { groupId: 'main', variationId: 'donation-basic' },
      ),
    ).toMatchObject({
      payload: { hit: { groupId: 'main', variationId: 'donation-basic' } },
    });
  });
});
