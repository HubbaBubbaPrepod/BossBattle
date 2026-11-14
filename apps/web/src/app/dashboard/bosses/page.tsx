import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { BossSummary, DashboardSession } from '../dashboard-control-room';
import {
  BossLibrary,
  type DamageProfileView,
  type TwitchIntegrationView,
} from './boss-library';
import type { ViewerBossSettings } from './viewer-boss-controls';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function BossesPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };

  const [
    sessionResponse,
    bossesResponse,
    damageProfileResponse,
    twitchIntegrationResponse,
    viewerBossSettingsResponse,
  ] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/bosses`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/damage-profile`, {
      cache: 'no-store',
      headers,
    }),
    fetch(`${apiOrigin}/api/v1/integrations/twitch`, {
      cache: 'no-store',
      headers,
    }),
    fetch(`${apiOrigin}/api/v1/battles/viewer-boss/settings`, {
      cache: 'no-store',
      headers,
    }),
  ]);

  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok || !bossesResponse.ok) redirect('/dashboard');

  const session = (await sessionResponse.json()) as DashboardSession;
  const bosses = (await bossesResponse.json()) as { items: BossSummary[] };
  const damageProfile = damageProfileResponse.ok
    ? (
        (await damageProfileResponse.json()) as {
          profile: DamageProfileView | null;
        }
      ).profile
    : null;
  const twitchIntegration = twitchIntegrationResponse.ok
    ? ((await twitchIntegrationResponse.json()) as TwitchIntegrationView)
    : null;

  return (
    <BossLibrary
      apiOrigin={apiOrigin}
      initialDamageProfile={damageProfile}
      initialBosses={bosses.items}
      session={session}
      twitchIntegration={twitchIntegration}
      viewerBossSettings={
        viewerBossSettingsResponse.ok
          ? ((await viewerBossSettingsResponse.json()) as ViewerBossSettings)
          : null
      }
    />
  );
}
