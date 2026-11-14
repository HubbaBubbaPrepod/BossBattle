import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { BossEditor } from '../../../catalog/boss-editor';
import type { CommunityBossDetailView } from '../../../catalog/community-boss-types';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../../dashboard-control-room';
import styles from '../../section.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function NewStreamerBossPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ from?: string | string[] }> }>) {
  const { from } = await searchParams;
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const response = await fetch(`${apiOrigin}/api/v1/session`, {
    cache: 'no-store',
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
  if (!response.ok) redirect('/');
  const session = (await response.json()) as DashboardSession;
  if (session.accessRole === 'member') redirect('/become-a-streamer');
  let source;
  if (from !== undefined) {
    if (
      typeof from !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        from,
      )
    )
      notFound();
    const sourceResponse = await fetch(
      `${apiOrigin}/api/v1/community-bosses/${encodeURIComponent(from)}`,
      {
        cache: 'no-store',
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      },
    );
    if (sourceResponse.status === 401) redirect('/');
    if (sourceResponse.status === 403 || sourceResponse.status === 404)
      notFound();
    if (!sourceResponse.ok)
      throw new Error('Failed to load community boss for import.');
    const boss = (await sourceResponse.json()) as CommunityBossDetailView;
    if (
      boss.id?.toLowerCase() !== from.toLowerCase() ||
      boss.status !== 'approved' ||
      boss.permissions?.canImport !== true
    )
      notFound();
    source = {
      id: boss.id,
      version: boss.version,
      name: boss.name,
      description: boss.description,
      baseMaximumHp: boss.baseMaximumHp,
      progressionPolicy: boss.progressionPolicy,
      appearance: boss.appearance,
    };
  }
  return (
    <div className={styles.shell}>
      <DashboardSidebar session={session} active="bosses" />
      <main className={styles.workspace}>
        <BossEditor destination="streamer" initialBoss={source} />
      </main>
    </div>
  );
}
