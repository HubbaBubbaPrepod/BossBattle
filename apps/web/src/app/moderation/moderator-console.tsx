'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { DashboardSession } from '../dashboard/dashboard-control-room';
import section from '../dashboard/section.module.css';
import styles from '../dashboard/moderation/moderation.module.css';
export type ModerationChannel = Readonly<{
  id: string;
  displayName: string;
  publicSlug: string;
}>;
type Message = Readonly<{
  id: string;
  displayName: string | null;
  message: string | null;
  createdAt: string;
  hiddenAt: string | null;
}>;
export function ModeratorConsole({
  session,
  apiOrigin,
  channels,
}: Readonly<{
  session: DashboardSession;
  apiOrigin: string;
  channels: readonly ModerationChannel[];
}>) {
  const [channel, setChannel] = useState(channels[0]?.id ?? '');
  const [messages, setMessages] = useState<readonly Message[]>([]);
  const [status, setStatus] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!channel) return;
    const abort = new AbortController();
    void fetch(`${apiOrigin}/api/v1/moderator/${channel}/messages`, {
      credentials: 'include',
      signal: abort.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            response.status === 403
              ? 'Доступ отозван или канал недоступен.'
              : 'Не удалось загрузить сообщения.',
          );
        const data = (await response.json()) as { items: Message[] };
        if (!abort.signal.aborted) {
          setMessages(data.items);
          setStatus('');
        }
      })
      .catch((error) => {
        if (!abort.signal.aborted) {
          setMessages([]);
          setStatus(error instanceof Error ? error.message : 'Ошибка связи.');
        }
      });
    return () => abort.abort();
  }, [channel, apiOrigin, refresh]);
  async function hide(id: string) {
    setBusy(true);
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/moderator/${channel}/messages/${id}/hide`,
        { method: 'POST', credentials: 'include' },
      );
      if (!response.ok)
        throw new Error(
          'Не удалось скрыть сообщение. Возможно, доступ отозван.',
        );
      setRefresh((current) => current + 1);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка связи.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={`${section.shell} ${styles.console}`}>
      <header className={section.pageHeader}>
        <Link
          href={session.accessRole === 'member' ? '/catalog' : '/dashboard'}
        >
          ← Boss Battle
        </Link>
        <h1>Панель модератора</h1>
        <p>
          Твой ID для приглашения: <code>{session.streamerId}</code>
        </p>
      </header>
      <section className={styles.form}>
        <label className={styles.words}>
          Канал
          <select
            value={channel}
            onChange={(event) => {
              setChannel(event.target.value);
              setMessages([]);
            }}
          >
            {channels.map((item) => (
              <option key={item.id} value={item.id}>
                {item.displayName}
              </option>
            ))}
          </select>
        </label>
        <button
          className={styles.save}
          type="button"
          onClick={() => setRefresh((current) => current + 1)}
        >
          Обновить сообщения
        </button>
        {channels.length === 0 && (
          <p>Пока нет приглашений. Передай стримеру свой ID, указанный выше.</p>
        )}
        <p className={styles.status}>
          Последние 100 публичных сообщений подтверждённых донатов.
        </p>
        {status && (
          <p role="status" className={styles.status}>
            {status}
          </p>
        )}
        {messages.map((message) => (
          <article key={message.id} className={styles.messageCard}>
            <b>{message.displayName || 'Зритель'}</b>
            <time>{new Date(message.createdAt).toLocaleString('ru-RU')}</time>
            <p>{message.message || 'Без текста'}</p>
            <button
              type="button"
              disabled={busy || !!message.hiddenAt}
              onClick={() => void hide(message.id)}
            >
              {message.hiddenAt ? 'Скрыто' : 'Скрыть в OBS'}
            </button>
          </article>
        ))}
      </section>
    </main>
  );
}
