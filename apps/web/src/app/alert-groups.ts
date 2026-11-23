import {
  ALERT_SOURCES,
  type AlertGroup,
  type AlertSource,
  type AlertVariation,
  type AlertVariationDocument,
  type AlertWidgetDocument,
} from './alert-widget-types';

export function withoutAlertGroups(
  document: AlertWidgetDocument,
): AlertVariationDocument {
  const settings = { ...document };
  delete settings.groups;
  return settings;
}

export function withAlertGroups(
  document: AlertWidgetDocument,
): AlertWidgetDocument {
  if (document.groups?.length) return document;
  const settings = withoutAlertGroups(document);
  return {
    ...document,
    groups: [
      {
        id: 'main',
        name: 'Группа 1',
        variations: ALERT_SOURCES.map((source) => ({
          id: `default-${source}`,
          name:
            source === 'donation'
              ? 'Вариация по умолчанию'
              : defaultVariationName(source),
          source,
          enabled: document.variants[source].enabled,
          minimumAmount: 0,
          minimumCurrency: 'ANY',
          document: settings,
        })),
      },
    ],
  };
}

export type AlertMatch = Readonly<{
  source: AlertSource;
  amountMinor?: string;
  currency?: string;
  testGroupId?: string;
  testVariationId?: string;
}>;

export function resolveAlertPresentation(
  document: AlertWidgetDocument,
  groupId: string | undefined,
  event: AlertMatch,
): AlertVariationDocument | undefined {
  if (document.groups?.length) {
    return selectAlertVariation(document, groupId, event)?.document;
  }
  if (groupId !== undefined && groupId !== 'main') return undefined;
  return document.variants[event.source].enabled ? document : undefined;
}

export function findAlertGroup(
  document: AlertWidgetDocument,
  groupId?: string,
): AlertGroup | undefined {
  const groups = document.groups;
  return groupId === undefined
    ? groups?.[0]
    : groups?.find((group) => group.id === groupId);
}

export function selectAlertVariation(
  document: AlertWidgetDocument,
  groupId: string | undefined,
  event: AlertMatch,
): AlertVariation | undefined {
  const group = findAlertGroup(document, groupId);
  if (
    group === undefined ||
    (event.testGroupId !== undefined && event.testGroupId !== group.id)
  )
    return undefined;
  if (event.testVariationId !== undefined) {
    return group.variations.find(
      (item) =>
        item.id === event.testVariationId &&
        item.source === event.source &&
        item.enabled,
    );
  }
  const currency = event.currency ?? 'RUB';
  return group.variations
    .filter(
      (item) =>
        item.enabled &&
        item.source === event.source &&
        (event.source !== 'donation' ||
          donationMeetsThreshold(
            event.amountMinor,
            currency,
            item.minimumAmount,
            item.minimumCurrency,
          )),
    )
    .sort((left, right) => {
      const amountDifference = right.minimumAmount - left.minimumAmount;
      if (amountDifference !== 0) return amountDifference;
      return (
        Number(right.minimumCurrency === currency) -
        Number(left.minimumCurrency === currency)
      );
    })[0];
}

export function donationMeetsThreshold(
  amountMinor: string | undefined,
  currency: string | undefined,
  minimumAmount: number,
  minimumCurrency: string | undefined,
): boolean {
  if (minimumAmount === 0) return true;
  if (amountMinor === undefined || !/^\d+$/.test(amountMinor)) return false;
  const paymentCurrency = currency ?? 'RUB';
  if ((minimumCurrency ?? 'RUB') !== paymentCurrency) return false;
  return (
    BigInt(amountMinor) >=
    BigInt(minimumAmount) *
      10n ** BigInt(currencyFractionDigits(paymentCurrency))
  );
}

function currencyFractionDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

function defaultVariationName(source: AlertSource): string {
  if (source === 'channel_points') return 'Баллы канала';
  if (source === 'follow') return 'Новый фолловер';
  if (source === 'subscription') return 'Подписка';
  if (source === 'resubscription') return 'Повторная подписка';
  return 'Подарочная подписка';
}
