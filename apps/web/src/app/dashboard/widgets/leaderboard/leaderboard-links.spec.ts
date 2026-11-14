import { describe, expect, it } from 'vitest';
import {
  normalizeLeaderboardUrl,
  maskLeaderboardUrl,
} from './leaderboard-links';
const origin = 'http://localhost:3000';
const token = 'a'.repeat(43);
const base = `${origin}/overlay/${token}/leaderboard`;
describe('leaderboard OBS links', () => {
  it.each([
    'broken',
    'javascript:alert(1)',
    `https://other.example/overlay/${token}/leaderboard`,
    `${origin}/overlay/${token}/alerts`,
    `${origin}/overlay/short/leaderboard`,
    `${origin}/dashboard`,
  ])('ignores invalid stored URL %s', (value) => {
    expect(normalizeLeaderboardUrl(value, origin)).toBe('');
  });
  it('retains a valid local source while removing query and fragment from the base URL', () => {
    expect(
      normalizeLeaderboardUrl(`${base}?widgetId=old#fragment`, origin),
    ).toBe(base);
    expect(normalizeLeaderboardUrl(null, origin)).toBe('');
  });
  it('masks only the key while keeping the selected widget visible and the input unchanged', () => {
    const url = `${base}?widgetId=weekly`;
    expect(maskLeaderboardUrl(url)).toBe(
      `${origin}/overlay/••••••••/leaderboard?widgetId=weekly`,
    );
    expect(maskLeaderboardUrl(url)).not.toContain(token);
    expect(url).toContain(token);
    expect(maskLeaderboardUrl('')).toBe('');
  });
});
