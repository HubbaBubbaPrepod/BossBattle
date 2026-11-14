import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ServiceUsersPanel, readServiceUsers } from './service-users';
import { AdminConsole } from './admin-console';

const item = {
  accountId: '10000000-0000-4000-8000-000000000001',
  displayName: '<script>test</script>',
  publicSlug: 'demo',
  twitchLogin: null,
  accountStatus: 'active',
  accessRole: 'member',
};
describe('minimal service user results', () => {
  it('strips unrelated fields and preserves nullable access', () => {
    expect(
      readServiceUsers({
        items: [{ ...item, token: 'secret', accessRole: null }],
        nextCursor: null,
      }),
    ).toEqual({ items: [{ ...item, accessRole: null }], nextCursor: null });
  });
  it.each([
    null,
    { items: [], nextCursor: item.accountId },
    { items: [item, item], nextCursor: null },
    { items: [{ ...item, accountId: 'bad' }], nextCursor: null },
    { items: [{ ...item, accountStatus: 'unknown' }], nextCursor: null },
    { items: [{ ...item, accessRole: 'owner' }], nextCursor: null },
    { items: Array(26).fill(item), nextCursor: null },
    { items: [item], nextCursor: item.accountId },
  ])('rejects malformed results %j', (value) =>
    expect(() => readServiceUsers(value)).toThrow(),
  );
  it('validates an ordered full-page cursor', () => {
    const items = Array.from({ length: 25 }, (_, index) => ({
      ...item,
      accountId: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    }));
    expect(
      readServiceUsers({ items, nextCursor: items.at(-1)!.accountId }).items,
    ).toHaveLength(25);
    expect(() =>
      readServiceUsers({ items, nextCursor: item.accountId }),
    ).toThrow();
    expect(() =>
      readServiceUsers({ items: items.toReversed(), nextCursor: null }),
    ).toThrow();
  });
  it('does not show fake empty results or mutation controls before searching', () => {
    const html = renderToStaticMarkup(
      <ServiceUsersPanel load={async () => null} />,
    );
    expect(html).toContain('Результаты ещё не загружены');
    expect(html).not.toContain('Совпадений нет');
    expect(html).not.toContain('Проверить служебную роль');
  });
  it('gives support search, without staff or report controls', () => {
    const html = renderToStaticMarkup(
      <AdminConsole
        apiOrigin="http://localhost:3001"
        access={{
          role: 'support',
          permissions: [
            'access:read',
            'users:read',
            'support:manage',
            'delivery:read',
          ],
        }}
      />,
    );
    expect(html).toContain('Найти пользователей');
    expect(html).not.toContain('Проверить служебную роль');
    expect(html).not.toContain('Построить отчёт');
    expect(html).not.toContain('Журнал действий');
  });
  it('does not give analysts a user-search tab', () => {
    const html = renderToStaticMarkup(
      <AdminConsole
        apiOrigin="http://localhost:3001"
        access={{
          role: 'analyst',
          permissions: ['access:read', 'reports:read'],
        }}
      />,
    );
    expect(html).not.toContain('Найти пользователей');
  });
});
