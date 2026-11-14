import { describe, expect, it } from 'vitest';
import { serviceReportRange } from './service-report-store.js';

describe('service report calendar bounds', () => {
  it('uses an inclusive UTC calendar period with an exclusive upper bound', () => {
    expect(serviceReportRange('2026-10-01', '2026-10-03')).toEqual({
      from: '2026-10-01',
      through: '2026-10-03',
      startAt: '2026-10-01T00:00:00.000Z',
      endBefore: '2026-10-04T00:00:00.000Z',
      days: 3,
      timeZone: 'UTC',
    });
  });
  it('accepts leap days and exactly 90 days', () => {
    expect(serviceReportRange('2024-02-29', '2024-02-29').days).toBe(1);
    expect(serviceReportRange('2026-01-01', '2026-03-31').days).toBe(90);
  });
  it.each([
    [undefined, undefined],
    [['2026-10-01'], '2026-10-03'],
    ['2026-10-01', ['2026-10-03']],
    ['2026-02-29', '2026-03-01'],
    ['2026-02-30', '2026-03-01'],
    ['2026-13-01', '2026-13-02'],
    ['2026-10-03', '2026-10-01'],
    ['2026-01-01', '2026-04-01'],
    ['2026-10-01T00:00:00Z', '2026-10-03'],
    ['0000-01-01', '0000-01-01'],
    ['9999-12-31', '9999-12-31'],
    ['2026-1-1', '2026-01-01'],
  ])('rejects invalid or unbounded range %j / %j', (from, through) => {
    expect(() => serviceReportRange(from, through)).toThrow(RangeError);
  });
});
