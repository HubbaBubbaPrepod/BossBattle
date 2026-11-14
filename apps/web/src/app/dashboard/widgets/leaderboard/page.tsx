import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type {
  DashboardSession,
  OverlayPresence,
} from '../../dashboard-control-room';
import { LeaderboardWidgetManager } from './leaderboard-widget-manager';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function LeaderboardWidgetPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };
  const [sessionResponse, presenceResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/overlay-keys/presence`, {
      cache: 'no-store',
      headers,
    }),
  ]);
  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok) redirect('/dashboard');

  const session = (await sessionResponse.json()) as DashboardSession;
  const presence = presenceResponse.ok
    ? (
        (await presenceResponse.json()) as { items: OverlayPresence[] }
      ).items.find((item) => item.kind === 'leaderboard')
    : undefined;

  return (
    <LeaderboardWidgetManager
      apiOrigin={apiOrigin}
      initialPresence={presence}
      session={session}
    />
  );
}
