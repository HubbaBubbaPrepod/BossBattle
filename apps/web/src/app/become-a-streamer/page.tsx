import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { MemberShell } from '../member-shell';
import styles from '../member.module.css';
import { InviteForm } from './invite-form';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function BecomeAStreamerPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const response = await fetch(`${apiOrigin}/api/v1/session`, {
    cache: 'no-store',
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
  if (!response.ok) redirect('/');
  const session = (await response.json()) as {
    displayName: string;
    accessRole: string;
  };
  if (session.accessRole !== 'member') redirect('/dashboard');
  return (
    <MemberShell active="access" displayName={session.displayName}>
      <section className={styles.content}>
        <span className={styles.eyebrow}>ACCESS GATE / CLOSED LAUNCH</span>
        <h1>СТАТЬ СТРИМЕРОМ</h1>
        <p className={styles.lead}>
          Boss Battle работает по приглашениям. Инвайты выдаются в официальном
          Telegram-канале проекта. После активации откроются OBS-виджеты,
          статистика, страница донатов и интеграции.
        </p>
        <section className={styles.panel}>
          <span className={styles.telegram}>INVITATION SIGNAL REQUIRED</span>
          <InviteForm apiOrigin={apiOrigin} />
        </section>
      </section>
    </MemberShell>
  );
}
