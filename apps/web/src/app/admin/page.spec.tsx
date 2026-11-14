import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'bb_session' ? { value: 'session-value' } : undefined,
  }),
}));
import AdminPage from './page';
afterEach(() => vi.unstubAllGlobals());
describe('server admin access gate', () => {
  it.each([401, 403, 500])(
    'never renders privileged controls when access returns %s',
    async (status) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response('{}', { status })),
      );
      const html = renderToStaticMarkup(await AdminPage());
      expect(html).toContain('role="alert"');
      expect(html).not.toContain('Загрузить аккаунт');
      expect(html).not.toContain('Журнал действий');
    },
  );
  it('fails closed for network failures and malformed successful responses', async () => {
    for (const result of [
      () => Promise.reject(new Error('database password secret')),
      () =>
        Promise.resolve(
          Response.json({ role: 'owner', permissions: ['constructor'] }),
        ),
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(result));
      const html = renderToStaticMarkup(await AdminPage());
      expect(html).toContain('Доступ не предоставлен');
      expect(html).not.toContain('secret');
      expect(html).not.toContain('Загрузить аккаунт');
    }
  });
  it('forwards only the session cookie without caching access and renders an admitted owner', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        role: 'owner',
        permissions: ['access:read', 'staff:manage'],
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    const html = renderToStaticMarkup(await AdminPage());
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/admin\/access$/),
      expect.objectContaining({
        cache: 'no-store',
        headers: { cookie: 'bb_session=session-value' },
        signal: expect.any(AbortSignal),
      }),
    );
    expect(html).toContain('Загрузить аккаунт');
  });
  it('admits staff members independently of streamer eligibility', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          role: 'analyst',
          permissions: ['access:read', 'reports:read'],
        }),
      ),
    );
    const html = renderToStaticMarkup(await AdminPage());
    expect(html).toContain('Построить отчёт');
    expect(html).not.toContain('Загрузить аккаунт');
  });
});
