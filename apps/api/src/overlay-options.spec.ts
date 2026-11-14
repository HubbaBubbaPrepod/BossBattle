import { describe, expect, it } from 'vitest';
import { parseLeaderboardOverlayOptions } from './overlay-options.js';

describe('leaderboard overlay options', () => {
  it('uses stable defaults and accepts supported periods', () => {
    expect(parseLeaderboardOverlayOptions(undefined, undefined)).toEqual({
      period: 'current-boss',
      limit: 10,
    });
    expect(parseLeaderboardOverlayOptions('7-days', '5')).toEqual({
      period: '7-days',
      limit: 5,
    });
  });

  it('rejects unsupported periods and unsafe limits', () => {
    expect(() => parseLeaderboardOverlayOptions('month', '5')).toThrow();
    expect(() => parseLeaderboardOverlayOptions('all-time', '0')).toThrow();
    expect(() => parseLeaderboardOverlayOptions('all-time', '26')).toThrow();
  });
});
