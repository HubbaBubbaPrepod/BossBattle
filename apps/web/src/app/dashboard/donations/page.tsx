import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { DashboardSession } from '../dashboard-control-room';
import type { DamageProfileView } from '../bosses/boss-library';
import { DonationDamageEditor } from './donation-damage-editor';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function DonationDamagePage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };
  const [sessionResponse, profileResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/damage-profile`, { cache: 'no-store', headers }),
  ]);
  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok) redirect('/dashboard');

  const session = (await sessionResponse.json()) as DashboardSession;
  const initialProfile = profileResponse.ok
    ? (
        (await profileResponse.json()) as {
          profile: DamageProfileView | null;
        }
      ).profile
    : null;
  return (
    <DonationDamageEditor
      apiOrigin={apiOrigin}
      initialProfile={initialProfile}
      session={session}
    />
  );
}
