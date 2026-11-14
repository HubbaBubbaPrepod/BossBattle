import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { clearOverlayLinkCache, logoutBrowserSession } from './logout-session';
import { AccountSettings } from './account-settings';

function memoryStorage(entries: readonly string[]) {
  const items = new Map(entries.map((key) => [key, 'private-value']));
  return {
    get length() {
      return items.size;
    },
    key(index: number) {
      return [...items.keys()][index] ?? null;
    },
    removeItem(key: string) {
      items.delete(key);
    },
    items,
  };
}

describe('browser logout', () => {
  it('clears links refreshed by another tab while logout was in flight', async () => {
    const storage = memoryStorage([]);
    const request = vi.fn<typeof fetch>().mockImplementation(async () => {
      storage.items.set('boss-battle:overlay:a:alerts', 'refreshed-link');
      return new Response(null, { status: 204 });
    });
    expect(
      await logoutBrowserSession({
        apiOrigin: '',
        storage: () => storage,
        request,
        signal: new AbortController().signal,
      }),
    ).toEqual({ cacheCleared: true, sessionEnded: true });
    expect(storage.length).toBe(0);
  });
  it('removes adjacent secret caches and preserves settings and unrelated storage', () => {
    const storage = memoryStorage([
      'boss-battle:overlay:a:boss-bar',
      'boss-battle:overlay:a:alerts',
      'boss-battle:overlay:a:leaderboard',
      'boss-battle:overlay:b:boss-bar',
      'boss-battle:overlay:a:leaderboard:widgets',
      'boss-battle:overlay:a:alerts:extra',
      'other-app:overlay:a:alerts',
      'boss-battle:overlay::alerts',
      'locale',
    ]);
    clearOverlayLinkCache(storage);
    expect([...storage.items.keys()]).toEqual([
      'boss-battle:overlay:a:leaderboard:widgets',
      'boss-battle:overlay:a:alerts:extra',
      'other-app:overlay:a:alerts',
      'boss-battle:overlay::alerts',
      'locale',
    ]);
    clearOverlayLinkCache(storage);
    expect(storage.length).toBe(5);
  });

  it('clears caches before the existing credentialed server logout', async () => {
    const storage = memoryStorage(['boss-battle:overlay:a:alerts']);
    const request = vi.fn<typeof fetch>().mockImplementation(async () => {
      expect(storage.length).toBe(0);
      return new Response(null, { status: 204 });
    });
    const signal = new AbortController().signal;
    expect(
      await logoutBrowserSession({
        apiOrigin: 'https://api.example.test/',
        storage: () => storage,
        request,
        signal,
      }),
    ).toEqual({ cacheCleared: true, sessionEnded: true });
    expect(request).toHaveBeenCalledWith(
      'https://api.example.test/auth/logout',
      {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        signal,
      },
    );
  });

  it.each([200, 401, 403, 500])(
    'does not claim logout for HTTP %s',
    async (status) => {
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status }));
      expect(
        await logoutBrowserSession({
          apiOrigin: '',
          storage: () => memoryStorage([]),
          request,
          signal: new AbortController().signal,
        }),
      ).toEqual({ cacheCleared: true, sessionEnded: false });
    },
  );

  it('handles network failure without claiming logout', async () => {
    const storage = memoryStorage(['boss-battle:overlay:a:boss-bar']);
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('network'));
    expect(
      await logoutBrowserSession({
        apiOrigin: '',
        storage: () => storage,
        request,
        signal: new AbortController().signal,
      }),
    ).toEqual({ cacheCleared: true, sessionEnded: false });
    expect(storage.length).toBe(0);
  });

  it.each(['read', 'remove'])(
    'still ends server session if storage %s fails',
    async (failure) => {
      const request = vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 204 }));
      const storage = () => {
        if (failure === 'read') throw new Error('storage blocked');
        return {
          length: 1,
          key: () => 'boss-battle:overlay:a:alerts',
          removeItem: () => {
            throw new Error('remove blocked');
          },
        };
      };
      expect(
        await logoutBrowserSession({
          apiOrigin: '',
          storage,
          request,
          signal: new AbortController().signal,
        }),
      ).toEqual({ cacheCleared: false, sessionEnded: true });
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it.each([false, true])(
    'offers logout to streamer and member (member=%s)',
    (member) => {
      const html = renderToStaticMarkup(
        <AccountSettings
          account={{ displayName: 'demo', publicSlug: 'demo', providers: [] }}
          apiOrigin="https://api.example.test"
          returnTo="/account"
          member={member}
        />,
      );
      expect(html).toContain('ВЫЙТИ ИЗ АККАУНТА');
      expect(html).toContain('Источники в OBS продолжат');
      expect(html).not.toContain('auth/logout');
    },
  );
});
