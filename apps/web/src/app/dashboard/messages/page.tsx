import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  DashboardSidebar,
  type DashboardSession,
  type DashboardTransaction,
} from '../dashboard-control-room';
import styles from '../section.module.css';
import { MessagesFeed } from './messages-feed';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function MessagesPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };
  const [sessionResponse, transactionsResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/transactions?limit=50&messageOnly=true`, {
      cache: 'no-store',
      headers,
    }),
  ]);
  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok) redirect('/dashboard');

  const session = (await sessionResponse.json()) as DashboardSession;
  const page = transactionsResponse.ok
    ? ((await transactionsResponse.json()) as {
        items: DashboardTransaction[];
        nextCursor: string | null;
      })
    : { items: [], nextCursor: null };

  return (
    <main className={styles.shell}>
      <DashboardSidebar session={session} active="messages" />
      <section className={styles.workspace}>
        <header className={styles.pageHeader}>
          <span>ДОНАТЫ / INBOX</span>
          <h1>Сообщения</h1>
          <p>
            Сообщения зрителей из донатов. Статус платежа остаётся рядом, чтобы
            неподтверждённые платежи не выглядели полученными.
          </p>
        </header>
        <MessagesFeed
          apiOrigin={apiOrigin}
          initialItems={page.items}
          initialCursor={page.nextCursor}
          initialError={!transactionsResponse.ok}
        />
      </section>
    </main>
  );
}
