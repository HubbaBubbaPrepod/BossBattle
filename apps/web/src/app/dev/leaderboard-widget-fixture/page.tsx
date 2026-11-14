import { notFound } from 'next/navigation';
import { LeaderboardWidgetManager } from '../../dashboard/widgets/leaderboard/leaderboard-widget-manager';
import { LeaderboardBoard } from '../../leaderboard-board';
import { defaultLeaderboardStyle } from '../../leaderboard-widget-types';
import overlayStyles from '../../overlay/[token]/overlay.module.css';

export default async function LeaderboardWidgetFixturePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const search = await searchParams;
  const count = search.count === '25' ? 25 : 5;
  if (search.view === 'source') {
    return (
      <main className={`${overlayStyles.viewport} ${overlayStyles.leaderboardViewport}`}>
        <LeaderboardBoard
          assetOrigin="http://localhost:3001"
          period="7-days"
          limit={count}
          title="ТОП УРОНА"
          style={{
            ...defaultLeaderboardStyle, backgroundOpacity: 0,
            ...(search.density === 'maximum'
              ? { rowSize: 60, rowGap: 40, titleSize: 80 }
              : {}),
          }}
          entries={Array.from({ length: count }, (_, index) => ({
            participantId: `demo-${index}`, rank: index + 1,
            displayName: `DEMO_RAIDER_${index + 1}`,
            effectiveDamage: String(25000 - index * 700),
          }))}
          layers={[{
            id: 'caption', name: 'Caption', kind: 'text', visible: true,
            placement: 'front', x: 10, y: 75, width: 80, height: 15,
            opacity: 100, rotation: 0, text: 'DEMO LAYER',
            color: '#ffffff', fontSize: 36, align: 'right',
          }]}
        />
      </main>
    );
  }

  return (
    <LeaderboardWidgetManager
      apiOrigin="http://localhost:3001"
      initialPresence={{
        kind: 'leaderboard',
        status: 'online',
        connections: 2,
        lastSeenAt: '2026-09-25T05:00:00.000Z',
      }}
      session={{
        streamerId: '10000000-0000-4000-8000-000000000099',
        displayName: 'ZXCHUBBABUBBA',
        twitchBroadcasterId: '123456789',
        twitchLogin: 'zxchubbabubba',
        twitchDisplayName: 'ZXCHUBBABUBBA',
        publicSlug: 'zxchubbabubba',
        accessRole: 'streamer',
        expiresAt: '2099-12-31T23:59:59.000Z',
      }}
    />
  );
}
