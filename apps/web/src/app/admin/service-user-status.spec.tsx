import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  readUserStatus,
  userStatusBody,
  readUserStatusChange,
  ServiceUserStatusPanel,
  type UserStatusSnapshot,
} from './service-user-status';
const snapshot: UserStatusSnapshot = {
  accountId: '10000000-0000-4000-8000-000000000001',
  displayName: '<script>name</script>',
  publicSlug: 'demo',
  accountStatus: 'active',
  version: '9007199254740992',
};
describe('service account status UI contracts', () => {
  it('reads only minimal identity/status fields with an exact target and decimal version', () => {
    expect(
      readUserStatus(
        { ...snapshot, token: 'secret', email: 'private' },
        snapshot.accountId,
      ),
    ).toEqual(snapshot);
  });
  it.each([
    null,
    [],
    {},
    { ...snapshot, accountId: 'bad' },
    { ...snapshot, accountId: '10000000-0000-4000-8000-000000000002' },
    { ...snapshot, version: 0 },
    { ...snapshot, version: '-1' },
    { ...snapshot, version: '01' },
    { ...snapshot, accountStatus: 'unknown' },
    { ...snapshot, publicSlug: '' },
    { ...snapshot, displayName: null },
  ])('rejects invalid or mismatched snapshots %j', (value) => {
    expect(() => readUserStatus(value, snapshot.accountId)).toThrow();
  });
  it('requires confirmation and a trimmed reason, binds the loaded version and rejects a no-op or closed target', () => {
    expect(userStatusBody(snapshot, 'suspended', ' Decision ', true)).toEqual({
      status: 'suspended',
      reason: 'Decision',
      expectedVersion: snapshot.version,
      confirmed: true,
    });
    for (const [status, reason, confirmed] of [
      ['suspended', 'Decision', false],
      ['suspended', ' ', true],
      ['suspended', 'a'.repeat(1001), true],
      ['active', 'Decision', true],
    ] as const)
      expect(() =>
        userStatusBody(snapshot, status, reason, confirmed),
      ).toThrow();
    expect(() =>
      userStatusBody(
        { ...snapshot, accountStatus: 'closed' },
        'active',
        'Decision',
        true,
      ),
    ).toThrow();
  });
  it('verifies the exact one-step version change beyond JS safe integer range', () => {
    expect(() =>
      readUserStatusChange(
        { status: 'suspended', changed: true, version: '9007199254740993' },
        snapshot,
        'suspended',
      ),
    ).not.toThrow();
    for (const value of [
      null,
      { status: 'active', changed: true, version: '9007199254740993' },
      { status: 'suspended', changed: false, version: snapshot.version },
      { status: 'suspended', changed: true, version: '9007199254740994' },
    ])
      expect(() =>
        readUserStatusChange(value, snapshot, 'suspended'),
      ).toThrow();
  });
  it.each([true, false])(
    'does not expose mutation before loading the selected account, manage = %s',
    (manage) => {
      const html = renderToStaticMarkup(
        <ServiceUserStatusPanel
          accountId={snapshot.accountId}
          manage={manage}
          load={async () => null}
          onBusyChange={() => {}}
        />,
      );
      expect(html).toContain('Загрузить состояние');
      expect(html).not.toContain('Заблокировать аккаунт');
      expect(html).not.toContain('Причина решения');
    },
  );
});
