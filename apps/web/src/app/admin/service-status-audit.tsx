'use client';
import { useEffect, useRef, useState } from 'react';
import { isAccountId } from './staff-contract';
import styles from './admin.module.css';

type Entry = {
  id: string;
  actorAccountId: string;
  targetAccountId: string;
  previousStatus: string;
  nextStatus: string;
  previousVersion: string;
  nextVersion: string;
  reason: string;
  createdAt: string;
};
type Page = { items: Entry[]; nextCursor: string | null };
function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректная страница журнала.');
  return value as Record<string, unknown>;
}
function id(value: unknown): value is string {
  return typeof value === 'string' && isAccountId(value);
}
function version(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value);
}
export function statusAuditPath(target: string, before?: string) {
  const account = target.trim();
  if (
    (account && !isAccountId(account)) ||
    (before !== undefined && !isAccountId(before))
  )
    throw new Error('Укажите UUID аккаунта.');
  const query = new URLSearchParams({ limit: '25' });
  if (account) query.set('targetAccountId', account.toLowerCase());
  if (before) query.set('before', before.toLowerCase());
  return `/api/v1/admin/user-status-audit?${query}`;
}
export function readStatusAudit(value: unknown, target = ''): Page {
  const page = record(value);
  if (
    !Array.isArray(page.items) ||
    page.items.length > 25 ||
    (page.nextCursor !== null && !id(page.nextCursor))
  )
    throw new Error('Некорректная страница журнала.');
  const items = page.items.map((value) => {
    const row = record(value);
    if (
      !id(row.id) ||
      !id(row.actorAccountId) ||
      !id(row.targetAccountId) ||
      (target && row.targetAccountId.toLowerCase() !== target.toLowerCase()) ||
      typeof row.previousStatus !== 'string' ||
      !['active', 'restricted', 'suspended', 'closed'].includes(
        row.previousStatus,
      ) ||
      typeof row.nextStatus !== 'string' ||
      !['active', 'suspended'].includes(row.nextStatus) ||
      row.previousStatus === row.nextStatus ||
      !version(row.previousVersion) ||
      !version(row.nextVersion) ||
      BigInt(row.nextVersion) !== BigInt(row.previousVersion) + 1n ||
      typeof row.reason !== 'string' ||
      !row.reason.trim() ||
      row.reason.length > 1000 ||
      typeof row.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(row.createdAt))
    )
      throw new Error('Некорректная запись журнала.');
    return {
      id: row.id,
      actorAccountId: row.actorAccountId,
      targetAccountId: row.targetAccountId,
      previousStatus: row.previousStatus,
      nextStatus: row.nextStatus,
      previousVersion: row.previousVersion,
      nextVersion: row.nextVersion,
      reason: row.reason,
      createdAt: row.createdAt,
    };
  });
  if (
    new Set(items.map((row) => row.id.toLowerCase())).size !== items.length ||
    (page.nextCursor !== null && page.nextCursor !== items.at(-1)?.id)
  )
    throw new Error('Некорректный курсор журнала.');
  return { items, nextCursor: page.nextCursor as string | null };
}
const labels: Record<string, string> = {
  active: 'Активен',
  restricted: 'Ограничен',
  suspended: 'Заблокирован',
  closed: 'Закрыт',
};
export function ServiceStatusAuditPanel({
  load,
}: {
  load: (path: string, signal: AbortSignal) => Promise<unknown>;
}) {
  const [filter, setFilter] = useState(''),
    [loadedFilter, setLoadedFilter] = useState('');
  const [page, setPage] = useState<Page | null>(null),
    [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function request(next: boolean) {
    if (pending.current) return;
    const target = next ? loadedFilter : filter.trim();
    const cursor = next ? page?.nextCursor : undefined;
    if (next && !cursor) return;
    let path: string;
    try {
      path = statusAuditPath(target, cursor ?? undefined);
    } catch (error) {
      setMessage((error as Error).message);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    setPage(null);
    try {
      const result = readStatusAudit(
        await load(path, controller.signal),
        target,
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
      <h2>Блокировки и восстановления</h2>
      <p>
        Решения владельцев о доступе к аккаунтам. По 25 записей, новые сначала.
        Это не журнал событий стрима.
      </p>
      <form
        className={styles.lookup}
        onSubmit={(event) => {
          event.preventDefault();
          void request(false);
        }}
      >
        <label>
          UUID аккаунта — фильтр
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
          Загрузить решения
        </button>
      </form>
      <p role="status">{message}</p>
      {page ? (
        <>
          <p>
            Фильтр: {loadedFilter || 'все аккаунты'}. Показано:{' '}
            {page.items.length}.
          </p>
          <div className={styles.tableScroll}>
            <table>
              <caption>Решения о статусах аккаунтов</caption>
              <thead>
                <tr>
                  <th>Время UTC</th>
                  <th>Автор / аккаунт</th>
                  <th>Изменение</th>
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
                      <code>{row.targetAccountId}</code>
                    </td>
                    <td>
                      {labels[row.previousStatus]} → {labels[row.nextStatus]}
                      <br />
                      {row.previousVersion} → {row.nextVersion}
                    </td>
                    <td>{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {page.items.length === 0 ? <p>Решения не найдены.</p> : null}
          <button
            type="button"
            disabled={busy || page.nextCursor === null}
            onClick={() => void request(true)}
          >
            Следующие 25 решений
          </button>
        </>
      ) : (
        <p>{busy ? 'Загрузка…' : 'Журнал ещё не загружен.'}</p>
      )}
    </article>
  );
}
