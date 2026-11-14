import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { DashboardSession } from '../dashboard-control-room';
import type { StreamerPageSettings } from '../../streamer-page-types';
import { StreamerPageEditor } from './streamer-page-editor';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');
const webOrigin = (
  process.env.NEXT_PUBLIC_WEB_ORIGIN ?? 'http://localhost:3000'
).replace(/\/$/, '');

export default async function StreamerPageSettingsPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };
  const [sessionResponse, settingsResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/streamer-page`, {
      cache: 'no-store',
      headers,
    }),
  ]);
  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok || !settingsResponse.ok) redirect('/dashboard');

  const session = (await sessionResponse.json()) as DashboardSession;
  const settings = (await settingsResponse.json()) as StreamerPageSettings;
  return (
    <StreamerPageEditor
      apiOrigin={apiOrigin}
      initialSettings={settings}
      publicUrl={`${webOrigin}/${settings.publicSlug}`}
      session={session}
    />
  );
}
