import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { DashboardSession } from '../dashboard-control-room';
import { ModerationEditor, type FilterSettings } from './moderation-editor';
import type { TrustedModerator } from './trusted-moderators';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function ModerationPage() {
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
  if (session.accessRole === 'member') redirect('/become-a-streamer');
  const filters = await fetch(`${apiOrigin}/api/v1/moderation/filters`, {
    cache: 'no-store',
    headers,
  });
  if (!filters.ok) throw new Error('Could not load moderation filters.');
  const moderators = await fetch(`${apiOrigin}/api/v1/moderation/moderators`, {
    cache: 'no-store',
    headers,
  });
  if (!moderators.ok) throw new Error('Could not load trusted moderators.');
  const { items } = (await moderators.json()) as { items: TrustedModerator[] };
  return (
    <ModerationEditor
      session={session}
      apiOrigin={apiOrigin}
      initialSettings={(await filters.json()) as FilterSettings}
      moderators={items}
    />
  );
}
