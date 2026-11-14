import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { DashboardSession } from '../../../dashboard/dashboard-control-room';
import { BossEditor } from '../../boss-editor';
import { CatalogShell } from '../../catalog-shell';
import type { CommunityBossDetailView } from '../../community-boss-types';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function EditCommunityBossPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader ? { cookie: cookieHeader } : undefined;
  const [sessionResponse, bossResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/community-bosses/${encodeURIComponent(id)}`, {
      cache: 'no-store',
      headers,
    }),
  ]);
  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok) redirect('/catalog');
  if (bossResponse.status === 404) notFound();
  if (!bossResponse.ok) redirect(`/catalog/${id}`);
  const session = (await sessionResponse.json()) as DashboardSession;
  const boss = (await bossResponse.json()) as CommunityBossDetailView;
  if (!boss.permissions.canEdit) redirect(`/catalog/${id}`);
  return (
    <CatalogShell session={session}>
      <BossEditor initialBoss={boss} />
    </CatalogShell>
  );
}
