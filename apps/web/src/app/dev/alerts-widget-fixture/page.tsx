import { notFound } from 'next/navigation';
import { AlertsWidgetEditor } from '../../dashboard/widgets/alerts/alerts-widget-editor';
import { defaultAlertWidgetDocument } from '../../alert-widget-types';

export default function AlertsWidgetFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();

  return (
    <AlertsWidgetEditor
      apiOrigin="http://localhost:3001"
      initialDocument={defaultAlertWidgetDocument()}
      initialPresence={{
        kind: 'alerts',
        status: 'online',
        connections: 1,
        lastSeenAt: '2026-09-25T06:00:00.000Z',
      }}
      initialVersion="1"
      session={{
        streamerId: '10000000-0000-4000-8000-000000000099',
        displayName: 'ZXCHUBBABUBBA',
        twitchBroadcasterId: '123456789',
        twitchLogin: 'zxchubbabubba',
        twitchDisplayName: 'ZXCHUBBABUBBA',
        publicSlug: 'zxchubbabubba',
        accessRole: 'streamer',
        expiresAt: '2099-12-31T23:59:59.000Z',
      }}
    />
  );
}
