import { notFound } from 'next/navigation';
import type {
  PublicBattleSnapshot,
  PublicStreamerPage,
} from '../streamer-page-types';
import { PublicStreamerArena } from './public-streamer-arena';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function PublicStreamerPageRoute({
  params,
}: PageProps<'/[slug]'>) {
  const { slug } = await params;
  const [pageResponse, battleResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/public/streamers/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
    }),
    fetch(
      `${apiOrigin}/api/v1/public/streamers/${encodeURIComponent(slug)}/battle`,
      { cache: 'no-store' },
    ),
  ]);
  if (pageResponse.status === 404) notFound();
  if (!pageResponse.ok) throw new Error('Public streamer page is unavailable.');

  const page = (await pageResponse.json()) as PublicStreamerPage;
  const battle = battleResponse.ok
    ? ((await battleResponse.json()) as PublicBattleSnapshot)
    : emptyBattleSnapshot();
  return (
    <PublicStreamerArena
      apiOrigin={apiOrigin}
      initialBattle={battle}
      page={page}
    />
  );
}

function emptyBattleSnapshot(): PublicBattleSnapshot {
  return {
    battle: null,
    leaderboard: [],
    recentHits: [],
    generatedAt: new Date().toISOString(),
  };
}
