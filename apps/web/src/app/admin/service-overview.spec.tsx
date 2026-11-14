import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminConsole } from './admin-console';
import {
  overviewLabels,
  overviewPeriod,
  readServiceOverview,
  serviceOverviewCsv,
} from './service-overview-contract';
const period = overviewPeriod('2026-10-01', '2026-10-01');
const counts = Object.fromEntries(
  Object.keys(overviewLabels).map((key) => [key, '0']),
);
const response = {
  period,
  generatedAt: '2026-10-03T00:00:00Z',
  current: {
    retainedAccounts: '9007199254740993',
    activeAccounts: '2',
    activeStreamerAccounts: '1',
    activeBattles: '1',
  },
  totals: counts,
  daily: [{ day: period.from, ...counts }],
  financials: { mode: 'disabled', moneyMovementEnabled: false },
  token: 'not-exported',
};
describe('service overview UI', () => {
  it('validates exact integer counts and strips non-report fields', () => {
    const report = readServiceOverview(response, period.from, period.through);
    expect(report.current.retainedAccounts).toBe('9007199254740993');
    expect(JSON.stringify(report)).not.toContain('not-exported');
  });
  it('rejects a stale period, omitted dates, inconsistent totals and monetary activation', () => {
    for (const patch of [
      { period: { ...period, from: '2026-10-02' } },
      { daily: [] },
      { totals: { ...counts, receivedEvents: '1' } },
      { financials: { mode: 'enabled', moneyMovementEnabled: true } },
      { current: { ...response.current, activeAccounts: 2 } },
    ])
      expect(() =>
        readServiceOverview(
          { ...response, ...patch },
          period.from,
          period.through,
        ),
      ).toThrow();
  });
  it('rejects inconsistent event categories, error counts and malformed CSV cells', () => {
    for (const patch of [
      { receivedEvents: '1' },
      { pendingEvents: '1' },
      { erroredPendingEvents: '1' },
      { appliedEvents: '1' },
      { retriedEvents: '1' },
      { registeredAccounts: '=cmd()' },
      { registeredAccounts: '01' },
    ])
      expect(() =>
        readServiceOverview(
          { ...response, daily: [{ day: period.from, ...counts, ...patch }] },
          period.from,
          period.through,
        ),
      ).toThrow();
  });
  it('bounds the UTC date range and validates real calendar days', () => {
    expect(overviewPeriod('2026-01-01', '2026-03-31').days).toBe(90);
    for (const [from, through] of [
      ['2026-01-01', '2026-04-01'],
      ['2026-02-30', '2026-03-01'],
      ['0000-01-01', '0000-01-01'],
      ['', '2026-10-01'],
    ])
      expect(() => overviewPeriod(from, through)).toThrow();
  });
  it('exports only dates and counts, with UTF-8 BOM and no private metadata', () => {
    const csv = serviceOverviewCsv(
      readServiceOverview(response, period.from, period.through),
    );
    expect(csv.startsWith('\uFEFFДень (UTC);')).toBe(true);
    expect(csv.split('\r\n')).toHaveLength(3);
    expect(csv).toContain('2026-10-01;0;0;');
    expect(csv).not.toContain('not-exported');
  });
  it('renders report tools for an analyst but no staff mutations', () => {
    const html = renderToStaticMarkup(
      <AdminConsole
        apiOrigin="http://localhost:3001"
        access={{
          role: 'analyst',
          permissions: ['access:read', 'reports:read'],
        }}
      />,
    );
    expect(html).toContain('Построить отчёт');
    expect(html).toContain('Финансовые операции отключены');
    expect(html).not.toContain('Загрузить аккаунт');
    expect(html).not.toContain('Скачать таблицу CSV');
  });
});
