import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AdminConsole } from './admin-console';
import {
  isAccountId,
  readStaffAccess,
  readStaffAccount,
  readStaffAudit,
  readStaffChange,
  staffAuditPath,
  staffChangeBody,
  staffErrorMessage,
  type StaffAccount,
} from './staff-contract';

const id = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const account: StaffAccount = {
  accountId: id,
  displayName: '<Owner>',
  publicSlug: 'owner',
  accountStatus: 'active',
  role: null,
  version: '9007199254740993',
};
const entry = {
  id,
  actorAccountId: other,
  targetAccountId: id,
  previousRole: null,
  nextRole: 'support',
  previousVersion: '9007199254740993',
  nextVersion: '9007199254740994',
  reason: '<script>reason</script>',
  createdAt: '2026-10-03T12:00:00.123456Z',
};
describe('staff frontend contracts', () => {
  it('requires UUIDs, not Twitch names or URL fragments', () => {
    expect(isAccountId(id)).toBe(true);
    for (const value of [
      'zxchubbabubba',
      '../staff',
      '',
      '10000000-0000-0000-0000-000000000001',
    ])
      expect(isAccountId(value)).toBe(false);
  });
  it('reads only known access roles and permission labels', () => {
    expect(
      readStaffAccess({
        role: 'owner',
        permissions: ['access:read', 'staff:manage'],
      }).role,
    ).toBe('owner');
    for (const value of [
      null,
      {},
      { role: 'operator', permissions: [] },
      { role: 'support', permissions: ['constructor'] },
      { role: 'owner', permissions: ['staff:manage'] },
    ])
      expect(() => readStaffAccess(value)).toThrow();
  });
  it('validates account identity and preserves exact bigint version strings', () => {
    expect(readStaffAccount({ ...account, token: 'not-returned' }, id)).toEqual(
      account,
    );
    expect(readStaffAccount(account, id.toUpperCase())).toEqual(account);
    for (const patch of [
      { accountId: other },
      { version: 9007199254740993 },
      { version: '01' },
      { role: 'operator' },
      { accountStatus: 'unknown' },
    ])
      expect(() => readStaffAccount({ ...account, ...patch }, id)).toThrow();
  });
  it('builds a confirmed reasoned mutation from the loaded version, without an actor override', () => {
    expect(staffChangeBody(account, 'support', '  onboarding  ', true)).toEqual(
      {
        role: 'support',
        expectedVersion: '9007199254740993',
        reason: 'onboarding',
        confirmed: true,
      },
    );
    expect(
      staffChangeBody({ ...account, role: 'owner' }, null, 'Revoke', true).role,
    ).toBeNull();
  });
  it('does not allow unconfirmed, no-op, empty or oversized reasons', () => {
    expect(() =>
      staffChangeBody(account, 'support', 'Reason', false),
    ).toThrow();
    expect(() => staffChangeBody(account, null, 'Reason', true)).toThrow();
    for (const reason of ['', '  ', 'x'.repeat(1001)])
      expect(() => staffChangeBody(account, 'support', reason, true)).toThrow();
  });
  it.each(['restricted', 'suspended', 'closed'] as const)(
    'only allows revocation for %s accounts',
    (accountStatus) => {
      const inactive = { ...account, role: 'support' as const, accountStatus };
      expect(() =>
        staffChangeBody(inactive, 'owner', 'Reason', true),
      ).toThrow();
      expect(staffChangeBody(inactive, null, 'Revoke', true).role).toBeNull();
    },
  );
  it('requires a consistent response before showing a successful change', () => {
    expect(
      readStaffChange(
        { role: 'support', changed: true, version: '9007199254740994' },
        account,
        'support',
      ).changed,
    ).toBe(true);
    for (const patch of [
      { role: 'owner' },
      { version: '9007199254740995' },
      { changed: 'true' },
      { changed: false, version: account.version },
      { version: 2 },
    ])
      expect(() =>
        readStaffChange(
          {
            role: 'support',
            changed: true,
            version: '9007199254740994',
            ...patch,
          },
          account,
          'support',
        ),
      ).toThrow();
  });
  it('reads exact audit versions and ignores unrelated response fields', () => {
    expect(
      readStaffAudit({
        items: [{ ...entry, secret: 'unused' }],
        nextCursor: id,
      }),
    ).toEqual({ items: [entry], nextCursor: id });
    expect(readStaffAudit({ items: [], nextCursor: null })).toEqual({
      items: [],
      nextCursor: null,
    });
  });
  it('rejects malformed, duplicate, oversized pages and mismatched cursors', () => {
    for (const value of [
      null,
      { items: [] },
      { items: [], nextCursor: id },
      { items: [entry], nextCursor: other },
      { items: [entry, entry], nextCursor: null },
      { items: Array(26).fill(entry), nextCursor: null },
    ])
      expect(() => readStaffAudit(value)).toThrow();
    for (const patch of [
      { id: 'bad' },
      { actorAccountId: '' },
      { nextRole: 'constructor' },
      { previousVersion: '01' },
      { nextVersion: '9007199254740995' },
      { createdAt: 'bad' },
      { reason: '' },
    ])
      expect(() =>
        readStaffAudit({ items: [{ ...entry, ...patch }], nextCursor: null }),
      ).toThrow();
  });
  it('uses bounded keyset queries, including a filter only when requested', () => {
    expect(staffAuditPath('')).toBe('/api/v1/admin/staff-audit?limit=25');
    expect(staffAuditPath(` ${id} `, other)).toBe(
      `/api/v1/admin/staff-audit?limit=25&targetAccountId=${id}&before=${other}`,
    );
    expect(() => staffAuditPath('nickname')).toThrow();
    expect(() => staffAuditPath('', '../cursor')).toThrow();
  });
  it('shows actionable safe errors instead of raw server or secret-bearing output', () => {
    expect(staffErrorMessage(403)).toContain('Доступ отозван');
    expect(staffErrorMessage(401)).toContain('Сессия завершена');
    expect(staffErrorMessage(409, 'staff_last_owner')).toContain('последнего');
    expect(staffErrorMessage(409, 'staff_version_conflict')).toContain(
      'заново',
    );
    expect(staffErrorMessage(500, 'token=secret')).not.toContain('secret');
  });
  it('renders owner controls without an enabled mutation or automatic lookup', () => {
    const html = renderToStaticMarkup(
      <AdminConsole
        apiOrigin="http://localhost:3001"
        access={{ role: 'owner', permissions: ['access:read', 'staff:manage'] }}
      />,
    );
    expect(html).toContain('Сотрудники');
    expect(html).toContain('Журнал действий');
    expect(html).toContain('disabled=""');
    expect(html).not.toContain('Сохранить права');
    expect(html).not.toContain('textarea');
  });
  it.each(['support', 'content', 'analyst'] as const)(
    'does not render owner controls for %s',
    (role) => {
      const html = renderToStaticMarkup(
        <AdminConsole
          apiOrigin="http://localhost:3001"
          access={{ role, permissions: ['access:read', 'staff:manage'] }}
        />,
      );
      expect(html).toContain('Ваши разрешения');
      expect(html).not.toContain('Загрузить аккаунт');
      expect(html).not.toContain('<form');
    },
  );
});
