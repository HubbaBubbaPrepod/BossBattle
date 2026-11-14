export const overviewLabels = {
  registeredAccounts: 'Регистрации',
  receivedEvents: 'Входящие события',
  twitchEvents: 'Twitch-запросы',
  simulatorEvents: 'Симулятор',
  otherSourceEvents: 'Другие источники',
  pendingEvents: 'Ожидают обработки',
  processedEvents: 'Обработаны',
  otherStatusEvents: 'Другие статусы',
  appliedEvents: 'Результат: урон',
  ignoredEvents: 'Результат: игнорирование',
  erroredPendingEvents: 'Ожидают с ошибкой',
  retriedEvents: 'Повторные попытки',
} as const;
export type OverviewCounts = Record<keyof typeof overviewLabels, string>;
export type ServiceOverview = {
  generatedAt: string;
  period: ReturnType<typeof overviewPeriod>;
  current: {
    retainedAccounts: string;
    activeAccounts: string;
    activeStreamerAccounts: string;
    activeBattles: string;
  };
  totals: OverviewCounts;
  daily: (OverviewCounts & { day: string })[];
};
export function overviewPeriod(from: string, through: string) {
  const start = Date.parse(`${from}T00:00:00.000Z`),
    end = Date.parse(`${through}T00:00:00.000Z`);
  if (
    ![from, through].every((date) =>
      /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date),
    ) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    new Date(start).toISOString().slice(0, 10) !== from ||
    new Date(end).toISOString().slice(0, 10) !== through ||
    from.startsWith('0000') ||
    through === '9999-12-31' ||
    end < start ||
    end - start >= 90 * 86400000
  )
    throw new Error(
      'Выберите от 1 до 90 календарных дней. Даты считаются в UTC.',
    );
  return {
    from,
    through,
    days: (end - start) / 86400000 + 1,
    startAt: new Date(start).toISOString(),
    endBefore: new Date(end + 86400000).toISOString(),
    timeZone: 'UTC' as const,
  };
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректный отчёт сервера.');
  return value as Record<string, unknown>;
}
function counters(value: unknown, keys: readonly string[]) {
  const row = object(value);
  return Object.fromEntries(
    keys.map((key) => {
      if (typeof row[key] !== 'string' || !/^(0|[1-9]\d{0,23})$/.test(row[key]))
        throw new Error('Некорректный счётчик отчёта.');
      return [key, row[key]];
    }),
  ) as Record<string, string>;
}
export function readServiceOverview(
  value: unknown,
  from: string,
  through: string,
): ServiceOverview {
  const row = object(value),
    period = overviewPeriod(from, through),
    actual = object(row.period),
    money = object(row.financials);
  if (
    Object.entries(period).some(
      ([key, expected]) => actual[key] !== expected,
    ) ||
    typeof row.generatedAt !== 'string' ||
    !Number.isFinite(Date.parse(row.generatedAt)) ||
    money.mode !== 'disabled' ||
    money.moneyMovementEnabled !== false ||
    !Array.isArray(row.daily) ||
    row.daily.length !== period.days
  )
    throw new Error('Отчёт не соответствует запросу.');
  const keys = Object.keys(overviewLabels);
  const daily = row.daily.map((value, index) => {
    const day = object(value),
      expected = new Date(Date.parse(period.startAt) + index * 86400000)
        .toISOString()
        .slice(0, 10);
    if (day.day !== expected) throw new Error('Некорректные даты отчёта.');
    const counts = counters(day, keys) as OverviewCounts;
    const n = (key: keyof OverviewCounts) => BigInt(counts[key]);
    if (
      n('receivedEvents') !==
        n('twitchEvents') + n('simulatorEvents') + n('otherSourceEvents') ||
      n('receivedEvents') !==
        n('pendingEvents') + n('processedEvents') + n('otherStatusEvents') ||
      n('appliedEvents') + n('ignoredEvents') > n('processedEvents') ||
      n('erroredPendingEvents') > n('pendingEvents') ||
      n('retriedEvents') > n('receivedEvents')
    )
      throw new Error('Несогласованные счётчики отчёта.');
    return { day: expected, ...counts };
  });
  const totals = counters(row.totals, keys) as OverviewCounts;
  if (
    keys.some(
      (key) =>
        BigInt(totals[key as keyof OverviewCounts]) !==
        daily.reduce(
          (sum, day) => sum + BigInt(day[key as keyof OverviewCounts]),
          0n,
        ),
    )
  )
    throw new Error('Итоги не совпадают с таблицей.');
  const current = counters(row.current, [
    'retainedAccounts',
    'activeAccounts',
    'activeStreamerAccounts',
    'activeBattles',
  ]) as ServiceOverview['current'];
  if (
    BigInt(current.activeAccounts) > BigInt(current.retainedAccounts) ||
    BigInt(current.activeStreamerAccounts) > BigInt(current.activeAccounts)
  )
    throw new Error('Несогласованные показатели аккаунтов.');
  return { generatedAt: row.generatedAt, period, totals, daily, current };
}
export function serviceOverviewCsv(report: ServiceOverview) {
  const keys = Object.keys(overviewLabels) as (keyof OverviewCounts)[];
  // Only verified dates/counts; no formula-bearing free text or private account fields.
  return (
    '\uFEFF' +
    [
      ['День (UTC)', ...keys.map((key) => overviewLabels[key])].join(';'),
      ...report.daily.map((day) =>
        [day.day, ...keys.map((key) => day[key])].join(';'),
      ),
    ].join('\r\n') +
    '\r\n'
  );
}
