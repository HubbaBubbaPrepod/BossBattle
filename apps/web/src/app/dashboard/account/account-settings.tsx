'use client';

import { useState, type FormEvent } from 'react';
import styles from './account.module.css';
import { LogoutButton } from './logout-button';

type Provider = 'twitch' | 'google' | 'vk';
type ProviderView = Readonly<{
  provider: Provider;
  configured: boolean;
  connected: boolean;
  identity: null | Readonly<{
    providerDisplayName: string;
    providerLogin: string | null;
    email: string | null;
    avatarUrl: string | null;
  }>;
}>;

export type AccountView = Readonly<{
  displayName: string;
  publicSlug: string;
  providers: readonly ProviderView[];
}>;

export function AccountSettings({
  account,
  apiOrigin,
  returnTo,
  member = false,
}: Readonly<{
  account: AccountView;
  apiOrigin: string;
  returnTo: string;
  member?: boolean;
}>) {
  const [displayName, setDisplayName] = useState(account.displayName);
  const [savedName, setSavedName] = useState(account.displayName);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setStatus('');
    const response = await fetch(`${apiOrigin}/api/v1/account/display-name`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName }),
    });
    const body = (await response.json().catch(() => null)) as {
      displayName?: string;
      message?: string;
    } | null;
    if (response.ok && body?.displayName) {
      setSavedName(body.displayName);
      setDisplayName(body.displayName);
      setStatus('Ник сохранён');
    } else setStatus(body?.message ?? 'Не удалось сохранить ник');
    setPending(false);
  }

  return (
    <section
      className={`${styles.workspace} ${member ? styles.memberWorkspace : ''}`}
    >
      <header className={styles.header}>
        <span>ACCOUNT / IDENTITY CORE</span>
        <h1>ЛИЧНЫЙ КАБИНЕТ</h1>
        <p>
          Один аккаунт Boss Battle — несколько способов входа. Подключённые
          сервисы можно использовать взаимозаменяемо.
        </p>
      </header>
      <section className={styles.nicknamePanel}>
        <div className={styles.avatar}>{initials(savedName)}</div>
        <form onSubmit={saveName}>
          <label htmlFor="display-name">ОТОБРАЖАЕМЫЙ НИК</label>
          <div>
            <input
              id="display-name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              minLength={2}
              maxLength={32}
            />
            <button disabled={pending || displayName.trim() === savedName}>
              {pending ? 'СОХРАНЯЮ...' : 'СОХРАНИТЬ'}
            </button>
          </div>
          {status ? <small role="status">{status}</small> : null}
        </form>
        <span className={styles.slug}>/{account.publicSlug}</span>
      </section>
      <div className={styles.providers}>
        {(['twitch', 'google', 'vk'] as const).map((provider) => (
          <ProviderCard
            key={provider}
            item={account.providers.find((item) => item.provider === provider)}
            provider={provider}
            returnTo={returnTo}
          />
        ))}
      </div>
      <LogoutButton apiOrigin={apiOrigin} />
    </section>
  );
}

function ProviderCard({
  item,
  provider,
  returnTo,
}: Readonly<{
  item: ProviderView | undefined;
  provider: Provider;
  returnTo: string;
}>) {
  const connected = item?.connected ?? false;
  return (
    <article
      className={styles.providerCard}
      data-provider={provider}
      data-connected={connected}
    >
      <div className={styles.providerMark}>
        {provider === 'twitch' ? (
          <i className="hn hn-twitch" />
        ) : provider === 'google' ? (
          'G'
        ) : (
          'VK'
        )}
      </div>
      <div className={styles.providerInfo}>
        <span>{providerLabel(provider)}</span>
        <strong>{connected ? 'ПОДКЛЮЧЕНО' : 'НЕ ПОДКЛЮЧЕНО'}</strong>
        <p>
          {connected
            ? identityLabel(item?.identity)
            : 'Можно будет входить через этот сервис'}
        </p>
      </div>
      {connected ? (
        <span className={styles.connectedLight}>ONLINE</span>
      ) : (
        <a
          aria-disabled={!item?.configured}
          title={
            item?.configured
              ? undefined
              : 'Сначала добавьте OAuth-данные провайдера в .env'
          }
          href={
            item?.configured
              ? `${apiOriginForLink()}/auth/${provider}/start?mode=link&returnTo=${encodeURIComponent(returnTo)}`
              : undefined
          }
        >
          ПОДКЛЮЧИТЬ
        </a>
      )}
    </article>
  );
}

function apiOriginForLink(): string {
  return (
    process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
  ).replace(/\/$/, '');
}
function providerLabel(provider: Provider): string {
  return provider === 'twitch'
    ? 'TWITCH'
    : provider === 'google'
      ? 'GOOGLE'
      : 'VK ID';
}
function identityLabel(identity: ProviderView['identity'] | undefined): string {
  if (!identity) return '';
  return identity.providerLogin
    ? `@${identity.providerLogin}`
    : (identity.email ?? identity.providerDisplayName);
}
function initials(value: string): string {
  return value.trim().slice(0, 2).toUpperCase();
}
