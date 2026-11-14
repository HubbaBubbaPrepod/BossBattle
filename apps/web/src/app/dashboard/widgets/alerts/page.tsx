import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type {
  DashboardSession,
  OverlayPresence,
} from '../../dashboard-control-room';
import { AlertsWidgetEditor } from './alerts-widget-editor';
import {
  defaultAlertWidgetDocument,
  type AlertWidgetSettings,
} from '../../../alert-widget-types';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function AlertsWidgetPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };
  const [sessionResponse, presenceResponse, settingsResponse] =
    await Promise.all([
      fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
      fetch(`${apiOrigin}/api/v1/overlay-keys/presence`, {
        cache: 'no-store',
        headers,
      }),
      fetch(`${apiOrigin}/api/v1/alert-widget`, {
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
      ).items.find((item) => item.kind === 'alerts')
    : undefined;
  const settings = settingsResponse.ok
    ? ((await settingsResponse.json()) as AlertWidgetSettings)
    : {
        streamerId: session.streamerId,
        document: defaultAlertWidgetDocument(),
        version: '1',
        createdAt: '',
        updatedAt: '',
      };

  return (
    <AlertsWidgetEditor
      apiOrigin={apiOrigin}
      initialDocument={settings.document}
      initialPresence={presence}
      initialVersion={settings.version}
      session={session}
    />
  );
}
