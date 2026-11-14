import type { ReactNode } from 'react';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../dashboard/dashboard-control-room';
import dashboardStyles from '../dashboard/dashboard.module.css';
import { MemberShell } from '../member-shell';
import { PrivateSessionBoundary } from '../private-session-boundary';

export function CatalogShell({
  children,
  session,
}: Readonly<{
  children: ReactNode;
  session: DashboardSession;
}>) {
  if (session.accessRole === 'member') {
    return (
      <MemberShell active="catalog" displayName={session.displayName}>
        {children}
      </MemberShell>
    );
  }

  return (
    <PrivateSessionBoundary>
      <main className={dashboardStyles.shell}>
        <DashboardSidebar active="catalog" session={session} />
        <section
          className={`${dashboardStyles.workspace} ${dashboardStyles.catalogWorkspace}`}
        >
          {children}
        </section>
      </main>
    </PrivateSessionBoundary>
  );
}
