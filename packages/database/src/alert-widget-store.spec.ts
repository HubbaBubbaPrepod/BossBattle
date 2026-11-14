import { describe, expect, it } from 'vitest';
import {
  defaultAlertWidgetDocument,
  validateAlertWidgetDocument,
} from './alert-widget-store.js';

describe('alert widget document', () => {
  it('provides a complete valid default for every event source', () => {
    const document = defaultAlertWidgetDocument();
    expect(() => validateAlertWidgetDocument(document)).not.toThrow();
    expect(Object.keys(document.variants)).toEqual([
      'donation',
      'channel_points',
      'follow',
      'subscription',
      'resubscription',
      'gift_subscription',
    ]);
  });

  it('rejects unsafe assets and out-of-range layer values', () => {
    const document = defaultAlertWidgetDocument();
    expect(() =>
      validateAlertWidgetDocument({
        ...document,
        card: { ...document.card, width: 20 },
      }),
    ).toThrow(/card\.width/);
    expect(() =>
      validateAlertWidgetDocument({
        ...document,
        playback: { ...document.playback, soundUrl: 'javascript:alert(1)' },
      }),
    ).toThrow(/playback\.soundUrl/);
  });

  it('accepts full-page layouts and validates playback settings', () => {
    const document = defaultAlertWidgetDocument();
    for (const layout of [
      'image-top',
      'image-bottom',
      'image-left',
      'image-right',
      'image-background',
    ] as const) {
      expect(() =>
        validateAlertWidgetDocument({
          ...document,
          card: { ...document.card, layout },
        }),
      ).not.toThrow();
    }
    expect(() =>
      validateAlertWidgetDocument({
        ...document,
        speech: { ...document.speech!, volume: 101 },
      }),
    ).toThrow(/speech\.volume/);
    expect(() =>
      validateAlertWidgetDocument({
        ...document,
        speech: { ...document.speech!, minimumCurrency: 'usd' },
      }),
    ).toThrow(/speech\.minimumCurrency/);
  });

  it('accepts independent group variations and rejects nested groups', () => {
    const document = defaultAlertWidgetDocument();
    const grouped = {
      ...document,
      groups: [
        {
          id: 'main',
          name: 'Группа 1',
          variations: [
            {
              id: 'donation-basic',
              name: 'Обычный донат',
              source: 'donation',
              enabled: true,
              minimumAmount: 0,
              document,
            },
          ],
        },
      ],
    };
    expect(() => validateAlertWidgetDocument(grouped)).not.toThrow();
    expect(() =>
      validateAlertWidgetDocument({
        ...grouped,
        groups: [
          {
            ...grouped.groups[0]!,
            variations: [
              {
                ...grouped.groups[0]!.variations[0]!,
                minimumAmount: 5,
                minimumCurrency: 'USD',
              },
            ],
          },
        ],
      }),
    ).not.toThrow();
    expect(() =>
      validateAlertWidgetDocument({
        ...grouped,
        groups: [
          {
            ...grouped.groups[0]!,
            variations: [
              {
                ...grouped.groups[0]!.variations[0]!,
                minimumAmount: 5,
                minimumCurrency: 'ANY',
              },
            ],
          },
        ],
      }),
    ).toThrow(/minimumCurrency/);
    expect(() =>
      validateAlertWidgetDocument({
        ...grouped,
        groups: [
          {
            ...grouped.groups[0]!,
            variations: [
              { ...grouped.groups[0]!.variations[0]!, document: grouped },
            ],
          },
        ],
      }),
    ).toThrow(/nested groups/);
  });

  it('validates independent full-canvas text and image layers', () => {
    const document = defaultAlertWidgetDocument();
    const textLayer = {
      id: 'headline',
      name: 'Headline',
      kind: 'text',
      visible: true,
      placement: 'front',
      x: 10,
      y: 70,
      width: 80,
      height: 20,
      opacity: 100,
      rotation: 0,
      text: '{username}, {amount}',
      font: 'vcr',
      fontSize: 48,
      color: '#ffffff',
      align: 'center',
      strokeColor: '#000000',
      strokeWidth: 2,
      shadowColor: '#000000',
      shadowBlur: 5,
    };
    expect(() =>
      validateAlertWidgetDocument({ ...document, layers: [textLayer] }),
    ).not.toThrow();
    expect(() =>
      validateAlertWidgetDocument({
        ...document,
        layers: [textLayer, textLayer],
      }),
    ).toThrow(/unique/);
    expect(() =>
      validateAlertWidgetDocument({
        ...document,
        layers: [
          { ...textLayer, kind: 'image', imageUrl: 'javascript:alert(1)' },
        ],
      }),
    ).toThrow(/imageUrl/);
  });
});
