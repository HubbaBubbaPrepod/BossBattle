export type EditableDonationBand = Readonly<{
  minimumMajor: string;
  maximumMajor: string;
  damage: string;
}>;

export function validateDonationBands(
  bands: readonly EditableDonationBand[],
  currency: string,
): string | null {
  if (!/^[A-Z]{3}$/.test(currency)) {
    return 'Укажите валюту тремя латинскими буквами, например RUB.';
  }
  if (bands.length === 0) return 'Добавьте хотя бы один диапазон.';

  const normalized = bands.map((band, index) => ({
    index,
    minimum: majorToMinor(band.minimumMajor, currency),
    maximum:
      band.maximumMajor === ''
        ? null
        : majorToMinor(band.maximumMajor, currency),
    damage: band.damage,
  }));

  for (const band of normalized) {
    if (band.minimum === null || BigInt(band.minimum) <= 0n) {
      return `В диапазоне ${band.index + 1} минимальная сумма должна быть больше нуля.`;
    }
    if (band.maximum === null && bands[band.index]?.maximumMajor !== '') {
      return `В диапазоне ${band.index + 1} неверно указана максимальная сумма.`;
    }
    if (!/^\d+$/.test(band.damage) || BigInt(band.damage) <= 0n) {
      return `В диапазоне ${band.index + 1} урон должен быть больше нуля.`;
    }
    if (band.maximum !== null && BigInt(band.maximum) <= BigInt(band.minimum)) {
      return `В диапазоне ${band.index + 1} верхняя граница должна быть больше нижней.`;
    }
    if (band.maximum === null && band.index !== normalized.length - 1) {
      return 'Только последний диапазон может быть без верхнего лимита.';
    }
  }

  for (let index = 1; index < normalized.length; index += 1) {
    const previous = normalized[index - 1];
    const current = normalized[index];
    if (
      previous === undefined ||
      current === undefined ||
      previous.maximum === null ||
      current.minimum === null
    ) {
      continue;
    }
    if (BigInt(current.minimum) < BigInt(previous.maximum)) {
      return `Диапазоны ${index} и ${index + 1} пересекаются.`;
    }
  }

  return null;
}

export function calculateDonationPreview(
  bands: readonly EditableDonationBand[],
  major: string,
  currency: string,
): { index: number; damage: string } | null {
  const amount = majorToMinor(major, currency);
  if (amount === null) return null;
  const value = BigInt(amount);

  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index];
    if (band === undefined) continue;
    const minimum = majorToMinor(band.minimumMajor, currency);
    const maximum =
      band.maximumMajor === ''
        ? null
        : majorToMinor(band.maximumMajor, currency);
    if (
      minimum !== null &&
      value >= BigInt(minimum) &&
      (maximum === null || value < BigInt(maximum))
    ) {
      return { index, damage: band.damage };
    }
  }

  return null;
}

export function majorToMinor(value: string, currency: string): string | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;

  const digits = currencyDigits(currency);
  const [whole = '0', fraction = ''] = normalized.split('.');
  if (fraction.length > digits) return null;

  return (
    BigInt(whole) * 10n ** BigInt(digits) +
    BigInt(fraction.padEnd(digits, '0') || '0')
  ).toString();
}

export function minorToMajor(value: string, currency: string): string {
  const digits = currencyDigits(currency);
  const factor = 10n ** BigInt(digits);
  const amount = BigInt(value);
  if (digits === 0) return amount.toString();
  return `${amount / factor}.${(amount % factor).toString().padStart(digits, '0')}`
    .replace(/\.0+$/, '')
    .replace(/(\.\d*?)0+$/, '$1');
}

export function numericInput(value: string): string {
  return value
    .replace(',', '.')
    .replace(/[^\d.]/g, '')
    .replace(/(\..*)\./g, '$1');
}

export function formatMajor(value: string, currency: string): string {
  const amount = Number(value.replace(',', '.'));
  if (!Number.isFinite(amount)) return `— ${currency}`;
  try {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString('ru-RU')} ${currency}`;
  }
}

export function formatInteger(value: string): string {
  try {
    return BigInt(value).toLocaleString('ru-RU');
  } catch {
    return value;
  }
}

function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}
