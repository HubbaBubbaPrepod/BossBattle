import { describe, expect, it } from 'vitest';
import {
  defaultLeaderboardWidgetDocument,
  validateLeaderboardWidgetDocument,
} from './leaderboard-widget-store.js';

describe('leaderboard widget document', () => {
  it.each([
    ['textStrokeWidth', -1], ['textStrokeWidth', 13],
    ['textShadowBlur', 41], ['textShadowBlur', '20'],
    ['textStrokeColor', 'red'], ['textShadowColor', '#xyzxyz'],
  ])('rejects invalid text treatment %s=%s', (field, value) => {
    const document = structuredClone(defaultLeaderboardWidgetDocument());
    Object.assign(document.widgets[0]!.style, { [field]: value });
    expect(() => validateLeaderboardWidgetDocument(document)).toThrow(/widget.style/);
  });
  it('accepts stroke and disabled shadow settings', () => {
    const document = structuredClone(defaultLeaderboardWidgetDocument());
    Object.assign(document.widgets[0]!.style, {
      textStrokeColor: '#123456', textStrokeWidth: 12,
      textShadowColor: '#abcdef', textShadowBlur: 0,
    });
    expect(() => validateLeaderboardWidgetDocument(document)).not.toThrow();
  });
  it('accepts optional title visibility and rejects non-boolean values', () => {
    const document = defaultLeaderboardWidgetDocument();
    for (const showTitle of [undefined, true, false]) {
      const copy = structuredClone(document);
      Object.assign(copy.widgets[0]!.style, { showTitle });
      expect(() => validateLeaderboardWidgetDocument(copy)).not.toThrow();
    }
    const invalid = structuredClone(document);
    Object.assign(invalid.widgets[0]!.style, { showTitle: 'false' });
    expect(() => validateLeaderboardWidgetDocument(invalid)).toThrow(/showTitle/);
  });
  it.each(
    [
      null,
      [],
      { mode: 'unknown', durationSeconds: 10 },
      { mode: ['list'], durationSeconds: 10 },
      { mode: 'slider', durationSeconds: 1 },
      { mode: 'ticker', durationSeconds: 121 },
      { mode: 'credits', durationSeconds: '20' },
      { mode: 'list', durationSeconds: 2.5 },
    ].map((value) => [value]),
  )('rejects invalid display settings %j', (display) => {
    const document = defaultLeaderboardWidgetDocument();
    expect(() =>
      validateLeaderboardWidgetDocument({
        ...document,
        widgets: [{ ...document.widgets[0], display }],
      }),
    ).toThrow(/display/);
  });
  it.each(['list', 'slider', 'ticker', 'credits'])(
    'accepts independent %s display settings and legacy widgets',
    (mode) => {
      const document = defaultLeaderboardWidgetDocument();
      expect(() =>
        validateLeaderboardWidgetDocument({
          ...document,
          widgets: [
            { ...document.widgets[0], display: { mode, durationSeconds: 2 } },
            document.widgets[1],
          ],
        }),
      ).not.toThrow();
    },
  );
  it('starts with separately addressable weekly and all-time widgets', () => {
    const document = defaultLeaderboardWidgetDocument();
    expect(() => validateLeaderboardWidgetDocument(document)).not.toThrow();
    expect(document.widgets.map((widget) => widget.id)).toEqual([
      'weekly',
      'lifetime',
    ]);
  });

  it('rejects duplicate links and unsafe background images', () => {
    const document = defaultLeaderboardWidgetDocument();
    expect(() =>
      validateLeaderboardWidgetDocument({
        ...document,
        widgets: [document.widgets[0], document.widgets[0]],
      }),
    ).toThrow(/unique/);
    expect(() =>
      validateLeaderboardWidgetDocument({
        ...document,
        widgets: [
          {
            ...document.widgets[0],
            style: {
              ...document.widgets[0]?.style,
              backgroundImageUrl: 'javascript:alert(1)',
            },
          },
        ],
      }),
    ).toThrow(/backgroundImageUrl/);
  });

  it('accepts canvas layers and rejects duplicate or unsafe layer assets', () => {
    const document = defaultLeaderboardWidgetDocument();
    const textLayer = {
      id: 'title',
      name: 'Title',
      kind: 'text' as const,
      visible: true,
      placement: 'front' as const,
      x: 10,
      y: 10,
      width: 80,
      height: 20,
      opacity: 100,
      rotation: 0,
      text: 'TOP DAMAGE',
      color: '#ffffff',
      fontSize: 36,
      align: 'center' as const,
    };
    const widget = { ...document.widgets[0], layers: [textLayer] };
    expect(() =>
      validateLeaderboardWidgetDocument({ ...document, widgets: [widget] }),
    ).not.toThrow();
    expect(() =>
      validateLeaderboardWidgetDocument({
        ...document,
        widgets: [{ ...widget, layers: [textLayer, textLayer] }],
      }),
    ).toThrow(/unique/);
    expect(() =>
      validateLeaderboardWidgetDocument({
        ...document,
        widgets: [
          {
            ...widget,
            layers: [
              {
                ...textLayer,
                id: 'image',
                kind: 'image',
                imageUrl: 'https://evil.example/a.png',
              },
            ],
          },
        ],
      }),
    ).toThrow(/imageUrl/);
  });
});
