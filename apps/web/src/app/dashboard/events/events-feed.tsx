'use client';

import { useState } from 'react';
import type { DamageEvent } from '../dashboard-control-room';
import styles from '../section.module.css';

export function EventsFeed({
  apiOrigin,
  initialEvents,
  initialCursor,
  initialError,
}: Readonly<{
  apiOrigin: string;
  initialEvents: readonly DamageEvent[];
  initialCursor: string | null;
  initialError: boolean;
}>) {
  const [events, setEvents] = useState(initialEvents);
  const [cursor, setCursor] = useState(initialCursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    initialError ? 'Не удалось загрузить события. Обновите страницу.' : '',
  );

  async function loadMore() {
    if (cursor === null || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/battles/events?limit=50&before=${encodeURIComponent(cursor)}`,
        { credentials: 'include', cache: 'no-store' },
      );
      if (!response.ok)
        throw new Error('Не удалось загрузить следующую страницу.');
      const page = (await response.json()) as {
        items: DamageEvent[];
        nextCursor: string | null;
      };
      setEvents((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Не удалось загрузить события.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (events.length === 0 && error === '') {
    return (
      <div className={styles.empty}>
        <i className="hn hn-bolt-solid" />
        <h2>Событий пока нет</h2>
        <p>Первый подтверждённый удар появится здесь автоматически.</p>
      </div>
    );
  }

  return (
    <>
      <ol className={styles.eventList}>
        {events.map((event) => (
          <li key={event.id}>
            <time>{formatDate(event.occurredAt)}</time>
            <b>{event.displayName}</b>
            <span>{sourceLabel(event.source)}</span>
            <span>{event.bossName}</span>
            <strong>−{formatNumber(event.effectiveDamage)} HP</strong>
          </li>
        ))}
      </ol>
      {error === '' ? null : (
        <p className={styles.feedError} role="alert">
          {error}
        </p>
      )}
      {cursor === null ? null : (
        <div className={styles.feedFooter}>
          <button disabled={busy} onClick={() => void loadMore()} type="button">
            {busy ? 'ЗАГРУЖАЮ...' : 'ПОКАЗАТЬ ЕЩЁ СОБЫТИЯ'}
          </button>
        </div>
      )}
    </>
  );
}

function sourceLabel(source: string): string {
  if (source === 'follow') return 'Новый фоллов';
  if (source.includes('subscription')) return 'Подписка';
  if (source === 'donation') return 'Донат';
  if (source === 'channel_points') return 'Channel Points';
  return source;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatNumber(value: string): string {
  return new Intl.NumberFormat('ru-RU').format(Number(value));
}
