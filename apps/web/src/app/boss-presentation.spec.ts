import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BossBar } from './overlay/[token]/overlay-client';
import type { Snapshot } from './overlay/[token]/overlay-state';
import {
  defaultBossPresentation,
  isBossSpriteVisible,
} from './boss-presentation';

describe('OBS boss visibility', () => {
  const render = (
    visible: boolean,
    eventOnly: boolean,
    placement: typeof defaultBossPresentation.placement,
    eventActive = false,
    images: Partial<Record<'idle' | 'hit' | 'death', string>> = {},
    eventKind: 'hit' | 'death' = 'hit',
    customBar = false,
  ) => {
    const battle: NonNullable<Snapshot['battle']> = {
      id: 'visibility-test',
      level: 1,
      status: 'active',
      currentHp: '800',
      maximumHp: '1000',
      version: '1',
      sequence: '1',
      boss: {
        name: 'Visible HP',
        appearance: {
          accentColor: '#35d998',
          images,
          sounds: {},
          spriteLayers: [{ id: 'main', kind: 'boss', imageFit: 'cover' }],
          ...(customBar
            ? {
                hpBar: {
                  mode: 'advanced' as const,
                  canvas: { aspectRatio: '16:9' as const, safeArea: 0 },
                  layers: [{ id: 'fill', type: 'fill', color: '#35d998' }],
                  animations: {},
                  accessibility: {
                    highContrast: false,
                    reducedMotionFallback: true,
                  },
                },
              }
            : {}),
          presentation: {
            ...defaultBossPresentation,
            visible,
            eventOnly,
            placement,
          },
        },
      },
    };
    const snapshot: Snapshot = {
      type: 'battle.snapshot.v1',
      schemaVersion: 1,
      overlayKind: 'boss-bar',
      latestSequence: '1',
      generatedAt: '2026-10-02T00:00:00Z',
      leaderboard: null,
      battle,
    };
    return renderToStaticMarkup(
      createElement(BossBar, {
        snapshot,
        connection: 'connected',
        hitPulse: 0,
        ...(eventActive ? { effectFrame: { battle, kind: eventKind } } : {}),
      }),
    );
  };
  it('keeps the HP bar rendered in every placement while the event-only sprite is hidden', () => {
    for (const placement of ['above', 'below', 'left', 'right'] as const) {
      const html = render(true, true, placement);
      expect(html).toContain(`data-placement="${placement}"`);
      expect(html).toContain('data-visible="false"');
      expect(html).toContain('Visible HP');
      expect(html).toContain('clip-path:inset(0 20% 0 0)');
    }
  });
  it('shows the sprite during an OBS effect but respects explicit disabling', () => {
    expect(render(true, true, 'above', true)).toContain('data-visible="true"');
    expect(render(false, true, 'above', true)).toContain(
      'data-visible="false"',
    );
    expect(render(true, false, 'above')).toContain('data-visible="true"');
  });
  it.each([false, true])(
    'uses the bar-only layout only for explicitly disabled sprites (custom bar: %s)',
    (customBar) => {
      for (const placement of ['above', 'below', 'left', 'right'] as const) {
        const disabled = render(
          false,
          false,
          placement,
          false,
          {},
          'hit',
          customBar,
        );
        expect(disabled).toContain('data-sprite-enabled="false"');
        expect(disabled).toContain('data-visible="false"');
        expect(disabled).toContain(`data-placement="${placement}"`);
        const waitingForHit = render(
          true,
          true,
          placement,
          false,
          {},
          'hit',
          customBar,
        );
        expect(waitingForHit).toContain('data-sprite-enabled="true"');
        expect(waitingForHit).toContain('data-visible="false"');
      }
    },
  );
  it.each(['hit', 'death'] as const)(
    'exposes the %s character reaction independently from HP-bar animation',
    (kind) => {
      expect(render(true, false, 'above', true, {}, kind)).toContain(
        `data-boss-reaction="${kind}"`,
      );
    },
  );
  it('does not play a character reaction for an idle snapshot', () => {
    expect(render(true, false, 'above')).toContain('data-boss-reaction="idle"');
  });
  it.each(['hit', 'death'] as const)(
    'selects the saved %s artwork from the effect state without an image override',
    (kind) => {
      const images = {
        idle: '/idle.png',
        hit: '/hit.gif',
        death: '/death.webp',
      };
      const html = render(true, false, 'above', true, images, kind);
      expect(html).toContain(images[kind]);
      expect(html).not.toContain('src="http://localhost:3001/idle.png"');
      expect(html).toContain(`data-sprite-state="${kind}"`);
      expect(html).toContain('object-fit:cover');
    },
  );
  it.each(['hit', 'death'] as const)(
    'falls back to idle rather than another event artwork when %s is missing',
    (kind) => {
      const images = {
        idle: '/idle.png',
        [kind === 'hit' ? 'death' : 'hit']: '/other-event.gif',
      };
      const html = render(true, false, 'above', true, images, kind);
      expect(html).toContain('/idle.png');
      expect(html).not.toContain('/other-event.gif');
    },
  );
  it('keeps legacy bosses visible and hides explicitly disabled bosses even during a test', () => {
    expect(isBossSpriteVisible(undefined, false)).toBe(true);
    expect(
      isBossSpriteVisible({ ...defaultBossPresentation, visible: false }, true),
    ).toBe(false);
  });
  it('shows an event-only boss only during the event window', () => {
    const settings = { ...defaultBossPresentation, eventOnly: true };
    expect(isBossSpriteVisible(settings, false)).toBe(false);
    expect(isBossSpriteVisible(settings, true)).toBe(true);
    expect(isBossSpriteVisible(settings, false)).toBe(false);
  });
  it('uses the same above-bar layout for a legacy boss without explicit presentation', () => {
    const snapshot: Snapshot = {
      type: 'battle.snapshot.v1',
      schemaVersion: 1,
      overlayKind: 'boss-bar',
      latestSequence: '1',
      generatedAt: '2026-10-11T00:00:00Z',
      leaderboard: null,
      battle: {
        id: 'legacy-boss',
        level: 1,
        status: 'active',
        currentHp: '80',
        maximumHp: '100',
        version: '1',
        sequence: '1',
        boss: {
          name: 'Legacy',
          appearance: { accentColor: '#35d998', images: {}, sounds: {} },
        },
      },
    };
    const html = renderToStaticMarkup(
      createElement(BossBar, {
        snapshot,
        connection: 'connected',
        hitPulse: 0,
      }),
    );
    expect(html).toContain('data-placement="above"');
    expect(html).toContain('data-visible="true"');
    expect(html).toContain('clip-path:inset(0 20% 0 0)');
    expect(html).toContain('background:#35d998');
  });
});
