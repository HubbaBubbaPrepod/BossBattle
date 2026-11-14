import { describe, expect, it } from 'vitest';
import { parseBossAppearance } from './boss-appearance-input.js';

describe('parseBossAppearance', () => {
  it('preserves independent sound volumes including mute without adding defaults to old documents', () => {
    const appearance = {
      accentColor: '#112233',
      images: {},
      sounds: {},
      soundVolumes: { spawn: 100, hit: 35, death: 0 },
    };
    expect(parseBossAppearance(JSON.parse(JSON.stringify(appearance)))).toEqual(
      appearance,
    );
    expect(
      parseBossAppearance({ accentColor: '#112233', images: {}, sounds: {} }),
    ).not.toHaveProperty('soundVolumes');
  });
  it.each(
    [
      null,
      [],
      '50',
      { hit: -1 },
      { hit: 101 },
      { death: '0' },
      { spawn: 1.5 },
      { hit: NaN },
    ].map((value) => [value]),
  )('rejects malformed or out-of-range sound volumes %j', (soundVolumes) => {
    expect(() =>
      parseBossAppearance({
        accentColor: '#112233',
        images: {},
        sounds: {},
        soundVolumes,
      }),
    ).toThrow();
  });
  it.each([
    ['radius', 51],
    ['borderWidth', -1],
    ['shadowX', 101],
    ['shadowBlur', '4'],
    ['gradientAngle', Infinity],
    ['borderColor', 'red'],
    ['shadowColor', 'url(unsafe)'],
    ['backgroundColor', null],
    ['gradientColor', ['#ffffff']],
    ['shadowEnabled', 1],
    ['backgroundEnabled', 'true'],
    ['gradientEnabled', null],
  ])('rejects invalid sprite styling %s=%j', (key, value) => {
    expect(() =>
      parseBossAppearance({
        accentColor: '#112233',
        images: {},
        sounds: {},
        spriteLayers: [{ id: 'main', kind: 'boss', [key]: value }],
      }),
    ).toThrow();
  });
  it.each([
    ['anchorX', 'bottom'],
    ['anchorY', ['center']],
    ['imageFit', ['cover']],
    ['when', ['hit']],
  ])('rejects invalid sprite enum %s=%j', (key, value) => {
    expect(() =>
      parseBossAppearance({
        accentColor: '#112233',
        images: {},
        sounds: {},
        spriteLayers: [{ id: 'main', kind: 'boss', [key]: value }],
      }),
    ).toThrow();
  });
  it('preserves extended anchor positions while keeping legacy coordinate bounds', () => {
    const spriteLayers = [
      {
        id: 'main',
        kind: 'boss',
        x: 130,
        y: -5,
        width: 80,
        height: 20,
        anchorX: 'center',
        anchorY: 'bottom',
      },
    ];
    expect(
      parseBossAppearance({
        accentColor: '#112233',
        images: {},
        sounds: {},
        spriteLayers,
      })?.spriteLayers,
    ).toEqual(spriteLayers);
  });
  it.each(['contain', 'cover', 'fill'] as const)(
    'preserves the main boss %s fit through the JSON request boundary',
    (imageFit) => {
      const appearance = {
        accentColor: '#112233',
        images: {
          idle: '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif',
        },
        sounds: {},
        spriteLayers: [{ id: 'main', kind: 'boss', imageFit }],
      };
      expect(
        parseBossAppearance(JSON.parse(JSON.stringify(appearance))),
      ).toEqual(appearance);
    },
  );
  it('preserves bounded event-aware sprite layers and rejects malformed or unsafe layers', () => {
    const spriteLayers = [
      {
        id: 'main',
        kind: 'boss',
        x: 10,
        width: 80,
        rotation: 15,
        opacity: 0.7,
        when: 'always',
      },
      {
        id: 'spark',
        kind: 'image',
        imageUrl:
          '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif',
        when: 'hit',
        imageFit: 'contain',
        zIndex: 25,
      },
    ];
    const appearance = {
      accentColor: '#112233',
      images: {},
      sounds: {},
      spriteLayers,
    };
    expect(parseBossAppearance(appearance)?.spriteLayers).toEqual(spriteLayers);
    for (const layers of [
      [],
      Array.from({ length: 33 }, (_, index) => ({
        id: String(index),
        kind: 'image',
      })),
      [
        { id: 'duplicate', kind: 'image' },
        { id: 'duplicate', kind: 'image' },
      ],
      [
        { id: 'one', kind: 'boss' },
        { id: 'two', kind: 'boss' },
      ],
      [
        {
          id: 'unsafe',
          kind: 'image',
          imageUrl: 'https://example.com/image.png',
        },
      ],
      [
        {
          id: 'sound',
          kind: 'image',
          imageUrl:
            '/api/v1/public/media/10000000-0000-4000-8000-000000000001.mp3',
        },
      ],
      [{ id: 'bad', kind: 'script' }],
      [{ id: 'bad', kind: 'boss', width: 0 }],
      [{ id: 'bad', kind: 'boss', opacity: 2 }],
      [{ id: 'bad', kind: 'boss', rotation: 181 }],
      [{ id: 'bad', kind: 'boss', x: NaN }],
      [{ id: 'bad', kind: 'boss', visible: 'false' }],
      [{ id: 'bad', kind: 'boss', when: 'unknown' }],
      [{ id: 'bad', kind: 'boss', imageFit: 'unknown' }],
    ])
      expect(() =>
        parseBossAppearance({ ...appearance, spriteLayers: layers }),
      ).toThrow();
    expect(
      parseBossAppearance({ accentColor: '#112233', images: {}, sounds: {} })
        ?.spriteLayers,
    ).toBeUndefined();
  });
  it('preserves an inline HP-bar document and validates it through the template parser', () => {
    const hpBar = {
      mode: 'advanced',
      canvas: { aspectRatio: '16:9', safeArea: 0.05 },
      layers: [{ id: 'fill', type: 'fill', color: '#35d998', visible: true }],
      animations: { hit: {}, criticalHit: {}, heal: {}, death: {} },
      accessibility: { highContrast: false, reducedMotionFallback: true },
    };
    const appearance = {
      accentColor: '#112233',
      images: {},
      sounds: {},
      hpBar,
    };
    expect(parseBossAppearance(appearance)?.hpBar).toEqual(hpBar);
    expect(() =>
      parseBossAppearance({ ...appearance, hpBar: { ...hpBar, layers: [] } }),
    ).toThrow();
    expect(() =>
      parseBossAppearance({
        ...appearance,
        hpBar: { ...hpBar, layers: [{ id: 'unsafe', type: 'html' }] },
      }),
    ).toThrow();
    expect(
      parseBossAppearance({ accentColor: '#112233', images: {}, sounds: {} })
        ?.hpBar,
    ).toBeUndefined();
  });
  it('preserves OBS visibility, placement and event-only playback settings', () => {
    const presentation = {
      visible: false,
      placement: 'below',
      eventOnly: true,
      eventDurationMs: 2500,
    };
    expect(
      parseBossAppearance({
        accentColor: '#112233',
        images: {},
        sounds: {},
        presentation,
      })?.presentation,
    ).toEqual(presentation);
    for (const invalid of [
      { ...presentation, placement: 'elsewhere' },
      { ...presentation, visible: 'false' },
      { ...presentation, eventDurationMs: 0 },
      { ...presentation, eventDurationMs: 30001 },
      { ...presentation, eventDurationMs: 1000.5 },
    ]) {
      expect(() =>
        parseBossAppearance({
          accentColor: '#112233',
          images: {},
          sounds: {},
          presentation: invalid,
        }),
      ).toThrow();
    }
    expect(
      parseBossAppearance({ accentColor: '#112233', images: {}, sounds: {} })
        ?.presentation,
    ).toBeUndefined();
  });
  it('preserves validated content labels and rejects malformed labels', () => {
    const appearance = {
      accentColor: '#112233',
      images: {},
      sounds: {},
      content: {
        rating: 'T',
        topics: [' Кровь '],
        twitchSafe: false,
        copyrightSafe: true,
      },
    };
    expect(parseBossAppearance(appearance)?.content).toEqual({
      rating: 'T',
      topics: ['кровь'],
      twitchSafe: false,
      copyrightSafe: true,
    });
    expect(() =>
      parseBossAppearance({
        ...appearance,
        content: { ...appearance.content, rating: 'invalid' },
      }),
    ).toThrow();
  });
  it('accepts uploaded boss images and sounds', () => {
    expect(
      parseBossAppearance({
        accentColor: '#aA11ff',
        images: {
          idle: '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif',
          hit: '/api/v1/public/media/10000000-0000-4000-8000-000000000002.webp',
        },
        sounds: {
          death:
            '/api/v1/public/media/10000000-0000-4000-8000-000000000003.mp3',
        },
      }),
    ).toMatchObject({
      accentColor: '#aA11ff',
      images: { idle: expect.stringMatching(/\.gif$/) },
      sounds: { death: expect.stringMatching(/\.mp3$/) },
    });
  });

  it('rejects external and mismatched media URLs', () => {
    expect(() =>
      parseBossAppearance({
        accentColor: '#ff3b20',
        images: { idle: 'https://example.com/file.png' },
        sounds: {},
      }),
    ).toThrow();
    expect(() =>
      parseBossAppearance({
        accentColor: '#ff3b20',
        images: {},
        sounds: {
          hit: '/api/v1/public/media/10000000-0000-4000-8000-000000000001.png',
        },
      }),
    ).toThrow();
  });
});
