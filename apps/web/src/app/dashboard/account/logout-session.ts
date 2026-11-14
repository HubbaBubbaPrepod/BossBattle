type BrowserStorage = Pick<Storage, 'length' | 'key' | 'removeItem'>;

// Match only secret URL caches, not the leaderboard settings key or other data.
export function clearOverlayLinkCache(storage: BrowserStorage): void {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (
      key !== null &&
      /^boss-battle:overlay:[^:]+:(boss-bar|alerts|leaderboard)$/.test(key)
    ) {
      keys.push(key);
    }
  }
  // Snapshot first: removing entries changes Storage's numeric indexes.
  for (const key of keys) storage.removeItem(key);
}

export async function logoutBrowserSession({
  apiOrigin,
  storage,
  request,
  signal,
}: Readonly<{
  apiOrigin: string;
  storage: () => BrowserStorage;
  request: typeof fetch;
  signal: AbortSignal;
}>): Promise<Readonly<{ cacheCleared: boolean; sessionEnded: boolean }>> {
  let cacheCleared = false;
  try {
    clearOverlayLinkCache(storage());
    cacheCleared = true;
  } catch {
    // A blocked browser storage must not prevent server-side logout.
  }
  let sessionEnded = false;
  try {
    const response = await request(
      `${apiOrigin.replace(/\/$/, '')}/auth/logout`,
      {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        signal,
      },
    );
    sessionEnded = response.status === 204;
    if (sessionEnded) {
      // A second tab may have refreshed a link while the logout request ran.
      try {
        clearOverlayLinkCache(storage());
        cacheCleared = true;
      } catch {
        cacheCleared = false;
      }
    }
  } catch {
    // Network failure is not evidence that the session ended.
  }
  return { cacheCleared, sessionEnded };
}
