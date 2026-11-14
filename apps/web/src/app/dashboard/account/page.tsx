import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../dashboard-control-room';
import { AccountSettings, type AccountView } from './account-settings';
import styles from '../section.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function AccountPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader ? { cookie: cookieHeader } : undefined;
  const [sessionResponse, accountResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/account`, { cache: 'no-store', headers }),
  ]);
  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok || !accountResponse.ok) redirect('/dashboard');
  const session = (await sessionResponse.json()) as DashboardSession;
  const account = (await accountResponse.json()) as AccountView;

  return (
    <main className={styles.shell}>
      <DashboardSidebar session={session} active="account" />
      <AccountSettings
        account={account}
        apiOrigin={apiOrigin}
        returnTo="/dashboard/account"
      />
    </main>
  );
}
