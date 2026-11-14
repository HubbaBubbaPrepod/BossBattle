import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { BossEditor } from '../../../catalog/boss-editor';
import type { BossBarDocument } from '../../../boss-bar-renderer';
import type { CommunityBossDetailView } from '../../../catalog/community-boss-types';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../../dashboard-control-room';
import styles from '../../section.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function EditStreamerBossPage({
  params,
}: Readonly<{ params: Promise<{ bossId: string }> }>) {
  const { bossId } = await params;
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader ? { cookie: cookieHeader } : undefined;
  const sessionResponse = await fetch(`${apiOrigin}/api/v1/session`, {
    cache: 'no-store',
    headers,
  });
  if (!sessionResponse.ok) redirect('/');
  const session = (await sessionResponse.json()) as DashboardSession;
  if (session.accessRole === 'member') redirect('/become-a-streamer');

  const bossResponse = await fetch(
    `${apiOrigin}/api/v1/bosses/${encodeURIComponent(bossId)}`,
    { cache: 'no-store', headers },
  );
  if (bossResponse.status === 404) notFound();
  if (!bossResponse.ok) throw new Error('Could not load the boss editor.');
  const boss = (await bossResponse.json()) as Pick<
    CommunityBossDetailView,
    | 'id'
    | 'name'
    | 'description'
    | 'baseMaximumHp'
    | 'progressionPolicy'
    | 'appearance'
    | 'version'
  > & { bossBarTemplateId?: string | null };
  let assignedBossBar: BossBarDocument | undefined;
  if (boss.bossBarTemplateId) {
    const templateResponse = await fetch(
      `${apiOrigin}/api/v1/boss-bar-templates/${encodeURIComponent(boss.bossBarTemplateId)}`,
      { cache: 'no-store', headers },
    );
    if (!templateResponse.ok)
      throw new Error('Could not load the assigned boss HP-bar template.');
    const template = (await templateResponse.json()) as {
      published?: { document: BossBarDocument };
    };
    assignedBossBar = template.published?.document;
  }
  return (
    <div className={styles.shell}>
      <DashboardSidebar session={session} active="bosses" />
      <main className={styles.workspace}>
        <BossEditor
          destination="streamer"
          initialBoss={boss}
          streamerBossId={bossId}
          assignedBossBar={assignedBossBar}
        />
      </main>
    </div>
  );
}
