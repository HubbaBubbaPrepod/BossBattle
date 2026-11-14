import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  readStatusAudit,
  statusAuditPath,
  ServiceStatusAuditPanel,
} from './service-status-audit';
const id = '10000000-0000-4000-8000-000000000001';
const row = {
  id,
  actorAccountId: id,
  targetAccountId: id,
  previousStatus: 'active',
  nextStatus: 'suspended',
  previousVersion: '9007199254740993',
  nextVersion: '9007199254740994',
  reason: '<script>plain text</script>',
  createdAt: '2026-10-10T00:00:00Z',
};
describe('status audit frontend contract', () => {
  it('keeps exact versions and only minimal audit fields', () => {
    expect(
      readStatusAudit(
        { items: [{ ...row, secret: 'hidden' }], nextCursor: id },
        id,
      ),
    ).toEqual({ items: [row], nextCursor: id });
  });
  it.each([
    { id: 'bad' },
    { actorAccountId: 'bad' },
    { targetAccountId: 'bad' },
    { previousStatus: 'unknown' },
    { nextStatus: 'closed' },
    { nextStatus: 'active' },
    { previousVersion: 1 },
    { nextVersion: '9007199254740995' },
    { reason: '' },
    { reason: 'x'.repeat(1001) },
    { createdAt: 'bad' },
  ])('rejects malformed decisions %j', (override) => {
    expect(() =>
      readStatusAudit({ items: [{ ...row, ...override }], nextCursor: null }),
    ).toThrow();
  });
  it('rejects wrong filters, duplicate rows, oversized pages and invalid cursors', () => {
    for (const page of [
      null,
      { items: Array(26).fill(row), nextCursor: null },
      { items: [row, row], nextCursor: null },
      { items: [], nextCursor: id },
      { items: [row], nextCursor: 'bad' },
    ])
      expect(() => readStatusAudit(page)).toThrow();
    expect(() =>
      readStatusAudit(
        { items: [row], nextCursor: null },
        '10000000-0000-4000-8000-000000000002',
      ),
    ).toThrow();
  });
  it('builds bounded encoded filter and cursor queries', () => {
    expect(statusAuditPath('')).toBe(
      '/api/v1/admin/user-status-audit?limit=25',
    );
    expect(statusAuditPath(` ${id} `, id)).toBe(
      `/api/v1/admin/user-status-audit?limit=25&targetAccountId=${id}&before=${id}`,
    );
    expect(() => statusAuditPath('bad')).toThrow();
    expect(() => statusAuditPath('', 'bad')).toThrow();
  });
  it('does not request or render decisions before explicit loading', () => {
    const html = renderToStaticMarkup(
      <ServiceStatusAuditPanel
        load={async () => {
          throw new Error('Unexpected request');
        }}
      />,
    );
    expect(html).toContain('Журнал ещё не загружен');
    expect(html).not.toContain('plain text');
  });
});
