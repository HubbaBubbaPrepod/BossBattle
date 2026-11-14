import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  DashboardSidebar,
  type DamageEvent,
  type DashboardSession,
} from '../dashboard-control-room';
import { EventsFeed } from './events-feed';
import styles from '../section.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function EventsPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };
  const [sessionResponse, eventsResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/battles/events?limit=50`, {
      cache: 'no-store',
      headers,
    }),
  ]);
  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok) redirect('/dashboard');

  const session = (await sessionResponse.json()) as DashboardSession;
  const firstPage = eventsResponse.ok
    ? ((await eventsResponse.json()) as {
        items: DamageEvent[];
        nextCursor: string | null;
      })
    : { items: [], nextCursor: null };

  return (
    <main className={styles.shell}>
      <DashboardSidebar session={session} active="events" />
      <section className={styles.workspace}>
        <header className={styles.pageHeader}>
          <span>ЖУРНАЛ УРОНА / ALL TIME</span>
          <h1>Все события</h1>
          <p>
            Только события, которые сервис принял, обработал и превратил в
            реальный урон боссу.
          </p>
        </header>
        <section className={styles.pixelPanel}>
          <header className={styles.panelHeader}>
            <span>ВРЕМЯ</span>
            <span>ЗРИТЕЛЬ</span>
            <span>СОБЫТИЕ</span>
            <span>БОСС</span>
            <span>УРОН</span>
          </header>
          <EventsFeed
            apiOrigin={apiOrigin}
            initialCursor={firstPage.nextCursor}
            initialEvents={firstPage.items}
            initialError={!eventsResponse.ok}
          />
        </section>
      </section>
    </main>
  );
}
