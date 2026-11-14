import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readContentQueue, ServiceContentPanel } from './service-content';
import { AdminConsole } from './admin-console';
const id = '00000000-0000-4000-8000-000000000001';
const row = {
  id,
  authorStreamerId: id,
  authorDisplayName: 'Author',
  name: 'Boss',
  description: '<script>literal</script>',
  baseMaximumHp: '9007199254740993',
  version: '9007199254740994',
  submittedAt: '2026-10-11T00:00:00Z',
};
describe('service content queue frontend', () => {
  it('retains exact values while dropping unexpected private fields', () => {
    expect(
      readContentQueue({
        items: [{ ...row, appearance: 'private' }],
        nextCursor: null,
      }),
    ).toEqual({ items: [row], nextCursor: null });
  });
  it.each([
    null,
    {},
    { items: [row, row], nextCursor: null },
    { items: [row], nextCursor: 'cursor' },
    { items: [{ ...row, version: 1 }], nextCursor: null },
    { items: [{ ...row, submittedAt: null }], nextCursor: null },
    { items: [{ ...row, baseMaximumHp: '-1' }], nextCursor: null },
    { items: Array(26).fill(row), nextCursor: null },
  ])('rejects malformed data %j', (value) => {
    expect(() => readContentQueue(value)).toThrow();
  });
  it('renders content role queue without decision controls', () => {
    const html = renderToStaticMarkup(
      <AdminConsole
        apiOrigin="http://localhost:3001"
        access={{
          role: 'content',
          permissions: ['access:read', 'content:moderate'],
        }}
      />,
    );
    expect(html).toContain('Очередь общей библиотеки');
    expect(html).not.toContain('Одобрить');
    expect(html).not.toContain('Отклонить');
    expect(html).not.toContain('Мои права');
  });
  it('does not fetch during SSR or give support a content tab', () => {
    const html = renderToStaticMarkup(
      <ServiceContentPanel
        load={async () => {
          throw new Error('unexpected fetch');
        }}
      />,
    );
    expect(html).toContain('Очередь ещё не загружена');
    expect(
      renderToStaticMarkup(
        <AdminConsole
          apiOrigin=""
          access={{
            role: 'support',
            permissions: ['access:read', 'users:read'],
          }}
        />,
      ),
    ).not.toContain('Очередь общей библиотеки');
  });
});
