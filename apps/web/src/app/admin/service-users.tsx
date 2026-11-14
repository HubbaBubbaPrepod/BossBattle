'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { isAccountId } from './staff-contract';
import styles from './admin.module.css';
import { ServiceUserStatusPanel } from './service-user-status';

type ServiceUser = {
  accountId: string;
  displayName: string;
  publicSlug: string;
  twitchLogin: string | null;
  accountStatus: string;
  accessRole: string | null;
};
export function readServiceUsers(value: unknown): {
  items: ServiceUser[];
  nextCursor: string | null;
} {
  const invalid = () =>
    new Error('Сервис вернул некорректные результаты поиска.');
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid();
  const page = value as Record<string, unknown>;
  if (!Array.isArray(page.items) || page.items.length > 25) throw invalid();
  const items = page.items.map((raw: unknown): ServiceUser => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid();
    const row = raw as Record<string, unknown>;
    if (
      typeof row.accountId !== 'string' ||
      !isAccountId(row.accountId) ||
      typeof row.displayName !== 'string' ||
      typeof row.publicSlug !== 'string' ||
      !row.publicSlug ||
      !(row.twitchLogin === null || typeof row.twitchLogin === 'string') ||
      typeof row.accountStatus !== 'string' ||
      !['active', 'restricted', 'suspended', 'closed'].includes(
        row.accountStatus,
      ) ||
      !(
        row.accessRole === null ||
        (typeof row.accessRole === 'string' &&
          ['member', 'streamer', 'operator'].includes(row.accessRole))
      )
    )
      throw invalid();
    return {
      accountId: row.accountId.toLowerCase(),
      displayName: row.displayName,
      publicSlug: row.publicSlug,
      twitchLogin: row.twitchLogin,
      accountStatus: row.accountStatus,
      accessRole: row.accessRole,
    };
  });
  if (
    items.some(
      (item, index) =>
        index > 0 && item.accountId <= items[index - 1]!.accountId,
    )
  )
    throw invalid();
  if (
    page.nextCursor !== null &&
    (typeof page.nextCursor !== 'string' ||
      !isAccountId(page.nextCursor) ||
      items.length !== 25 ||
      page.nextCursor.toLowerCase() !== items.at(-1)!.accountId)
  )
    throw invalid();
  return {
    items,
    nextCursor:
      page.nextCursor === null
        ? null
        : (page.nextCursor as string).toLowerCase(),
  };
}

export function ServiceUsersPanel({
  load,
  onSelect,
  manage = false,
}: Readonly<{
  load: (path: string, signal: AbortSignal, body?: unknown) => Promise<unknown>;
  onSelect?: (id: string) => void;
  manage?: boolean;
}>) {
  const [q, setQ] = useState(''),
    [loadedQ, setLoadedQ] = useState('');
  const [page, setPage] = useState<ReturnType<typeof readServiceUsers> | null>(
    null,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  function search(after?: string) {
    if (request.current || statusBusy) return;
    setSelected(null);
    const query = after ? loadedQ : q.trim();
    if (query.length < 3 || query.length > 64) {
      setError('Введите от 3 до 64 символов.');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    setPage(null);
    const params = new URLSearchParams({
      q: query,
      ...(after ? { after } : {}),
    });
    void load(`/api/v1/admin/users?${params}`, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        const next = readServiceUsers(value);
        if (after && next.items.some((item) => item.accountId <= after))
          throw new Error('Некорректная страница результатов.');
        setPage(next);
        setLoadedQ(query);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error ? error.message : 'Поиск не выполнен.',
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
        request.current = null;
      });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    search();
  }
  return (
    <article className={styles.panel}>
      <h2>Поиск пользователей и стримеров</h2>
      <p>
        UUID или начало имени, адреса страницы, Twitch-логина. По 25
        результатов. Это поиск аккаунтов, а не выдача прав или блокировка.
      </p>
      <form onSubmit={submit}>
        <label>
          Поисковый запрос
          <input
            value={q}
            maxLength={64}
            disabled={busy || statusBusy}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(null);
              setError('');
              setSelected(null);
            }}
          />
        </label>
        <button
          type="submit"
          disabled={busy || statusBusy || q.trim().length < 3}
        >
          {busy ? 'Ищу…' : 'Найти пользователей'}
        </button>
      </form>
      <p role="status">{error}</p>
      {page ? (
        <>
          <p>
            Запрос: {loadedQ}. Показано: {page.items.length}. Порядок — UUID;
            это не рейтинг и не полный снимок базы.
          </p>
          {page.items.length === 0 ? (
            <p>Совпадений нет.</p>
          ) : (
            <div className={styles.tableScroll}>
              <table>
                <caption>Найденные аккаунты</caption>
                <thead>
                  <tr>
                    <th>Аккаунт</th>
                    <th>Страница / Twitch</th>
                    <th>Статус</th>
                    <th>Доступ стримера</th>
                    <th>Действие</th>
                  </tr>
                </thead>
                <tbody>
                  {page.items.map((item) => (
                    <tr key={item.accountId}>
                      <td>
                        {item.displayName || 'Без имени'}
                        <br />
                        <code>{item.accountId}</code>
                      </td>
                      <td>
                        <Link href={`/${encodeURIComponent(item.publicSlug)}`}>
                          {item.publicSlug}
                        </Link>
                        <br />
                        {item.twitchLogin ?? '—'}
                      </td>
                      <td>
                        {
                          {
                            active: 'Активен',
                            restricted: 'Ограничен',
                            suspended: 'Заблокирован',
                            closed: 'Закрыт',
                          }[item.accountStatus]
                        }
                      </td>
                      <td>
                        {{
                          member: 'Зритель',
                          streamer: 'Стример',
                          operator: 'Стример / прежний оператор',
                        }[item.accessRole ?? ''] ?? 'Не назначен'}
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={statusBusy}
                          onClick={() => setSelected(item.accountId)}
                        >
                          Состояние аккаунта
                        </button>
                        {onSelect ? (
                          <button
                            type="button"
                            disabled={statusBusy}
                            onClick={() => onSelect(item.accountId)}
                          >
                            Проверить служебную роль
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button
            type="button"
            disabled={busy || statusBusy || !page.nextCursor}
            onClick={() => search(page.nextCursor!)}
          >
            Следующие 25
          </button>
        </>
      ) : (
        <p>{busy ? 'Загружаю аккаунты…' : 'Результаты ещё не загружены.'}</p>
      )}
      {selected ? (
        <ServiceUserStatusPanel
          key={selected}
          accountId={selected}
          manage={manage}
          load={load}
          onBusyChange={setStatusBusy}
        />
      ) : null}
    </article>
  );
}
