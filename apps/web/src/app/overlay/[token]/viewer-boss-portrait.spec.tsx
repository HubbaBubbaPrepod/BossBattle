import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BossBar } from './overlay-client';
import type { Snapshot } from './overlay-state';
import {
  readViewerAvatarUrl,
  ViewerBossPortrait,
} from './viewer-boss-portrait';

describe('viewer boss portrait', () => {
  it('uses the viewer portrait in the actual full-page boss renderer', () => {
    const snapshot: Snapshot = {
      type: 'battle.snapshot.v1',
      schemaVersion: 1,
      overlayKind: 'boss-bar',
      latestSequence: '1',
      generatedAt: '2026-10-02T00:00:00Z',
      leaderboard: null,
      battle: {
        id: 'viewer-battle',
        level: 1,
        status: 'active',
        maximumHp: '700',
        currentHp: '600',
        version: '1',
        sequence: '1',
        boss: {
          name: 'ViewerHero',
          viewerTwitchUserId: '12345',
          viewerAvatarUrl: 'https://example.com/avatar.png',
        },
      },
    };
    const html = renderToStaticMarkup(
      <BossBar snapshot={snapshot} connection="connected" hitPulse={0} />,
    );
    expect(html).toContain('data-placement="above"');
    expect(html).toContain('data-visible="true"');
    expect(html).toContain('src="https://example.com/avatar.png"');
    expect(html).toContain('ViewerHero');
    expect(html).toContain('700 HP');
    expect(html).not.toContain('defaultBossSprite');
  });
  it('accepts HTTPS portraits but rejects executable, local and credential-bearing URLs', () => {
    expect(readViewerAvatarUrl('https://static-cdn.jtvnw.net/avatar.png')).toBe(
      'https://static-cdn.jtvnw.net/avatar.png',
    );
    for (const url of [
      undefined,
      '',
      '/avatar.png',
      'http://example.com/a',
      'javascript:alert(1)',
      'data:image/png;base64,AA',
      'https://user:secret@example.com/a',
    ]) {
      expect(readViewerAvatarUrl(url)).toBeUndefined();
    }
  });
  it('renders the viewer portrait with no referrer, not a bundled demon', () => {
    const html = renderToStaticMarkup(
      <ViewerBossPortrait
        name="Viewer"
        avatarUrl="https://example.com/avatar.png"
      />,
    );
    expect(html).toContain('src="https://example.com/avatar.png"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).not.toContain('defaultBossSprite');
  });
  it('falls back to a safely escaped Unicode initial without an image', () => {
    const html = renderToStaticMarkup(
      <ViewerBossPortrait name=" <Viewer>" avatarUrl="javascript:alert(1)" />,
    );
    expect(html).toContain('&lt;');
    expect(html).not.toContain('<img');
    expect(
      renderToStaticMarkup(<ViewerBossPortrait name="😀Viewer" />),
    ).toContain('😀');
    expect(renderToStaticMarkup(<ViewerBossPortrait name="  " />)).toContain(
      '?',
    );
  });
});
