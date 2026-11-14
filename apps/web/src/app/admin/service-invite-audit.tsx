'use client';
import { useEffect, useRef, useState } from 'react';
import { isAccountId } from './staff-contract';
import styles from './admin.module.css';

type Entry = {
  id: string;
  actorAccountId: string;
  inviteId: string;
  action: 'created' | 'revoked';
  reason: string;
  expiresAt: string | null;
  createdAt: string;
};
type Page = { items: Entry[]; nextCursor: string | null };
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && isAccountId(value);
const timestamp = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));
function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректный журнал инвайтов.');
  return value as Record<string, unknown>;
}
export function inviteAuditPath(filter: string, before?: string) {
  const invite = filter.trim();
  if (
    (invite && !isAccountId(invite)) ||
    (before !== undefined && !isAccountId(before))
  )
    throw new Error('Укажите UUID инвайта.');
  const query = new URLSearchParams({ limit: '25' });
  if (invite) query.set('inviteId', invite.toLowerCase());
  if (before) query.set('before', before.toLowerCase());
  return `/api/v1/admin/invite-audit?${query}`;
}
export function readInviteAudit(
  value: unknown,
  filter = '',
  before?: string,
): Page {
  const page = record(value);
  if (
    !Array.isArray(page.items) ||
    page.items.length > 25 ||
    (page.nextCursor !== null && !uuid(page.nextCursor))
  )
    throw new Error('Некорректная страница инвайтов.');
  const items = page.items.map((value): Entry => {
    const row = record(value);
    if (
      !uuid(row.id) ||
      !uuid(row.actorAccountId) ||
      !uuid(row.inviteId) ||
      (filter && row.inviteId.toLowerCase() !== filter.toLowerCase()) ||
      (row.action !== 'created' && row.action !== 'revoked') ||
      typeof row.reason !== 'string' ||
      !row.reason.trim() ||
      row.reason.length > 1000 ||
      !timestamp(row.createdAt) ||
      (row.expiresAt !== null && !timestamp(row.expiresAt))
    )
      throw new Error('Некорректная запись инвайта.');
    return {
      id: row.id,
      actorAccountId: row.actorAccountId,
      inviteId: row.inviteId,
      action: row.action,
      reason: row.reason,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
    };
  });
  if (
    new Set(items.map((row) => row.id.toLowerCase())).size !== items.length ||
    items.some((row) => row.id.toLowerCase() === before?.toLowerCase()) ||
    (page.nextCursor !== null && page.nextCursor !== items.at(-1)?.id)
  )
    throw new Error('Некорректный курсор журнала.');
  return { items, nextCursor: page.nextCursor as string | null };
}
export function ServiceInviteAuditPanel({
  load,
}: {
  load: (path: string, signal: AbortSignal) => Promise<unknown>;
}) {
  const [filter, setFilter] = useState(''),
    [loadedFilter, setLoadedFilter] = useState('');
  const [page, setPage] = useState<Page | null>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function request(next: boolean) {
    if (pending.current) return;
    const target = next ? loadedFilter : filter.trim(),
      cursor = next ? page?.nextCursor : undefined;
    if (next && !cursor) return;
    let path: string;
    try {
      path = inviteAuditPath(target, cursor ?? undefined);
    } catch (error) {
      setPage(null);
      setMessage((error as Error).message);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    setPage(null);
    try {
      const result = readInviteAudit(
        await load(path, controller.signal),
        target,
        cursor ?? undefined,
      );
      if (!controller.signal.aborted) {
        setPage(result);
        setLoadedFilter(target);
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(
          error instanceof Error ? error.message : 'Запрос не выполнен.',
        );
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <article className={styles.panel}>
      <h2>Журнал инвайтов</h2>
      <p>
        Выдача и отзыв через админку, по 25 записей, новые сначала. Коды и хеши
        не показываются. Активации и старые выдачи через CLI в этот журнал не
        входят.
      </p>
      <form
        className={styles.lookup}
        onSubmit={(event) => {
          event.preventDefault();
          void request(false);
        }}
      >
        <label>
          UUID инвайта — фильтр
          <input
            value={filter}
            disabled={busy}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(null);
              setMessage('');
            }}
          />
        </label>
        <button
          type="submit"
          disabled={
            busy || (filter.trim() !== '' && !isAccountId(filter.trim()))
          }
        >
          Загрузить журнал инвайтов
        </button>
      </form>
      <p role="status">{message}</p>
      {page ? (
        <>
          <p>
            Фильтр: {loadedFilter || 'все инвайты'}. Показано:{' '}
            {page.items.length}.
          </p>
          <div className={styles.tableScroll}>
            <table>
              <caption>Выдача и отзыв инвайтов</caption>
              <thead>
                <tr>
                  <th>Время UTC / запись</th>
                  <th>Автор / инвайт</th>
                  <th>Действие / срок UTC</th>
                  <th>Причина</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      {new Date(row.createdAt).toISOString()}
                      <br />
                      <code>{row.id}</code>
                    </td>
                    <td>
                      <code>{row.actorAccountId}</code>
                      <br />
                      <code>{row.inviteId}</code>
                    </td>
                    <td>
                      {row.action === 'created' ? 'Выдан' : 'Отозван'}
                      <br />
                      {row.expiresAt
                        ? new Date(row.expiresAt).toISOString()
                        : 'Без срока'}
                    </td>
                    <td>{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {page.items.length === 0 ? <p>Записи не найдены.</p> : null}
          <button
            type="button"
            disabled={busy || page.nextCursor === null}
            onClick={() => void request(true)}
          >
            Следующие 25 записей
          </button>
        </>
      ) : (
        <p>{busy ? 'Загрузка…' : 'Журнал ещё не загружен.'}</p>
      )}
    </article>
  );
}
