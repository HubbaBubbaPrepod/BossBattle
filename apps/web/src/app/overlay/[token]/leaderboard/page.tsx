import {
  OverlayClient,
  type LeaderboardOverlayOptions,
} from '../overlay-client';

export default async function LeaderboardPage(
  props: PageProps<'/overlay/[token]/leaderboard'>,
) {
  const { token } = await props.params;
  const search = await props.searchParams;
  return (
    <OverlayClient
      token={token}
      kind="leaderboard"
      leaderboardOptions={readOptions(search)}
      leaderboardWidgetId={readWidgetId(search)}
    />
  );
}

function readWidgetId(
  search: Record<string, string | string[] | undefined>,
): string | undefined {
  const raw = Array.isArray(search.widgetId)
    ? search.widgetId[0]
    : search.widgetId;
  return raw;
}

function readOptions(
  search: Record<string, string | string[] | undefined>,
): LeaderboardOverlayOptions {
  const rawPeriod = Array.isArray(search.period)
    ? search.period[0]
    : search.period;
  const period =
    rawPeriod === '7-days' || rawPeriod === 'all-time'
      ? rawPeriod
      : 'current-boss';
  const rawLimit = Array.isArray(search.limit) ? search.limit[0] : search.limit;
  const parsedLimit = Number(rawLimit ?? 10);
  const limit =
    Number.isSafeInteger(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 25
      ? parsedLimit
      : 10;
  return { period, limit };
}
