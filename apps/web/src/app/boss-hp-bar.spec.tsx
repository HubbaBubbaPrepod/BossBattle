import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createBossBarPreset,
  createDefaultBossBarDocument,
  defaultBossBarDocument,
} from './default-boss-bar';
import { BossBar } from './overlay/[token]/overlay-client';
import type { Snapshot } from './overlay/[token]/overlay-state';
import {
  BossBarRenderer,
  bossBarReactionDuration,
  bossBarLayerGeometry,
  isFreshBossBarReaction,
  alignBossBarLayer,
  requestBossHpTrail,
  changeBossBarLayerAnchors,
  bossBarGeometryPatch,
  bossBarLayerGesture,
} from './boss-bar-renderer';
import {
  BossHpBarControls,
  addBossHpBarLayer,
} from './catalog/boss-hp-bar-controls';

describe('inline boss HP bar', () => {
  it('turns off the legacy outline for an explicitly styled border and allows disabling the canvas shadow', () => {
    const document = {
      ...createBossBarPreset('mint'),
      canvas: {
        aspectRatio: '16:9' as const,
        safeArea: 0.05,
        shadowEnabled: false,
      },
      layers: [{ id: 'track', type: 'track', borderWidth: 0 }],
    };
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={document}
        boss={{
          name: 'No legacy decoration',
          level: 1,
          currentHp: '75',
          maximumHp: '100',
        }}
      />,
    );
    expect(html).toContain('outline:none');
    expect(html).toContain('filter:none');
    const controls = renderToStaticMarkup(
      <BossHpBarControls
        document={document}
        selectedId="track"
        onChange={() => {}}
        onSelect={() => {}}
        onUploadImage={async () => {}}
      />,
    );
    expect(controls).toContain('ОБЩАЯ ТЕНЬ HP-БАРА');
  });
  it('renders a colored effect instead of silently discarding the accepted layer', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={{
          ...createBossBarPreset('mint'),
          layers: [
            { id: 'glow', type: 'effect', color: '#985bff', opacity: 0.5 },
          ],
        }}
        boss={{ name: 'Glow', level: 1, currentHp: '75', maximumHp: '100' }}
      />,
    );
    expect(html).toContain(
      'radial-gradient(ellipse, #985bff 0%, transparent 70%)',
    );
    expect(html).toContain('opacity:0.5');
  });
  it('uses an uploaded GIF as the effect artwork instead of the default glow', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={{
          ...createBossBarPreset('mint'),
          layers: [
            {
              id: 'fx',
              type: 'effect',
              imageUrl:
                '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif',
              imageFit: 'cover',
            },
          ],
        }}
        boss={{ name: 'FX', level: 1, currentHp: '75', maximumHp: '100' }}
      />,
    );
    expect(html).toContain('10000000-0000-4000-8000-000000000001.gif');
    expect(html).toContain('object-fit:cover');
    expect(html).not.toContain('radial-gradient');
  });
  it.each(['portrait', 'effect'])(
    'lets the shared editor add and upload a %s layer',
    (type) => {
      const document = addBossHpBarLayer(
        createBossBarPreset('mint'),
        type,
        'new',
      );
      const html = renderToStaticMarkup(
        <BossHpBarControls
          document={document}
          selectedId="new"
          onChange={() => {}}
          onSelect={() => {}}
          onUploadImage={async () => {}}
        />,
      );
      expect(html).toContain('value="portrait"');
      expect(html).toContain('value="effect"');
      expect(html).toContain('ИЗОБРАЖЕНИЕ СЛОЯ — PNG / JPG / WEBP / GIF');
      expect(document.layers.at(-1)).toMatchObject({ height: 30 });
    },
  );
  it('changes anchors without moving the rendered layer, including a partially off-canvas legacy layer', () => {
    const layer = { x: 90, y: 20, width: 80, height: 10 };
    const patch = changeBossBarLayerAnchors(layer, 'center', 'bottom');
    expect(patch).toEqual({
      x: 130,
      y: 30,
      anchorX: 'center',
      anchorY: 'bottom',
    });
    expect(bossBarLayerGeometry({ ...layer, ...patch })).toMatchObject({
      x: 90,
      y: 20,
      width: 80,
      height: 10,
    });
  });
  it('converts handle movement to the saved anchor and resizes a right-pinned layer within the canvas', () => {
    const layer = {
      x: 100,
      y: 50,
      width: 40,
      height: 20,
      anchorX: 'right',
      anchorY: 'center',
    };
    expect(bossBarGeometryPatch(layer, { x: 30, y: 20 })).toEqual({
      x: 70,
      y: 30,
    });
    expect(bossBarLayerGesture(layer, 'resize', 20, 10)).toEqual({
      width: 60,
      height: 30,
    });
    expect(bossBarLayerGesture(layer, 'resize', 200, 200)).toEqual({
      width: 100,
      height: 100,
    });
    expect(bossBarLayerGesture(layer, 'move', -10, 5)).toEqual({
      x: 90,
      y: 55,
    });
    expect(bossBarLayerGesture(layer, 'move', Infinity, 0)).toEqual({});
  });
  it('keeps an anchored center and bottom fixed while the layer size changes', () => {
    const layer = {
      x: 50,
      y: 90,
      width: 40,
      height: 20,
      anchorX: 'center',
      anchorY: 'bottom',
    };
    expect(bossBarLayerGeometry(layer)).toMatchObject({ x: 30, y: 70 });
    expect(
      bossBarLayerGeometry({ ...layer, width: 60, height: 30 }),
    ).toMatchObject({ x: 20, y: 60 });
    expect(alignBossBarLayer(layer, 'right', 'top')).toEqual({ x: 80, y: 20 });
  });
  it('renders anchored coordinates and keeps omitted legacy anchors unchanged', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={{
          ...createBossBarPreset('mint'),
          layers: [
            {
              id: 'frame',
              type: 'frame',
              x: 100,
              y: 50,
              width: 40,
              height: 20,
              anchorX: 'right',
              anchorY: 'center',
            },
          ],
        }}
        boss={{ name: 'Pinned', level: 1, currentHp: '75', maximumHp: '100' }}
      />,
    );
    expect(html).toContain('left:60%;top:40%;width:40%;height:20%');
    expect(
      bossBarLayerGeometry({ x: 25, y: 30, width: 40, height: 20 }),
    ).toMatchObject({ x: 25, y: 30 });
  });
  it('copies the anchor point into a new damage trail so resizing both layers keeps their geometry equal', () => {
    const document = {
      ...createBossBarPreset('mint'),
      layers: [
        {
          id: 'fill',
          type: 'fill',
          x: 50,
          y: 50,
          width: 40,
          height: 10,
          anchorX: 'center',
          anchorY: 'center',
        },
      ],
    };
    const added = addBossHpBarLayer(document, 'delayedFill', 'trail');
    expect(added.layers[0]).toMatchObject({
      anchorX: 'center',
      anchorY: 'center',
      x: 50,
      y: 50,
    });
    expect(
      bossBarLayerGeometry({ ...added.layers[0], width: 60 }),
    ).toMatchObject({ x: 20, y: 45 });
  });
  it('exposes persistent horizontal and vertical anchor controls', () => {
    const html = renderToStaticMarkup(
      <BossHpBarControls
        document={createBossBarPreset('mint')}
        selectedId="fill"
        onSelect={() => {}}
        onChange={() => {}}
        onUploadImage={async () => {}}
      />,
    );
    expect(html).toContain('ПРИВЯЗКА ПО ГОРИЗОНТАЛИ');
    expect(html).toContain('ПРИВЯЗКА ПО ВЕРТИКАЛИ');
  });
  it.each(['nameText', 'levelText', 'hpText', 'emblem'])(
    'formats live boss values in a %s text template',
    (type) => {
      const html = renderToStaticMarkup(
        <BossBarRenderer
          document={{
            ...createBossBarPreset('mint'),
            layers: [
              {
                id: 'text',
                type,
                textTemplate: '{name} · {level} · {hp}/{maxHp} · {percent}%',
              },
            ],
          }}
          boss={{
            name: 'Hydra',
            level: 3,
            currentHp: '750',
            maximumHp: '1000',
          }}
        />,
      );
      expect(html).toContain('Hydra · 3 · 750/1\u00a0000 · 75%');
    },
  );
  it('keeps template substitutions literal and never reinterprets a boss name as markup or another token', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={{
          ...createBossBarPreset('mint'),
          layers: [
            {
              id: 'name',
              type: 'nameText',
              textTemplate: '<b>{name}</b> {unknown} {hp}',
            },
          ],
        }}
        boss={{
          name: '{hp}<img>',
          level: 1,
          currentHp: '75',
          maximumHp: '100',
        }}
      />,
    );
    expect(html).toContain('&lt;b&gt;{hp}&lt;img&gt;&lt;/b&gt; {unknown} 75');
  });
  it('renders optional typography and allows explicit normal case to override the name style', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={{
          ...createBossBarPreset('mint'),
          layers: [
            {
              id: 'name',
              type: 'nameText',
              fontStyle: 'italic',
              textTransform: 'none',
              letterSpacing: 7.2,
            },
          ],
        }}
        boss={{
          name: 'Mixed Case',
          level: 1,
          currentHp: '75',
          maximumHp: '100',
        }}
      />,
    );
    expect(html).toContain('font-style:italic');
    expect(html).toContain('text-transform:none');
    expect(html).toContain('letter-spacing:1cqh');
  });
  it('exposes live text templates and typography in the shared editor', () => {
    const html = renderToStaticMarkup(
      <BossHpBarControls
        document={{
          ...createBossBarPreset('mint'),
          layers: [{ id: 'name', type: 'nameText' }],
        }}
        selectedId="name"
        onChange={() => {}}
        onSelect={() => {}}
        onUploadImage={async () => {}}
      />,
    );
    expect(html).toContain('ШАБЛОН ТЕКСТА');
    expect(html).toContain('НАЧЕРТАНИЕ');
    expect(html).toContain('РЕГИСТР ТЕКСТА');
    expect(html).toContain('МЕЖБУКВЕННЫЙ ИНТЕРВАЛ');
  });
  it.each([undefined, '', 'unknown-font'])(
    'renders a deterministic default font independent of the host page (%s)',
    (fontFamily) => {
      const document = {
        ...createBossBarPreset('mint'),
        layers: [{ id: 'name', type: 'nameText', fontFamily }],
      };
      const html = renderToStaticMarkup(
        <div style={{ fontFamily: 'Georgia' }}>
          <BossBarRenderer
            document={document}
            boss={{
              name: 'Same widget',
              level: 1,
              currentHp: '50',
              maximumHp: '100',
            }}
          />
        </div>,
      );
      expect(html).toContain('font-family:var(--font-bit-daylong), monospace');
    },
  );
  it.each([
    ['pixel', 'var(--font-bit-daylong), monospace'],
    ['vcr', 'var(--font-vcr), monospace'],
    ['glitch', 'var(--font-headline), sans-serif'],
    ['sans', 'Arial, sans-serif'],
    ['serif', 'Georgia, serif'],
    ['mono', 'monospace'],
  ])('preserves an explicitly selected %s font', (fontFamily, expected) => {
    const document = {
      ...createBossBarPreset('mint'),
      layers: [{ id: 'name', type: 'nameText', fontFamily }],
    };
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={document}
        boss={{
          name: 'Selected font',
          level: 1,
          currentHp: '50',
          maximumHp: '100',
        }}
      />,
    );
    expect(html).toContain(`font-family:${expected}`);
  });
  it('holds the prior trail through rapid damage and clears it immediately on healing', () => {
    const first = requestBossHpTrail(
      { requested: 100, target: 100, dropping: false },
      75,
    );
    expect(first).toEqual({ requested: 75, target: 100, dropping: true });
    expect(requestBossHpTrail(first, 50)).toEqual({
      requested: 50,
      target: 100,
      dropping: true,
    });
    expect(requestBossHpTrail({ ...first, target: 75 }, 25)).toEqual({
      requested: 25,
      target: 75,
      dropping: true,
    });
    expect(requestBossHpTrail(first, 90)).toEqual({
      requested: 90,
      target: 90,
      dropping: false,
    });
    expect(requestBossHpTrail(first, 75)).toBe(first);
  });
  it('inserts a damage trail behind the fill with identical geometry without changing the source document', () => {
    const document = {
      ...createBossBarPreset('mint'),
      layers: [
        { id: 'track', type: 'track' },
        {
          id: 'fill',
          type: 'fill',
          x: 22,
          y: 30,
          width: 66,
          height: 12,
          zIndex: 7,
          radius: 14,
          rotation: 5,
        },
      ],
    };
    const original = structuredClone(document);
    const updated = addBossHpBarLayer(document, 'delayedFill', 'trail');
    expect(updated.layers.map((layer) => layer.id)).toEqual([
      'track',
      'trail',
      'fill',
    ]);
    expect(updated.layers[1]).toMatchObject({
      type: 'delayedFill',
      x: 22,
      y: 30,
      width: 66,
      height: 12,
      zIndex: 7,
      radius: 14,
      rotation: 5,
      color: '#fbbf24',
    });
    expect(document).toEqual(original);
  });
  it.each([
    [0, false, '25', '0ms'],
    [1, false, '0', '600ms'],
    [1, true, '25', '0ms'],
  ] as const)(
    'renders delayed health on mount without inventing hits (pulse %s, reduced %s)',
    (hitPulse, reducedMotionFallback, inset, delay) => {
      const document = {
        ...createBossBarPreset('mint'),
        layers: [
          {
            id: 'trail',
            type: 'delayedFill',
            color: '#fbbf24',
            trailDelayMs: 600,
            trailDurationMs: 900,
          },
        ],
        accessibility: { highContrast: false, reducedMotionFallback },
      };
      const html = renderToStaticMarkup(
        <BossBarRenderer
          document={document}
          hitPulse={hitPulse}
          boss={{ name: 'Trail', level: 1, currentHp: '75', maximumHp: '100' }}
        />,
      );
      expect(html).toContain('data-health-trail');
      expect(html).toContain(`clip-path:inset(0 ${inset}% 0 0)`);
      expect(html).toContain(`transition-delay:${delay}`);
    },
  );
  it('exposes the damage-trail layer and playback controls', () => {
    const html = renderToStaticMarkup(
      <BossHpBarControls
        document={{
          ...createBossBarPreset('mint'),
          layers: [{ id: 'trail', type: 'delayedFill' }],
        }}
        selectedId="trail"
        onSelect={() => undefined}
        onChange={() => undefined}
        onUploadImage={async () => undefined}
      />,
    );
    expect(html).toContain('След урона');
    expect(html).toContain('ЗАДЕРЖКА СЛЕДА УРОНА (МС)');
    expect(html).toContain('ДЛИТЕЛЬНОСТЬ СХОДА СЛЕДА (МС)');
    expect(html).toContain('ГРАДИЕНТ ЗАЛИВКИ');
    expect(html).toContain('ИЗОБРАЖЕНИЕ СЛОЯ');
  });
  it.each([
    ['left', 'top', 0, 0],
    ['center', 'top', 30, 0],
    ['right', 'top', 60, 0],
    ['left', 'center', 0, 40],
    ['center', 'center', 30, 40],
    ['right', 'center', 60, 40],
    ['left', 'bottom', 0, 80],
    ['center', 'bottom', 30, 80],
    ['right', 'bottom', 60, 80],
  ] as const)('aligns a 40x20 layer at %s/%s', (horizontal, vertical, x, y) => {
    expect(
      alignBossBarLayer(
        { x: 91, y: 92, width: 40, height: 20 },
        horizontal,
        vertical,
      ),
    ).toEqual({ x, y });
  });
  it('uses rendered bounded dimensions when aligning oversized layers', () => {
    expect(
      alignBossBarLayer({ width: 500, height: 0 }, 'right', 'bottom'),
    ).toEqual({ x: 0, y: 99 });
  });
  it('exposes canvas alignment and divider dimensions in the shared editor', () => {
    const html = renderToStaticMarkup(
      <BossHpBarControls
        document={{
          ...createBossBarPreset('mint'),
          layers: [
            { id: 'dividers', type: 'dividers', count: 8, dividerWidth: 7.2 },
          ],
        }}
        selectedId="dividers"
        onSelect={() => undefined}
        onChange={() => undefined}
        onUploadImage={async () => undefined}
      />,
    );
    expect(html).toContain('ВЫРОВНЯТЬ СЛОЙ НА ХОЛСТЕ');
    expect(html).toContain('КОЛИЧЕСТВО ДЕЛЕНИЙ');
    expect(html).toContain('ТОЛЩИНА ДЕЛЕНИЙ');
  });
  it('renders saved divider count, color and scalable thickness', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={{
          ...createBossBarPreset('mint'),
          layers: [
            {
              id: 'dividers',
              type: 'dividers',
              count: 8,
              dividerWidth: 7.2,
              color: '#abcdef',
            },
          ],
        }}
        boss={{ name: 'Dividers', level: 1, currentHp: '50', maximumHp: '100' }}
      />,
    );
    expect(html).toContain('--segment-size:12.5%');
    expect(html).toContain('--divider-width:1cqh');
    expect(html).toContain('--divider-color:#abcdef');
  });
  it('retains legacy divider thickness and color when no overrides were saved', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={{
          ...createBossBarPreset('mint'),
          layers: [{ id: 'dividers', type: 'dividers' }],
        }}
        boss={{ name: 'Legacy', level: 1, currentHp: '50', maximumHp: '100' }}
      />,
    );
    expect(html).toContain('--segment-size:10%');
    expect(html).not.toContain('--divider-width:');
    expect(html).not.toContain('--divider-color:');
  });
  it('uses an isolated shared default document with the boss accent and safe fallback', () => {
    const original = structuredClone(defaultBossBarDocument);
    const document = createDefaultBossBarDocument('#12AB34');
    expect(document.layers.find((layer) => layer.type === 'fill')?.color).toBe(
      '#12AB34',
    );
    expect(
      createDefaultBossBarDocument('url(https://untrusted.example)').layers,
    ).toEqual(original.layers);
    expect(createDefaultBossBarDocument().layers).toEqual(original.layers);
    expect(defaultBossBarDocument).toEqual(original);
    expect(document.layers).not.toBe(defaultBossBarDocument.layers);
  });
  it.each([
    [0, '0cqh'],
    [7.2, '1cqh'],
    [14.4, '2cqh'],
    [-10, '0cqh'],
    [NaN, '0cqh'],
    [Infinity, '0cqh'],
    [200, `${100 / 7.2}cqh`],
  ])('scales and bounds explicit corner radius %s', (radius, expected) => {
    const doc = {
      ...createBossBarPreset('mint'),
      layers: [{ id: 'track', type: 'track', radius }],
    };
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={doc}
        fillViewport
        boss={{ name: 'Radius', level: 1, currentHp: '50', maximumHp: '100' }}
      />,
    );
    expect(html).toContain(`border-radius:${expected}`);
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
  });
  it('preserves template corner styling when no radius was explicitly saved', () => {
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={createBossBarPreset('mint')}
        boss={{ name: 'Legacy', level: 1, currentHp: '50', maximumHp: '100' }}
      />,
    );
    expect(html).not.toContain('border-radius:');
  });
  it('replays hit/death reactions but never interprets preview reset as a hit', () => {
    expect(
      isFreshBossBarReaction(
        { hitPulse: 0, eventKind: 'hit' },
        { hitPulse: 0, eventKind: 'hit' },
      ),
    ).toBe(false);
    expect(
      isFreshBossBarReaction(
        { hitPulse: 0, eventKind: 'hit' },
        { hitPulse: 1, eventKind: 'hit' },
      ),
    ).toBe(true);
    expect(
      isFreshBossBarReaction(
        { hitPulse: 1, eventKind: 'hit' },
        { hitPulse: 1, eventKind: 'hit' },
      ),
    ).toBe(false);
    expect(
      isFreshBossBarReaction(
        { hitPulse: 1, eventKind: 'hit' },
        { hitPulse: 1, eventKind: 'death' },
      ),
    ).toBe(true);
    expect(
      isFreshBossBarReaction(
        { hitPulse: 1, eventKind: 'death' },
        { hitPulse: 2, eventKind: 'death' },
      ),
    ).toBe(true);
    expect(
      isFreshBossBarReaction(
        { hitPulse: 2, eventKind: 'death' },
        { hitPulse: 0, eventKind: 'hit' },
      ),
    ).toBe(false);
  });
  it('exposes the new style settings in the shared editor controls', () => {
    const doc = {
      ...createBossBarPreset('mint'),
      layers: [
        {
          id: 'title',
          type: 'nameText',
          fontFamily: 'vcr',
          fontWeight: 700,
          shadowEnabled: true,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <BossHpBarControls
        document={doc}
        selectedId="title"
        onSelect={() => undefined}
        onChange={() => undefined}
        onUploadImage={async () => undefined}
      />,
    );
    expect(html).toContain('ШРИФТ');
    expect(html).toContain('НАСЫЩЕННОСТЬ ШРИФТА');
    expect(html).toContain('ТОЛЩИНА ОБВОДКИ ТЕКСТА');
    expect(html).toContain('РАЗМЫТИЕ ТЕНИ');
    expect(html).toContain('ПОВОРОТ СЛОЯ');
  });
  it('renders gradients, scaled outlines, safe fonts and shadows in the shared renderer', () => {
    const doc = {
      ...createBossBarPreset('mint'),
      layers: [
        {
          id: 'gradient',
          type: 'fill',
          color: '#35d998',
          gradientEnabled: true,
          gradientColor: '#985bff',
          gradientAngle: 45,
          shadowEnabled: false,
        },
        {
          id: 'text',
          type: 'nameText',
          fontFamily: 'vcr',
          fontWeight: 700,
          borderWidth: 7.2,
          borderColor: '#ffffff',
          strokeWidth: 7.2,
          strokeColor: '#000000',
          shadowEnabled: true,
          shadowX: 7.2,
          shadowY: 14.4,
          shadowBlur: 21.6,
          shadowColor: '#123456',
          rotation: 15,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={doc}
        boss={{ name: 'Styled', level: 1, currentHp: '50', maximumHp: '100' }}
      />,
    );
    expect(html).toContain('linear-gradient(45deg, #35d998, #985bff)');
    expect(html).toContain('inset(0 50% 0 0)');
    expect(html).toContain('font-family:var(--font-vcr), monospace');
    expect(html).toContain('font-weight:700');
    expect(html).toContain('border:1cqh solid #ffffff');
    expect(html).toContain('-webkit-text-stroke:1cqh #000000');
    expect(html).toContain('text-shadow:1cqh 2cqh 3cqh #123456');
    expect(html).toContain('rotate(15deg)');
    expect(html).toContain('box-shadow:none');
  });

  it('bounds styling and rejects CSS injection in font and color fields', () => {
    const doc = {
      ...createBossBarPreset('mint'),
      layers: [
        {
          id: 'unsafe',
          type: 'track',
          color: 'url(https://untrusted.example/track)',
          gradientEnabled: true,
          gradientColor: 'url(https://untrusted.example/gradient)',
          gradientAngle: 1000,
          fontFamily: 'url(https://untrusted.example/font)',
          rotation: Infinity,
          borderWidth: -100,
          borderColor: 'red; background:url(https://untrusted.example)',
          shadowEnabled: true,
          shadowBlur: NaN,
          shadowColor: 'url(https://untrusted.example/shadow)',
        },
      ],
    };
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={doc}
        boss={{ name: 'Safe', level: 1, currentHp: '100', maximumHp: '100' }}
      />,
    );
    expect(html).not.toContain('untrusted.example');
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
    expect(html).toContain('linear-gradient(360deg, #111111, #111111)');
    expect(html).toContain('rotate(0deg)');
    expect(html).toContain('border:0cqh solid #ffffff');
  });
  it('shares bounded layer geometry between preview handles and the renderer', () => {
    expect(bossBarLayerGeometry({})).toEqual({
      x: 10,
      y: 40,
      width: 80,
      height: 8,
      zIndex: 1,
    });
    expect(
      bossBarLayerGeometry({
        x: NaN,
        y: 200,
        width: 0,
        height: Infinity,
        zIndex: 9.6,
      }),
    ).toEqual({ x: 10, y: 100, width: 1, height: 8, zIndex: 10 });
    const doc = {
      ...createBossBarPreset('mint'),
      layers: [
        {
          id: 'geometry',
          type: 'track',
          x: 22.25,
          y: 15,
          width: 40,
          height: 50,
          zIndex: 19,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={doc}
        boss={{
          name: 'Geometry',
          level: 1,
          currentHp: '800',
          maximumHp: '1000',
        }}
      />,
    );
    expect(html).toContain('left:22.25%;top:15%;width:40%;height:50%');
  });
  it('does not animate server snapshots and reads bounded hit/death durations', () => {
    const doc = {
      ...createBossBarPreset('mint'),
      animations: {
        hit: { kind: 'flash', durationMs: 500 },
        death: { kind: 'fade', durationMs: 1200 },
        criticalHit: {},
        heal: {},
      },
    };
    const boss = {
      name: 'Reactions',
      level: 1,
      currentHp: '500',
      maximumHp: '1000',
    };
    expect(
      renderToStaticMarkup(<BossBarRenderer document={doc} boss={boss} />),
    ).toContain('data-reaction="none"');
    expect(
      renderToStaticMarkup(
        <BossBarRenderer document={doc} boss={boss} hitPulse={1} />,
      ),
    ).toContain('data-reaction="none"');
    const death = renderToStaticMarkup(
      <BossBarRenderer
        document={doc}
        boss={boss}
        hitPulse={1}
        eventKind="death"
      />,
    );
    expect(death).toContain('data-reaction="none"');
    expect(death).toContain('--reaction-duration:1200ms');
    expect(bossBarReactionDuration(doc, 'hit')).toBe(500);
    expect(bossBarReactionDuration(doc, 'death')).toBe(1200);
    expect(
      bossBarReactionDuration(
        { ...doc, animations: { hit: { durationMs: Infinity } } },
        'hit',
      ),
    ).toBe(260);
    expect(
      bossBarReactionDuration(
        { ...doc, animations: { hit: { durationMs: 99999 } } },
        'hit',
      ),
    ).toBe(10000);
    expect(
      renderToStaticMarkup(
        <BossBarRenderer
          document={{
            ...doc,
            accessibility: {
              ...doc.accessibility,
              reducedMotionFallback: true,
            },
          }}
          boss={boss}
          hitPulse={1}
          eventKind="death"
        />,
      ),
    ).toContain('data-reaction="none"');
  });
  it('renders safe media layers and clips image fill to remaining HP', () => {
    const imageUrl =
      '/api/v1/public/media/10000000-0000-4000-8000-000000000001.gif';
    const imageDocument = {
      ...createBossBarPreset('mint'),
      layers: [
        {
          id: 'texture',
          type: 'fill',
          imageUrl,
          imageFit: 'fill',
          opacity: 0.7,
        },
        {
          id: 'decor',
          type: 'image',
          imageUrl,
          imageFit: 'contain',
          zIndex: 30,
        },
        { id: 'hidden', type: 'image', imageUrl, visible: false },
        {
          id: 'unsafe',
          type: 'image',
          imageUrl: 'https://untrusted.example/a.png',
        },
      ],
    };
    const html = renderToStaticMarkup(
      <BossBarRenderer
        document={imageDocument}
        boss={{
          name: 'Media boss',
          level: 1,
          currentHp: '250',
          maximumHp: '1000',
        }}
      />,
    );
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toContain(imageUrl);
    expect(html).toContain('object-fit:fill');
    expect(html).toContain('object-fit:contain');
    expect(html).toContain('inset(0 75% 0 0)');
    expect(html).toContain('opacity:0.7');
    expect(html).not.toContain('untrusted.example');
  });
  const document = createBossBarPreset('mint');
  const snapshot: Snapshot = {
    type: 'battle.snapshot.v1',
    schemaVersion: 1,
    overlayKind: 'boss-bar',
    latestSequence: '1',
    generatedAt: '2026-10-02T00:00:00Z',
    leaderboard: null,
    battle: {
      id: 'battle',
      level: 3,
      status: 'active',
      maximumHp: '1000',
      currentHp: '600',
      version: '1',
      sequence: '1',
      boss: {
        name: 'Mint boss',
        appearance: {
          accentColor: '#ff0000',
          images: {},
          sounds: {},
          hpBar: document,
        },
        bossBar: {
          templateId: 'old-template',
          revision: 1,
          document: createBossBarPreset('void'),
        },
      },
    },
  };
  it('renders the inline style before any hit, ahead of the assigned template', () => {
    const html = renderToStaticMarkup(
      <BossBar snapshot={snapshot} connection="connected" hitPulse={0} />,
    );
    expect(html).toContain('background:#35d998');
    expect(html).not.toContain('background:#985bff');
    expect(html).toContain('inset(0 40% 0 0)');
    expect(html).toContain('600 / 1');
  });
  it('falls back to the assigned template when the inline style is cleared', () => {
    const fallback = structuredClone(snapshot);
    delete fallback.battle!.boss!.appearance!.hpBar;
    const html = renderToStaticMarkup(
      <BossBar snapshot={fallback} connection="connected" hitPulse={0} />,
    );
    expect(html).toContain('background:#985bff');
    expect(html).not.toContain('background:#35d998');
  });
  it('replaces all settings with an independent preset document', () => {
    const changed = createBossBarPreset('mint');
    (changed.layers[0] as Record<string, unknown>).visible = false;
    (changed.layers[0] as Record<string, unknown>).x = 99;
    const reset = createBossBarPreset('classic');
    expect(reset.layers[0]).toEqual(defaultBossBarDocument.layers[0]);
    expect(reset.layers.find((layer) => layer.type === 'fill')?.color).toBe(
      '#dc2626',
    );
    expect(defaultBossBarDocument.layers[0]?.visible).toBeUndefined();
  });
});
