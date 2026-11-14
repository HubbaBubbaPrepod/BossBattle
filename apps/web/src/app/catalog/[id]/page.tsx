import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { DashboardSession } from '../../dashboard/dashboard-control-room';
import { CatalogShell } from '../catalog-shell';
import { CommunityBossDetail } from './community-boss-detail';
import type { CommunityBossDetailView } from '../community-boss-types';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function CommunityBossPage({
  params,
}: PageProps<'/catalog/[id]'>) {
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

  if (!sessionResponse.ok) redirect('/');
  if (bossResponse.status === 404) notFound();
  if (!bossResponse.ok) {
    throw new Error(
      `Не удалось загрузить досье босса (${bossResponse.status}).`,
    );
  }

  const session = (await sessionResponse.json()) as DashboardSession;
  const boss = (await bossResponse.json()) as CommunityBossDetailView;

  return (
    <CatalogShell session={session}>
      <CommunityBossDetail initialBoss={boss} />
    </CatalogShell>
  );
}
