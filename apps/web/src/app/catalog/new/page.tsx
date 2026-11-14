import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { DashboardSession } from '../../dashboard/dashboard-control-room';
import { BossEditor } from '../boss-editor';
import { CatalogShell } from '../catalog-shell';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function NewCommunityBossPage() {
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
  return (
    <CatalogShell session={session}>
      <BossEditor />
    </CatalogShell>
  );
}
