import { cookies } from 'next/headers';
import { resolveHomeLocale } from '../../home/home-copy';

export async function POST(request: Request) {
  const payload: unknown = await request.json().catch(() => undefined);
  const requestedLocale =
    typeof payload === 'object' && payload !== null && 'locale' in payload
      ? String(payload.locale)
      : undefined;

  if (requestedLocale !== 'ru' && requestedLocale !== 'en') {
    return Response.json({ error: 'unsupported_locale' }, { status: 400 });
  }

  const cookieStore = await cookies();
  cookieStore.set('bb_locale', resolveHomeLocale(requestedLocale), {
    httpOnly: true,
    maxAge: 365 * 24 * 60 * 60,
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });

  return new Response(null, { status: 204 });
}
