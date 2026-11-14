import { describe, expect, it } from 'vitest';
import { readLeaderboardTestFrame } from './leaderboard-test-frame';
const entries = [
  {
    participantId: 'test-1',
    rank: 1,
    displayName: 'TEST_RAIDER_1',
    effectiveDamage: '25000',
  },
];
const payload = { widgetId: 'weekly', durationMs: 10000, entries };
describe('remote leaderboard test frame', () => {
  it('accepts test entries only for the selected widget without altering the input', () => {
    const before = structuredClone(payload);
    expect(readLeaderboardTestFrame(payload, 'weekly')).toEqual({
      entries,
      durationMs: 10000,
    });
    expect(payload).toEqual(before);
    expect(readLeaderboardTestFrame(payload, 'lifetime')).toBeUndefined();
    expect(readLeaderboardTestFrame(payload, undefined)).toBeUndefined();
  });
  it.each(
    [
      null,
      {},
      { ...payload, durationMs: 0 },
      { ...payload, durationMs: Infinity },
      { ...payload, entries: [{ ...entries[0], effectiveDamage: 'oops' }] },
      { ...payload, entries: [{ ...entries[0], rank: 0 }] },
    ].map((value) => [value]),
  )('ignores malformed frames %j', (value) => {
    expect(readLeaderboardTestFrame(value, 'weekly')).toBeUndefined();
  });
});
