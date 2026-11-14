import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { HomeExperience } from './home/home-experience';
import { resolveHomeLocale } from './home/home-copy';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function Home() {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const session = await readSession(cookieHeader);

  if (session === 'streamer') redirect('/dashboard');
  if (session === 'member') redirect('/catalog');

  return (
    <HomeExperience
      apiOrigin={apiOrigin}
      initialIntro={cookieStore.get('bb_intro_seen')?.value !== 'v1'}
      initialLocale={resolveHomeLocale(cookieStore.get('bb_locale')?.value)}
      serviceAvailable={session !== 'unavailable'}
    />
  );
}

async function readSession(
  cookieHeader: string,
): Promise<'member' | 'streamer' | 'anonymous' | 'unavailable'> {
  try {
    const response = await fetch(`${apiOrigin}/api/v1/session`, {
      cache: 'no-store',
      headers: cookieHeader === '' ? undefined : { cookie: cookieHeader },
      signal: AbortSignal.timeout(2_500),
    });

    if (response.ok) {
      const session = (await response.json()) as { accessRole?: string };
      return session.accessRole === 'member' ? 'member' : 'streamer';
    }
    if (response.status === 401) return 'anonymous';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}
