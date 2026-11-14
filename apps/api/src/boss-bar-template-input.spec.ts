import { describe, expect, it } from 'vitest';
import { parseBossBarDocument } from './boss-bar-template-input.js';

describe('parseBossBarDocument', () => {
  it.each([null, 'false', 0])(
    'rejects invalid optional canvas shadow %j',
    (shadowEnabled) => {
      const input = document();
      expect(() =>
        parseBossBarDocument({
          ...input,
          canvas: { ...input.canvas, shadowEnabled },
        }),
      ).toThrow('shadowEnabled');
    },
  );
  it('preserves an explicitly disabled canvas shadow without adding it to legacy documents', () => {
    const input = document();
    expect(
      parseBossBarDocument({
        ...input,
        canvas: { ...input.canvas, shadowEnabled: false },
      }).canvas,
    ).toHaveProperty('shadowEnabled', false);
    expect(parseBossBarDocument(input).canvas).not.toHaveProperty(
      'shadowEnabled',
    );
  });
  it.each([
    ['anchorX', 'bottom'],
    ['anchorY', 'right'],
    ['anchorX', ['center']],
    ['anchorY', null],
  ])('rejects invalid anchor %s=%j', (key, value) => {
    expect(() =>
      parseBossBarDocument({
        ...document(),
        layers: [{ id: 'fill', type: 'fill', [key]: value }],
      }),
    ).toThrow(String(key));
  });
  it.each([
    ['textTemplate', 12],
    ['textTemplate', 'x'.repeat(501)],
    ['fontStyle', 'oblique'],
    ['fontStyle', ['italic']],
    ['textTransform', 'url(unsafe)'],
    ['textTransform', null],
    ['letterSpacing', -5.1],
    ['letterSpacing', 30.1],
    ['letterSpacing', Infinity],
    ['letterSpacing', '2'],
  ])('rejects invalid optional text setting %s=%j', (key, value) => {
    expect(() =>
      parseBossBarDocument({
        ...document(),
        layers: [{ id: 'name', type: 'nameText', [key]: value }],
      }),
    ).toThrow(String(key));
  });
  it('round-trips text templates and typography without adding fields to legacy layers', () => {
    const layer = {
      id: 'hp',
      type: 'hpText',
      textTemplate: '{hp}/{maxHp} · {percent}%',
      fontStyle: 'italic',
      textTransform: 'none',
      letterSpacing: -2,
    };
    expect(
      parseBossBarDocument({ ...document(), layers: [layer] }).layers[0],
    ).toEqual(layer);
    expect(parseBossBarDocument(document()).layers[0]).not.toHaveProperty(
      'textTemplate',
    );
  });
  it.each([
    ['trailDelayMs', -1],
    ['trailDelayMs', 10001],
    ['trailDelayMs', 1.5],
    ['trailDelayMs', '300'],
    ['trailDurationMs', 99],
    ['trailDurationMs', 10001],
    ['trailDurationMs', NaN],
    ['trailDurationMs', null],
  ])('rejects invalid damage-trail setting %s=%j', (key, value) => {
    expect(() =>
      parseBossBarDocument({
        ...document(),
        layers: [{ id: 'trail', type: 'delayedFill', [key]: value }],
      }),
    ).toThrow(String(key));
  });
  it('round-trips damage-trail settings while accepting legacy delayed layers', () => {
    const layer = {
      id: 'trail',
      type: 'delayedFill',
      trailDelayMs: 600,
      trailDurationMs: 900,
      color: '#fbbf24',
    };
    expect(
      parseBossBarDocument({ ...document(), layers: [layer] }).layers[0],
    ).toEqual(layer);
    expect(
      parseBossBarDocument({
        ...document(),
        layers: [{ id: 'trail', type: 'delayedFill' }],
      }).layers[0],
    ).not.toHaveProperty('trailDelayMs');
  });
  it('rejects arrays masquerading as an imageFit string', () => {
    expect(() =>
      parseBossBarDocument({
        ...document(),
        layers: [{ id: 'image', type: 'image', imageFit: ['cover'] }],
      }),
    ).toThrow('imageFit');
  });
  it('rejects arrays masquerading as an animation kind string', () => {
    const input = document();
    expect(() =>
      parseBossBarDocument({
        ...input,
        animations: { ...input.animations, hit: { kind: ['flash'] } },
      }),
    ).toThrow('kind');
  });
  it.each([-1, 21, NaN, Infinity, '2', null])(
    'rejects invalid divider thickness %j',
    (dividerWidth) => {
      expect(() =>
        parseBossBarDocument({
          ...document(),
          layers: [{ id: 'dividers', type: 'dividers', dividerWidth }],
        }),
      ).toThrow('dividerWidth');
    },
  );
  it('round-trips optional divider thickness and preserves omitted legacy fields', () => {
    const layer = {
      id: 'dividers',
      type: 'dividers',
      count: 8,
      dividerWidth: 7.2,
      color: '#abcdef',
    };
    expect(
      parseBossBarDocument({ ...document(), layers: [layer] }).layers[0],
    ).toEqual(layer);
    expect(parseBossBarDocument(document()).layers[0]).not.toHaveProperty(
      'dividerWidth',
    );
  });
  it('preserves the editor typography, gradient, outline and shadow settings', () => {
    const layers = [
      {
        id: 'fill',
        type: 'fill',
        gradientEnabled: true,
        color: '#35d998',
        gradientColor: '#985bff',
        gradientAngle: 45,
        rotation: 15,
        borderWidth: 2,
        borderColor: '#ffffff',
        shadowEnabled: false,
      },
      {
        id: 'title',
        type: 'nameText',
        fontFamily: 'vcr',
        fontWeight: 700,
        strokeWidth: 1,
        strokeColor: '#000000',
        shadowEnabled: true,
        shadowColor: '#123456',
        shadowX: 2,
        shadowY: 4,
        shadowBlur: 6,
      },
    ];
    expect(
      parseBossBarDocument(
        JSON.parse(JSON.stringify({ ...document(), layers })),
      ).layers,
    ).toEqual(layers);
  });
  it('validates optional reaction kinds and durations while preserving legacy empty settings', () => {
    const input = document();
    expect(parseBossBarDocument(input).animations.hit).toEqual({});
    expect(
      parseBossBarDocument({
        ...input,
        animations: {
          ...input.animations,
          hit: { kind: 'flash', durationMs: 500 },
          death: { kind: 'fade', durationMs: 1200 },
        },
      }).animations.death,
    ).toEqual({ kind: 'fade', durationMs: 1200 });
    for (const hit of [
      { kind: 'script' },
      { durationMs: 0 },
      { durationMs: 10001 },
      { durationMs: 500.5 },
    ]) {
      expect(() =>
        parseBossBarDocument({
          ...input,
          animations: { ...input.animations, hit },
        }),
      ).toThrow();
    }
  });
  it('accepts uploaded image layers and fill textures but rejects external URLs and unsupported scaling', () => {
    const imageUrl =
      '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif';
    for (const type of ['image', 'portrait', 'fill', 'track', 'frame']) {
      const input = {
        ...document(),
        layers: [{ id: 'media', type, imageUrl, imageFit: 'contain' }],
      };
      expect(parseBossBarDocument(input).layers[0]).toEqual(input.layers[0]);
      for (const unsafe of [
        'https://example.com/a.png',
        'javascript:alert(1)',
        'data:image/png;base64,AA',
        '/api/v1/public/media/10000000-0000-4000-8000-000000000001.mp3',
      ]) {
        expect(() =>
          parseBossBarDocument({
            ...input,
            layers: [{ ...input.layers[0], imageUrl: unsafe }],
          }),
        ).toThrow('uploaded image URL');
      }
      expect(() =>
        parseBossBarDocument({
          ...input,
          layers: [{ ...input.layers[0], imageFit: 'invalid' }],
        }),
      ).toThrow('imageFit');
    }
  });
  it('accepts a normalized boss bar document', () => {
    expect(parseBossBarDocument(document())).toMatchObject({
      mode: 'simple',
      canvas: { aspectRatio: '16:9', safeArea: 0.05 },
      accessibility: {
        highContrast: false,
        reducedMotionFallback: true,
      },
    });
  });

  it('rejects duplicate layer ids and unsupported layer types', () => {
    expect(() =>
      parseBossBarDocument({
        ...document(),
        layers: [
          { id: 'fill', type: 'fill' },
          { id: 'fill', type: 'customHtml' },
        ],
      }),
    ).toThrow('Layer id fill is duplicated.');
  });
});

function document() {
  return {
    mode: 'simple',
    canvas: { aspectRatio: '16:9', safeArea: 0.05 },
    layers: [
      { id: 'track', type: 'track' },
      { id: 'fill', type: 'fill' },
    ],
    animations: { hit: {}, criticalHit: {}, heal: {}, death: {} },
    accessibility: {
      highContrast: false,
      reducedMotionFallback: true,
    },
  };
}
