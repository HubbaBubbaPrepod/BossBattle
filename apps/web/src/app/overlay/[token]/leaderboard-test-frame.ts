import type { LeaderboardEntry } from '../../leaderboard-board';
export type LeaderboardTestFrame = Readonly<{
  entries: readonly LeaderboardEntry[];
  durationMs: number;
}>;
export function readLeaderboardTestFrame(
  payload: unknown,
  widgetId: string | undefined,
): LeaderboardTestFrame | undefined {
  if (
    !record(payload) ||
    widgetId === undefined ||
    payload.widgetId !== widgetId ||
    typeof payload.durationMs !== 'number' ||
    !Number.isInteger(payload.durationMs) ||
    payload.durationMs < 1000 ||
    payload.durationMs > 30000 ||
    !Array.isArray(payload.entries) ||
    payload.entries.length < 1 ||
    payload.entries.length > 25
  )
    return undefined;
  const ids = new Set<string>();
  const entries: LeaderboardEntry[] = [];
  for (const entry of payload.entries) {
    if (
      !record(entry) ||
      typeof entry.participantId !== 'string' ||
      entry.participantId.length < 1 ||
      entry.participantId.length > 128 ||
      ids.has(entry.participantId) ||
      typeof entry.rank !== 'number' ||
      !Number.isInteger(entry.rank) ||
      entry.rank < 1 ||
      entry.rank > 25 ||
      typeof entry.displayName !== 'string' ||
      entry.displayName.length > 80 ||
      typeof entry.effectiveDamage !== 'string' ||
      !/^\d{1,19}$/.test(entry.effectiveDamage)
    )
      return undefined;
    ids.add(entry.participantId);
    entries.push({
      participantId: entry.participantId,
      rank: entry.rank,
      displayName: entry.displayName,
      effectiveDamage: entry.effectiveDamage,
    });
  }
  return { entries, durationMs: payload.durationMs };
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
