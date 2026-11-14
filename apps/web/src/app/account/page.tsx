import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { MemberShell } from '../member-shell';
import {
  AccountSettings,
  type AccountView,
} from '../dashboard/account/account-settings';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function AccountPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader ? { cookie: cookieHeader } : undefined;
  const [sessionResponse, accountResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/account`, { cache: 'no-store', headers }),
  ]);
  if (!sessionResponse.ok || !accountResponse.ok) redirect('/');
  const session = (await sessionResponse.json()) as { displayName: string };
  const account = (await accountResponse.json()) as AccountView;

  return (
    <MemberShell active="account" displayName={session.displayName}>
      <AccountSettings
        account={account}
        apiOrigin={apiOrigin}
        returnTo="/account"
        member
      />
    </MemberShell>
  );
}
