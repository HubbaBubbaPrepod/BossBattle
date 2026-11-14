'use client';
import Link from 'next/link';
import { useState } from 'react';
import styles from './moderation.module.css';

export type TrustedModerator = Readonly<{
  id: string;
  displayName: string;
  grantedAt: string;
}>;
export function TrustedModerators({
  apiOrigin,
  accountId,
  initialItems,
}: Readonly<{
  apiOrigin: string;
  accountId: string;
  initialItems: readonly TrustedModerator[];
}>) {
  const [items, setItems] = useState(initialItems);
  const [id, setId] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(removeId?: string) {
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/moderation/moderators${removeId ? `/${encodeURIComponent(removeId)}` : ''}`,
        {
          method: removeId ? 'DELETE' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          ...(removeId
            ? {}
            : { body: JSON.stringify({ accountId: id.trim() }) }),
        },
      );
      if (!response.ok)
        throw new Error(
          response.status === 404
            ? 'Аккаунт не найден. Попроси модератора прислать его ID.'
            : 'Не удалось изменить доступ. Проверь ID аккаунта.',
        );
      setItems(
        ((await response.json()) as { items: TrustedModerator[] }).items,
      );
      setId('');
      setStatus(
        removeId
          ? 'Доступ отозван.'
          : 'Модератор добавлен. Ему доступна панель /moderation.',
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Ошибка связи.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.form} id="trusted-moderators">
      <h2>Доверенные модераторы</h2>
      <p className={styles.status}>
        Модератор сможет видеть публичные сообщения донатов и скрывать
        оповещения. Настройки, приватные сообщения и финансы ему недоступны.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void change();
        }}
        className={styles.words}
      >
        <label htmlFor="moderator-id">ID аккаунта модератора</label>
        <input
          id="moderator-id"
          required
          value={id}
          onChange={(event) => setId(event.target.value)}
          placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
        />
        <button className={styles.save} disabled={busy} type="submit">
          Добавить модератора
        </button>
      </form>
      {items.length === 0 && <p>Доверенных модераторов пока нет.</p>}
      {items.map((item) => (
        <article className={styles.messageCard} key={item.id}>
          <b>{item.displayName}</b>
          <code>{item.id}</code>
          <button
            type="button"
            disabled={busy}
            onClick={() => void change(item.id)}
          >
            Отозвать доступ
          </button>
        </article>
      ))}
      {status && (
        <p role="status" className={styles.status}>
          {status}
        </p>
      )}
      <p className={styles.status}>
        Твой ID: <code>{accountId}</code>
      </p>
      <Link href="/moderation">Открыть панель модератора</Link>
    </section>
  );
}
