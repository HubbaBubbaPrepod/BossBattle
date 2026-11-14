import type { ReactNode } from 'react';
import Link from 'next/link';
import styles from './member.module.css';
import { PrivateSessionBoundary } from './private-session-boundary';

export function MemberShell({
  active,
  children,
  displayName,
  showOperator = false,
}: Readonly<{
  active: 'catalog' | 'access' | 'account' | 'operator';
  children: ReactNode;
  displayName: string;
  showOperator?: boolean;
}>) {
  return (
    <PrivateSessionBoundary>
      <main className={styles.shell}>
        <header className={styles.topbar}>
          <Link className={styles.brand} href="/catalog">
            <BrandSigil />
            <span>BOSS BATTLE</span>
          </Link>
          <nav>
            <Link data-active={active === 'catalog'} href="/catalog">
              КАТАЛОГ БОССОВ
            </Link>
            <Link data-active={active === 'access'} href="/become-a-streamer">
              СТАТЬ СТРИМЕРОМ
            </Link>
            <Link data-active={active === 'account'} href="/account">
              АККАУНТ
            </Link>
            {showOperator ? (
              <Link
                data-active={active === 'operator'}
                href="/operator/community-bosses"
              >
                МОДЕРАЦИЯ
              </Link>
            ) : null}
          </nav>
          <span className={styles.identity}>{displayName}</span>
        </header>
        {children}
      </main>
    </PrivateSessionBoundary>
  );
}

function BrandSigil() {
  return (
    <svg aria-hidden="true" shapeRendering="crispEdges" viewBox="0 0 42 52">
      <g fill="#ff3b20">
        <path d="M19 0h4v8h3v4h-3v17h4v4h-4v13h-4V33h-4v-4h4V12h-3V8h3V0Z" />
        <path d="M8 10h4v5h3v5h-3v13h3v7h-4v-4H7v-4H4V20h3v-6h1v-4Zm26 0v4h1v6h3v12h-3v4h-4v4h-4v-7h3V20h-3v-5h3v-5h4Z" />
      </g>
      <g fill="#ff7654">
        <path d="M15 16h3v11h-3V16Zm9 0h3v11h-3V16ZM8 21h3v10H8V21Zm23 0h3v10h-3V21Z" />
        <path d="M17 37h8v4h-3v8h-2v-8h-3v-4Z" />
      </g>
    </svg>
  );
}
