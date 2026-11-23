import { describe, expect, it } from 'vitest';
import { defaultAlertWidgetDocument } from './alert-widget-types';
import {
  donationMeetsThreshold,
  resolveAlertPresentation,
  selectAlertVariation,
  withAlertGroups,
} from './alert-groups';

describe('alert groups', () => {
  it('skips a queued test if its variation was disabled before playback', () => {
    const settings = withAlertGroups(defaultAlertWidgetDocument());
    const group = settings.groups![0]!;
    const event = {
      source: 'donation',
      testGroupId: group.id,
      testVariationId: 'default-donation',
    } as const;
    expect(resolveAlertPresentation(settings, group.id, event)).toBe(
      group.variations[0]!.document,
    );
    const updated = {
      ...settings,
      groups: [{
        ...group,
        variations: group.variations.map((variation) =>
          variation.id === event.testVariationId
            ? { ...variation, enabled: false }
            : variation,
        ),
      }],
    };
    expect(resolveAlertPresentation(updated, group.id, event)).toBeUndefined();
  });
  it('migrates existing source settings into one group without losing sources', () => {
    const document = withAlertGroups(defaultAlertWidgetDocument());
    expect(document.groups).toHaveLength(1);
    expect(document.groups?.[0]?.variations.map((item) => item.source)).toEqual(
      [
        'donation',
        'channel_points',
        'follow',
        'subscription',
        'resubscription',
        'gift_subscription',
      ],
    );
  });

  it('chooses the highest matching donation threshold within its group', () => {
    const document = withAlertGroups(defaultAlertWidgetDocument());
    const group = document.groups![0]!;
    const high = {
      ...group.variations[0]!,
      id: 'high',
      name: 'От 100 ₽',
      minimumAmount: 100,
      minimumCurrency: 'RUB',
    };
    const settings = {
      ...document,
      groups: [{ ...group, variations: [...group.variations, high] }],
    };
    expect(
      selectAlertVariation(settings, group.id, {
        source: 'donation',
        amountMinor: '5000',
      })?.id,
    ).toBe('default-donation');
    expect(
      selectAlertVariation(settings, group.id, {
        source: 'donation',
        amountMinor: '15000',
      })?.id,
    ).toBe('high');
    expect(
      selectAlertVariation(settings, 'missing', {
        source: 'donation',
        amountMinor: '15000',
      }),
    ).toBeUndefined();
  });

  it('routes targeted tests to only the selected group and variation', () => {
    const document = withAlertGroups(defaultAlertWidgetDocument());
    expect(
      selectAlertVariation(document, 'main', {
        source: 'donation',
        testGroupId: 'other',
        testVariationId: 'default-donation',
      }),
    ).toBeUndefined();
    expect(
      selectAlertVariation(document, 'main', {
        source: 'donation',
        testGroupId: 'main',
        testVariationId: 'default-donation',
      })?.id,
    ).toBe('default-donation');
  });

  it('matches donation thresholds in the payment currency without converting', () => {
    const document = withAlertGroups(defaultAlertWidgetDocument());
    const group = document.groups![0]!;
    const fallback = group.variations[0]!;
    const settings = {
      ...document,
      groups: [
        {
          ...group,
          variations: [
            fallback,
            {
              ...fallback,
              id: 'rub',
              minimumAmount: 100,
              minimumCurrency: 'RUB',
            },
            {
              ...fallback,
              id: 'usd',
              minimumAmount: 5,
              minimumCurrency: 'USD',
            },
            {
              ...fallback,
              id: 'jpy',
              minimumAmount: 1000,
              minimumCurrency: 'JPY',
            },
          ],
        },
      ],
    };
    const selected = (currency: string, amountMinor: string) =>
      selectAlertVariation(settings, group.id, {
        source: 'donation',
        currency,
        amountMinor,
      })?.id;
    expect(selected('RUB', '10000')).toBe('rub');
    expect(selected('USD', '500')).toBe('usd');
    expect(selected('USD', '499')).toBe(fallback.id);
    expect(selected('JPY', '1000')).toBe('jpy');
    expect(selected('EUR', '100000')).toBe(fallback.id);
  });

  it('applies speech thresholds with the currency minor-unit precision', () => {
    expect(donationMeetsThreshold('500', 'USD', 5, 'USD')).toBe(true);
    expect(donationMeetsThreshold('499', 'USD', 5, 'USD')).toBe(false);
    expect(donationMeetsThreshold('500', 'USD', 5, 'RUB')).toBe(false);
    expect(donationMeetsThreshold('500', 'JPY', 500, 'JPY')).toBe(true);
    expect(donationMeetsThreshold('1', 'EUR', 0, 'RUB')).toBe(true);
    expect(donationMeetsThreshold(undefined, 'USD', 5, 'USD')).toBe(false);
  });
});
