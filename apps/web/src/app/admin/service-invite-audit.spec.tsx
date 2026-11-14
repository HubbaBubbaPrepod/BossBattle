import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  inviteAuditPath,
  readInviteAudit,
  ServiceInviteAuditPanel,
} from './service-invite-audit';
const id = '60000000-0000-4000-8000-000000000001';
const row = {
  id,
  actorAccountId: id,
  inviteId: id,
  action: 'created',
  reason: '<script>literal</script>',
  expiresAt: null,
  createdAt: '2026-10-10T00:00:00Z',
};
describe('invitation audit frontend', () => {
  it('projects only minimal fields, accepts both decisions and filters case-insensitively', () => {
    expect(
      readInviteAudit(
        {
          items: [{ ...row, code: 'hidden', codeHash: 'hidden' }],
          nextCursor: id,
        },
        id.toUpperCase(),
      ),
    ).toEqual({ items: [row], nextCursor: id });
    expect(
      readInviteAudit({
        items: [{ ...row, action: 'revoked' }],
        nextCursor: null,
      }).items[0]!.action,
    ).toBe('revoked');
  });
  it.each([
    { id: 'bad' },
    { actorAccountId: 'bad' },
    { inviteId: 'bad' },
    { action: 'redeemed' },
    { reason: '' },
    { reason: ' '.repeat(2) },
    { reason: 'x'.repeat(1001) },
    { createdAt: 'bad' },
    { expiresAt: 'bad' },
  ])('rejects invalid rows %j', (override) => {
    expect(() =>
      readInviteAudit({ items: [{ ...row, ...override }], nextCursor: null }),
    ).toThrow();
  });
  it('rejects duplicates, oversized pages, mismatched filter and looping cursors', () => {
    for (const page of [
      null,
      {},
      { items: [row, row], nextCursor: null },
      { items: Array(26).fill(row), nextCursor: null },
      { items: [], nextCursor: id },
      { items: [row], nextCursor: 'bad' },
    ])
      expect(() => readInviteAudit(page)).toThrow();
    expect(() =>
      readInviteAudit(
        { items: [row], nextCursor: null },
        '60000000-0000-4000-8000-000000000002',
      ),
    ).toThrow();
    expect(() =>
      readInviteAudit({ items: [row], nextCursor: null }, '', id),
    ).toThrow();
  });
  it('builds bounded queries and rejects malformed filters before loading', () => {
    expect(inviteAuditPath('')).toBe('/api/v1/admin/invite-audit?limit=25');
    expect(inviteAuditPath(` ${id} `, id)).toBe(
      `/api/v1/admin/invite-audit?limit=25&inviteId=${id}&before=${id}`,
    );
    expect(() => inviteAuditPath('bad')).toThrow();
    expect(() => inviteAuditPath('', 'bad')).toThrow();
  });
  it('does not fetch on render and identifies the limited audit scope', () => {
    const html = renderToStaticMarkup(
      <ServiceInviteAuditPanel
        load={async () => {
          throw new Error('unexpected fetch');
        }}
      />,
    );
    expect(html).toContain('Журнал ещё не загружен.');
    expect(html).toContain('старые выдачи через CLI');
  });
});
