import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  PublicBossImage,
  PublicBossPresentation,
} from './public-streamer-arena';
import type { BossBarDocument } from '../boss-bar-renderer';

describe('public boss artwork', () => {
  it('renders the public image from the media origin', () => {
    const html = renderToStaticMarkup(
      createElement(PublicBossImage, {
        apiOrigin: 'https://media.example.test',
        imageUrl: '/api/v1/public/media/boss.png',
      }),
    );
    expect(html).toContain(
      'src="https://media.example.test/api/v1/public/media/boss.png"',
    );
    expect(html).not.toContain('hn-crown');
  });
  it('uses the bundled demon instead of a symbolic icon when no image is set', () => {
    const html = renderToStaticMarkup(
      createElement(PublicBossImage, {
        apiOrigin: 'https://media.example.test',
      }),
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('hn-crown');
  });
});

describe('public saved boss presentation', () => {
  const document = (color: string): BossBarDocument => ({
    mode: 'advanced',
    canvas: { aspectRatio: '16:9', safeArea: 0 },
    layers: [
      { id: 'fill', type: 'fill', color, x: 10, y: 40, width: 80, height: 10 },
    ],
    animations: {},
    accessibility: { highContrast: false, reducedMotionFallback: false },
  });
  const battle = {
    level: 1,
    currentHp: '500',
    maximumHp: '1000',
    boss: {
      name: 'Emerald boss',
      description: null,
      level: 1,
      maximumHp: '1000',
    },
  };
  it.each(['contain', 'cover', 'fill'] as const)(
    'applies the saved %s fit to uploaded artwork through the image fallback component',
    (imageFit) => {
      const html = renderToStaticMarkup(
        createElement(PublicBossPresentation, {
          apiOrigin: 'https://media.example.test',
          battle: {
            ...battle,
            boss: {
              ...battle.boss,
              imageUrl:
                '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif',
              spriteLayers: [
                { id: 'main', kind: 'boss', imageFit, width: 60, height: 70 },
              ],
            },
          },
        }),
      );
      expect(html).toContain(`object-fit:${imageFit}`);
      expect(html).toContain('width:100%;height:100%');
      expect(html).toContain(
        'src="https://media.example.test/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif"',
      );
    },
  );
  it('uses saved character geometry and inline HP styles instead of the assigned template', () => {
    const html = renderToStaticMarkup(
      createElement(PublicBossPresentation, {
        apiOrigin: 'https://media.example.test',
        battle: {
          ...battle,
          boss: {
            ...battle.boss,
            spriteLayers: [
              {
                id: 'main',
                kind: 'boss',
                x: 10,
                y: 20,
                width: 60,
                height: 70,
                opacity: 0.5,
                rotation: 15,
              },
              { id: 'only-hit', kind: 'boss', when: 'hit' },
            ],
            hpBar: document('#35d998'),
            bossBar: {
              templateId: 'assigned',
              revision: 1,
              document: document('#ff00ff'),
            },
          },
        },
      }),
    );
    expect(html).toContain('data-sprite-layer="main"');
    expect(html).toContain('left:10%');
    expect(html).toContain('rotate(15deg)');
    expect(html).not.toContain('data-sprite-layer="only-hit"');
    expect(html).toContain('#35d998');
    expect(html).not.toContain('#ff00ff');
    expect(html).toContain('clip-path:inset(0 50% 0 0)');
    expect(html).toContain('HP 50%');
  });
  it('falls back to the published HP document when inline settings are absent', () => {
    const html = renderToStaticMarkup(
      createElement(PublicBossPresentation, {
        apiOrigin: '',
        battle: {
          ...battle,
          boss: {
            ...battle.boss,
            bossBar: {
              templateId: 'assigned',
              revision: 1,
              document: document('#ff00ff'),
            },
          },
        },
      }),
    );
    expect(html).toContain('#ff00ff');
    expect(html).not.toContain('data-sprite-layer');
  });
  it('keeps legacy and waiting states renderable without a document', () => {
    for (const value of [battle, null]) {
      const html = renderToStaticMarkup(
        createElement(PublicBossPresentation, { apiOrigin: '', battle: value }),
      );
      expect(html).toContain(value ? 'width:50%' : 'OFFLINE');
    }
  });
});
