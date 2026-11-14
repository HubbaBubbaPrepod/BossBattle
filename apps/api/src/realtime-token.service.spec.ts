import { describe, expect, it } from 'vitest';
import {
  realtimeTokenLifetimeMs,
  signRealtimeToken,
  verifyRealtimeToken,
  type RealtimeTokenClaims,
} from './realtime-token.service.js';

const claims: RealtimeTokenClaims = {
  version: 1,
  purpose: 'overlay-realtime',
  streamerId: 'streamer-1',
  kind: 'boss-bar',
  expiresAt: 200,
  tokenId: 'token-1',
};

describe('realtime tokens', () => {
  it.each(['', '../other', ['weekly']].map((value) => [value]))(
    'rejects invalid signed widget scope %j',
    (leaderboardWidgetId) => {
      const token = signRealtimeToken(
        {
          ...claims,
          kind: 'leaderboard',
          leaderboardWidgetId,
        } as RealtimeTokenClaims,
        'secret',
      );
      expect(() => verifyRealtimeToken(token, 'secret', 100)).toThrow();
    },
  );
  it('rejects a widget scope on another overlay kind', () => {
    const token = signRealtimeToken(
      { ...claims, leaderboardWidgetId: 'weekly' } as RealtimeTokenClaims,
      'secret',
    );
    expect(() => verifyRealtimeToken(token, 'secret', 100)).toThrow();
  });
  it('round-trips valid signed claims', () => {
    const token = signRealtimeToken(claims, 'secret');
    expect(verifyRealtimeToken(token, 'secret', 100)).toEqual(claims);
  });

  it('keeps leaderboard scope in the signed realtime token', () => {
    const leaderboardClaims: RealtimeTokenClaims = {
      ...claims,
      kind: 'leaderboard',
      leaderboard: { period: '7-days', limit: 5 },
    };
    const token = signRealtimeToken(leaderboardClaims, 'secret');
    expect(verifyRealtimeToken(token, 'secret', 100)).toEqual(
      leaderboardClaims,
    );
  });

  it('accepts the alerts overlay kind', () => {
    const alertClaims: RealtimeTokenClaims = { ...claims, kind: 'alerts' };
    const token = signRealtimeToken(alertClaims, 'secret');
    expect(verifyRealtimeToken(token, 'secret', 100)).toEqual(alertClaims);
  });

  it('rejects tampering and expiration', () => {
    const token = signRealtimeToken(claims, 'secret');
    expect(() => verifyRealtimeToken(`${token}x`, 'secret', 100)).toThrow();
    expect(() => verifyRealtimeToken(token, 'secret', 200)).toThrow();
  });

  it('calculates the remaining server-side socket lifetime', () => {
    expect(realtimeTokenLifetimeMs(200, 150_000)).toBe(50_000);
    expect(realtimeTokenLifetimeMs(100, 150_000)).toBe(0);
  });
});
