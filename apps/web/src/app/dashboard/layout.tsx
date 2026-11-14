import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { PrivateSessionBoundary } from '../private-session-boundary';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function DashboardLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const response = await fetch(`${apiOrigin}/api/v1/session`, {
    cache: 'no-store',
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
  if (response.status === 401) redirect('/');
  if (response.ok) {
    const session = (await response.json()) as { accessRole?: string };
    if (session.accessRole === 'member') redirect('/catalog');
  }
  return <PrivateSessionBoundary>{children}</PrivateSessionBoundary>;
}
