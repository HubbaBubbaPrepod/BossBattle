import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { DashboardSession } from '../dashboard/dashboard-control-room';
import { ModeratorConsole, type ModerationChannel } from './moderator-console';
const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');
export default async function ModeratorPage() {
  const cookie = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookie ? { cookie } : undefined;
  const response = await fetch(`${apiOrigin}/api/v1/session`, {
    cache: 'no-store',
    headers,
  });
  if (!response.ok) redirect('/');
  const session = (await response.json()) as DashboardSession;
  const channels = await fetch(`${apiOrigin}/api/v1/moderator/channels`, {
    cache: 'no-store',
    headers,
  });
  if (!channels.ok) throw new Error('Could not load moderator channels.');
  const items = ((await channels.json()) as { items: ModerationChannel[] })
    .items;
  return (
    <ModeratorConsole
      session={session}
      apiOrigin={apiOrigin}
      channels={
        session.accessRole === 'member'
          ? items
          : [
              {
                id: session.streamerId,
                displayName: session.displayName,
                publicSlug: session.publicSlug,
              },
              ...items,
            ]
      }
    />
  );
}
