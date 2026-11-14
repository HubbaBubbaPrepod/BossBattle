import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { MemberShell } from '../../member-shell';
import type { CommunityBossPage } from '../../catalog/community-boss-types';
import { ModerationQueue } from './moderation-queue';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function CommunityBossModerationPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader ? { cookie: cookieHeader } : undefined;
  const [sessionResponse, queueResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/operator/community-bosses?limit=20`, {
      cache: 'no-store',
      headers,
    }),
  ]);
  if (!sessionResponse.ok) redirect('/');
  const session = (await sessionResponse.json()) as {
    displayName: string;
    accessRole: 'member' | 'streamer' | 'operator';
  };
  if (session.accessRole !== 'operator') redirect('/catalog');
  const queue = queueResponse.ok
    ? ((await queueResponse.json()) as CommunityBossPage)
    : { items: [], page: { hasMore: false, nextCursor: null } };

  return (
    <MemberShell
      active="operator"
      displayName={session.displayName}
      showOperator
    >
      <ModerationQueue
        initialItems={queue.items}
        initialCursor={queue.page.nextCursor}
      />
    </MemberShell>
  );
}
