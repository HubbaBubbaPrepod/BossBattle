import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LeaderboardBoard } from './leaderboard-board';
import { defaultLeaderboardStyle } from './leaderboard-widget-types';

const entries = [
  {
    participantId: 'a',
    rank: 1,
    displayName: 'ALPHA',
    effectiveDamage: '9007199254740993',
  },
  { participantId: 'b', rank: 2, displayName: 'BETA', effectiveDamage: '25' },
  { participantId: 'c', rank: 3, displayName: 'GAMMA', effectiveDamage: '10' },
];
const props = {
  entries,
  period: '7-days' as const,
  limit: 2,
  style: defaultLeaderboardStyle,
  assetOrigin: 'http://localhost:3001',
};
describe('leaderboard display modes', () => {
  it('can remove the title while keeping the leaderboard rows', () => {
    const html = renderToStaticMarkup(
      <LeaderboardBoard {...props} title="OPTIONAL TITLE"
        style={{ ...defaultLeaderboardStyle, showTitle: false }} />,
    );
    expect(html).not.toContain('<header');
    expect(html).not.toContain('OPTIONAL TITLE');
    expect(html).toContain('ALPHA');
  });
  it('starts a slider with one participant, respecting the limit', () => {
    const html = renderToStaticMarkup(
      <LeaderboardBoard
        {...props}
        display={{ mode: 'slider', durationSeconds: 2 }}
      />,
    );
    expect(html).toContain('ALPHA');
    expect(html).not.toContain('BETA');
    expect(html).not.toContain('GAMMA');
  });
  it('duplicates the ticker track for a continuous loop but hides the duplicate from accessibility', () => {
    const html = renderToStaticMarkup(
      <LeaderboardBoard
        {...props}
        display={{ mode: 'ticker', durationSeconds: 8 }}
      />,
    );
    expect(html.match(/ALPHA/g)).toHaveLength(2);
    expect(html.match(/BETA/g)).toHaveLength(2);
    expect(html).not.toContain('GAMMA');
    expect(html).toContain('aria-hidden="true"');
  });
  it('keeps legacy lists and credit entries in rank order with exact large damage', () => {
    for (const display of [
      undefined,
      { mode: 'credits' as const, durationSeconds: 8 },
    ]) {
      const html = renderToStaticMarkup(
        <LeaderboardBoard {...props} display={display} />,
      );
      expect(html.indexOf('ALPHA')).toBeLessThan(html.indexOf('BETA'));
      expect(html).not.toContain('GAMMA');
      expect(html).toMatch(
        /9[\s\u00a0]007[\s\u00a0]199[\s\u00a0]254[\s\u00a0]740[\s\u00a0]993/,
      );
    }
  });
});
