const currencies = new Set([
  'EUR',
  'USD',
  'RUB',
  'BYN',
  'KZT',
  'UAH',
  'BRL',
  'TRY',
]);
export function readDonationAlertsResource(value: unknown) {
  if (!isRecord(value) || value.name !== 'donation') return undefined;
  const resource = value;
  const id = resource.id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1)
    return undefined;
  const currency = resource.currency;
  if (typeof currency !== 'string' || !currencies.has(currency))
    return undefined;
  const amountMinor = readMinor(resource.amount);
  if (amountMinor === undefined || amountMinor <= 0n) return undefined;
  if (
    typeof resource.username !== 'string' ||
    !resource.username.trim() ||
    resource.username.length > 255
  )
    return undefined;
  const message =
    resource.message_type === 'text' && typeof resource.message === 'string'
      ? resource.message.slice(0, 2000).trim()
      : undefined;
  return {
    id,
    currency,
    amountMinor,
    username: resource.username.trim(),
    message: message || undefined,
  };
}

function readMinor(value: unknown): bigint | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  // Convert through the decimal representation, never Math.round(amount * 100).
  const text = String(value);
  const match = /^(0|[1-9]\d{0,13})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return undefined;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
