import { describe, expect, it, vi } from 'vitest';
import { OverlayService } from './overlay.service.js';

describe('OverlayService', () => {
  it('exchanges a valid long-lived key for public state and a short token', async () => {
    const resolve = vi.fn().mockResolvedValue({
      keyId: 'key-1',
      streamerId: 'streamer-1',
      publicSlug: 'tester',
      twitchDisplayName: 'Tester',
      kind: 'boss-bar',
    });
    const getActiveBattle = vi.fn().mockResolvedValue({
      id: 'battle-1',
      sequence: '3',
    });
    const service = new OverlayService(
      { overlayKeyStore: { resolve } } as never,
      { getActiveBattle } as never,
      {
        issue: vi.fn().mockReturnValue({
          token: 'short-token',
          expiresAt: '2026-09-19T18:02:00.000Z',
        }),
      } as never,
    );

    await expect(
      service.bootstrap('long-token', 'boss-bar'),
    ).resolves.toMatchObject({
      overlayKind: 'boss-bar',
      streamer: { publicSlug: 'tester' },
      snapshot: { latestSequence: '3' },
      realtime: { token: 'short-token', namespace: '/realtime' },
    });
  });

  it('does not reveal whether an invalid key ever existed', async () => {
    const service = new OverlayService(
      {
        overlayKeyStore: { resolve: vi.fn().mockResolvedValue(undefined) },
      } as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.bootstrap('invalid', 'boss-bar'),
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it('builds a scoped leaderboard and signs the same scope for realtime', async () => {
    const getActiveBattle = vi.fn().mockResolvedValue(null);
    const getStreamerLeaderboard = vi.fn().mockResolvedValue({
      battleId: '7-days',
      entries: [],
    });
    const issue = vi.fn().mockReturnValue({
      token: 'short-token',
      expiresAt: '2026-09-19T18:02:00.000Z',
    });
    const service = new OverlayService(
      {
        overlayKeyStore: {
          resolve: vi.fn().mockResolvedValue({
            keyId: 'key-1',
            streamerId: 'streamer-1',
            publicSlug: 'tester',
            twitchDisplayName: 'Tester',
            kind: 'leaderboard',
          }),
        },
      } as never,
      { getActiveBattle, getStreamerLeaderboard } as never,
      { issue } as never,
    );

    const options = { period: '7-days', limit: 5 } as const;
    await service.bootstrap('long-token', 'leaderboard', options);

    expect(getStreamerLeaderboard).toHaveBeenCalledWith(
      'streamer-1',
      '7-days',
      5,
      expect.any(String),
    );
    expect(issue).toHaveBeenCalledWith(
      'streamer-1',
      'leaderboard',
      options,
      undefined,
      'key-1',
    );
  });

  it('returns persisted alert settings to the OBS bootstrap', async () => {
    const document = { schemaVersion: 1, variants: {} };
    const service = new OverlayService(
      {
        overlayKeyStore: {
          resolve: vi.fn().mockResolvedValue({
            keyId: 'key-1',
            streamerId: 'streamer-1',
            publicSlug: 'tester',
            twitchDisplayName: 'Tester',
            kind: 'alerts',
          }),
        },
        alertWidgetStore: {
          getOrCreate: vi.fn().mockResolvedValue({ document, version: 7n }),
        },
      } as never,
      { getActiveBattle: vi.fn().mockResolvedValue(null) } as never,
      {
        issue: vi.fn().mockReturnValue({
          token: 'short-token',
          expiresAt: '2026-09-19T18:02:00.000Z',
        }),
      } as never,
    );

    await expect(
      service.bootstrap('long-token', 'alerts'),
    ).resolves.toMatchObject({
      alertWidget: { document, version: '7' },
    });
  });

  it('uses the saved leaderboard variant for OBS and realtime', async () => {
    const issue = vi.fn().mockReturnValue({
      token: 'short-token',
      expiresAt: '2026-09-19T18:02:00.000Z',
    });
    const getStreamerLeaderboard = vi
      .fn()
      .mockResolvedValue({ battleId: 'all-time', entries: [] });
    const widget = {
      id: 'lifetime',
      name: 'ТОП ЗА ВСЁ ВРЕМЯ',
      period: 'all-time',
      limit: 8,
      style: { titleColor: '#ffffff' },
      display: { mode: 'ticker', durationSeconds: 8 },
    };
    const service = new OverlayService(
      {
        overlayKeyStore: {
          resolve: vi.fn().mockResolvedValue({
            keyId: 'key-1',
            streamerId: 'streamer-1',
            publicSlug: 'tester',
            twitchDisplayName: 'Tester',
            kind: 'leaderboard',
          }),
        },
        leaderboardWidgetStore: {
          getOrCreate: vi.fn().mockResolvedValue({
            document: { schemaVersion: 1, widgets: [widget] },
            version: 2n,
          }),
        },
      } as never,
      {
        getActiveBattle: vi.fn().mockResolvedValue(null),
        getStreamerLeaderboard,
      } as never,
      { issue } as never,
    );

    await expect(
      service.bootstrap('long-token', 'leaderboard', undefined, 'lifetime'),
    ).resolves.toMatchObject({
      leaderboardWidget: {
        id: 'lifetime',
        name: widget.name,
        version: '2',
        display: { mode: 'ticker', durationSeconds: 8 },
      },
    });
    expect(issue).toHaveBeenCalledWith(
      'streamer-1',
      'leaderboard',
      {
        period: 'all-time',
        limit: 8,
      },
      'lifetime',
      'key-1',
    );
    expect(getStreamerLeaderboard).toHaveBeenCalledWith(
      'streamer-1',
      'all-time',
      8,
      undefined,
    );
  });
});
