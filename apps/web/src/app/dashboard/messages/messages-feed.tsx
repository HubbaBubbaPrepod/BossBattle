'use client';

import { useState } from 'react';
import type { DashboardTransaction } from '../dashboard-control-room';
import styles from '../section.module.css';

type TransactionPage = Readonly<{
  items: DashboardTransaction[];
  nextCursor: string | null;
}>;

export function MessagesFeed({
  apiOrigin,
  initialItems,
  initialCursor,
  initialError,
}: Readonly<{
  apiOrigin: string;
  initialItems: readonly DashboardTransaction[];
  initialCursor: string | null;
  initialError: boolean;
}>) {
  const [items, setItems] = useState(initialItems);
  const [cursor, setCursor] = useState(initialCursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    initialError ? 'Не удалось загрузить сообщения. Обновите страницу.' : '',
  );

  async function loadMore() {
    if (cursor === null || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/transactions?limit=50&messageOnly=true&before=${encodeURIComponent(cursor)}`,
        { credentials: 'include', cache: 'no-store' },
      );
      if (!response.ok)
        throw new Error('Не удалось загрузить следующую страницу.');
      const page = (await response.json()) as TransactionPage;
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Не удалось загрузить сообщения.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className={styles.messageGrid}>
        {items.length === 0 && error === '' ? (
          <div className={`${styles.pixelPanel} ${styles.empty}`}>
            <i className="hn hn-message-solid" />
            <h2>Сообщений пока нет</h2>
            <p>Донат с текстом появится здесь после создания платежа.</p>
          </div>
        ) : (
          items.map((transaction) => (
            <article className={styles.messageCard} key={transaction.id}>
              <header>
                <span className={styles.messageAvatar}>
                  {(transaction.donor.isAnonymous
                    ? 'AN'
                    : (transaction.donor.displayName ?? 'AN')
                  )
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
                <div>
                  <b>
                    {transaction.donor.isAnonymous
                      ? 'Аноним'
                      : (transaction.donor.displayName ?? 'Аноним')}
                  </b>
                  <time dateTime={transaction.createdAt}>
                    {formatDate(transaction.createdAt)}
                  </time>
                </div>
                <strong>
                  {formatMoney(
                    transaction.amount.amountMinor,
                    transaction.amount.currency,
                  )}
                </strong>
              </header>
              <blockquote>{transaction.donor.message}</blockquote>
              <footer data-status={transaction.status}>
                {statusLabel(transaction.status)}
              </footer>
            </article>
          ))
        )}
      </section>
      {error === '' ? null : (
        <p className={styles.feedError} role="alert">
          {error}
        </p>
      )}
      {cursor === null ? null : (
        <div className={styles.feedFooter}>
          <button disabled={busy} onClick={() => void loadMore()} type="button">
            {busy ? 'ЗАГРУЖАЮ...' : 'ПОКАЗАТЬ ЕЩЁ СООБЩЕНИЯ'}
          </button>
        </div>
      )}
    </>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatMoney(amountMinor: string, currency: string): string {
  let digits = 2;
  try {
    digits =
      new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    // Preserve the recorded ISO code when a browser lacks currency metadata.
  }
  const factor = 10n ** BigInt(digits);
  const amount = BigInt(amountMinor);
  const whole = new Intl.NumberFormat('ru-RU').format(amount / factor);
  const fraction =
    digits === 0
      ? ''
      : `,${(amount % factor).toString().padStart(digits, '0')}`;
  return `${whole}${fraction} ${currency}`;
}

function statusLabel(status: string): string {
  if (status === 'succeeded') return 'ПЛАТЁЖ ПОЛУЧЕН';
  if (status === 'processing') return 'ПЛАТЁЖ ОБРАБАТЫВАЕТСЯ';
  if (status === 'partially_refunded') return 'ЧАСТИЧНЫЙ ВОЗВРАТ';
  if (status === 'refunded') return 'ВОЗВРАТ';
  if (status === 'failed') return 'ПЛАТЁЖ НЕ ПРОШЁЛ';
  if (status === 'cancelled') return 'ПЛАТЁЖ ОТМЕНЁН';
  if (status === 'disputed') return 'ПЛАТЁЖ ОСПОРЕН';
  if (status === 'created' || status === 'pending_viewer_action')
    return 'ОЖИДАЕТ ОПЛАТЫ';
  return status.toUpperCase();
}
