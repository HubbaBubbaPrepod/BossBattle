export function normalizeLeaderboardUrl(
  value: string | null,
  origin: string,
): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.origin !== origin ||
      url.username ||
      url.password ||
      !/^\/overlay\/[A-Za-z0-9_-]{32,256}\/leaderboard$/.test(url.pathname)
    )
      return '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}
export function maskLeaderboardUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!/^\/overlay\/[A-Za-z0-9_-]{32,256}\/leaderboard$/.test(url.pathname))
      return '';
    return `${url.origin}/overlay/••••••••/leaderboard${url.search}`;
  } catch {
    return '';
  }
}
