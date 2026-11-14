import { cookies } from 'next/headers';
import Link from 'next/link';
import { AdminConsole } from './admin-console';
import { readStaffAccess, staffErrorMessage } from './staff-contract';
import styles from './admin.module.css';
import { PrivateSessionBoundary } from '../private-session-boundary';

export default async function AdminPage() {
  const apiOrigin = (
    process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
  ).replace(/\/$/, '');
  const sessionCookie = (await cookies()).get('bb_session')?.value;
  let access;
  let error = '';
  try {
    const response = await fetch(`${apiOrigin}/api/v1/admin/access`, {
      cache: 'no-store',
      headers: sessionCookie
        ? { cookie: `bb_session=${encodeURIComponent(sessionCookie)}` }
        : undefined,
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) access = readStaffAccess(await response.json());
    else error = staffErrorMessage(response.status);
  } catch {
    error =
      'Служебный кабинет временно недоступен. Доступ не предоставлен; попробуйте позже.';
  }
  if (!access)
    return (
      <main className={styles.denied}>
        <small>BOSS BATTLE / SERVICE ACCESS</small>
        <h1>Служебный кабинет</h1>
        <p role="alert">{error}</p>
        <p>
          Доступ выдаёт владелец сервиса. Стримерский инвайт не даёт служебных
          прав.
        </p>
        <Link href="/">На главную</Link>
      </main>
    );
  return (
    <PrivateSessionBoundary>
      <AdminConsole apiOrigin={apiOrigin} access={access} />
    </PrivateSessionBoundary>
  );
}
