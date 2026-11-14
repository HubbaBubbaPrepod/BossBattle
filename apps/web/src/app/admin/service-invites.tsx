'use client';
import { useEffect, useRef, useState } from 'react';
import { isAccountId } from './staff-contract';
import styles from './admin.module.css';
type Invite = {
  id: string;
  createdAt: string;
  expiresAt: string | null;
  redeemedAt: string | null;
  redeemedByAccountId: string | null;
  revokedAt: string | null;
  status: 'active' | 'redeemed' | 'revoked' | 'expired';
};
type Page = { items: Invite[]; nextCursor: string | null };
function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректный список инвайтов.');
  return value as Record<string, unknown>;
}
function id(value: unknown): value is string {
  return typeof value === 'string' && isAccountId(value);
}
function timestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function nullableTime(value: unknown): value is string | null {
  return value === null || timestamp(value);
}
export function readServiceInvites(value: unknown, after?: string): Page {
  const page = record(value);
  if (
    !Array.isArray(page.items) ||
    page.items.length > 25 ||
    (page.nextCursor !== null && !id(page.nextCursor))
  )
    throw new Error('Некорректная страница инвайтов.');
  const items = page.items.map((value) => {
    const row = record(value);
    if (
      !id(row.id) ||
      !timestamp(row.createdAt) ||
      !nullableTime(row.expiresAt) ||
      !nullableTime(row.redeemedAt) ||
      !nullableTime(row.revokedAt) ||
      (row.redeemedByAccountId !== null && !id(row.redeemedByAccountId)) ||
      typeof row.status !== 'string' ||
      !['active', 'redeemed', 'revoked', 'expired'].includes(row.status) ||
      (row.status === 'revoked' && row.revokedAt === null) ||
      (row.status !== 'revoked' && row.revokedAt !== null) ||
      (row.status === 'redeemed' && row.redeemedAt === null) ||
      ((row.status === 'active' || row.status === 'expired') &&
        row.redeemedAt !== null) ||
      (row.status === 'expired' && row.expiresAt === null) ||
      (row.redeemedByAccountId !== null && row.redeemedAt === null)
    )
      throw new Error('Некорректный инвайт.');
    return {
      id: row.id,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      redeemedAt: row.redeemedAt,
      redeemedByAccountId: row.redeemedByAccountId,
      revokedAt: row.revokedAt,
      status: row.status as Invite['status'],
    };
  });
  if (
    items.some(
      (row, index) =>
        row.id.toLowerCase() <=
        (index === 0
          ? (after?.toLowerCase() ?? '')
          : items[index - 1]!.id.toLowerCase()),
    ) ||
    (page.nextCursor !== null && page.nextCursor !== items.at(-1)?.id)
  )
    throw new Error('Некорректный курсор инвайтов.');
  return { items, nextCursor: page.nextCursor as string | null };
}
export function serviceInvitesPath(after?: string) {
  if (after !== undefined && !isAccountId(after))
    throw new Error('Некорректный курсор инвайтов.');
  return `/api/v1/admin/invites${after === undefined ? '' : `?${new URLSearchParams({ after })}`}`;
}
const labels = {
  active: 'Действует',
  redeemed: 'Использован',
  revoked: 'Отозван',
  expired: 'Истёк',
};
const time = (value: string | null) =>
  value ? new Date(value).toISOString() : '—';
export function inviteCreateBody(
  lifetimeDays: string,
  reason: string,
  confirmed: boolean,
) {
  if (
    !confirmed ||
    !/^(?:[1-9]\d{0,2})$/.test(lifetimeDays) ||
    Number(lifetimeDays) > 365 ||
    !reason.trim() ||
    reason.trim().length > 1000
  )
    throw new Error('Укажите срок 1–365 дней, причину и подтвердите выдачу.');
  return {
    lifetimeDays: Number(lifetimeDays),
    reason: reason.trim(),
    confirmed: true,
  };
}
export function inviteRevokeBody(
  invite: Invite,
  reason: string,
  confirmed: boolean,
) {
  if (
    !confirmed ||
    !id(invite.id) ||
    invite.status !== 'active' ||
    !reason.trim() ||
    reason.trim().length > 1000
  )
    throw new Error(
      'Выберите действующий инвайт, укажите причину и подтвердите отзыв.',
    );
  return { reason: reason.trim(), confirmed: true };
}
export function readCreatedInvite(value: unknown) {
  const row = record(value);
  if (
    !id(row.id) ||
    typeof row.code !== 'string' ||
    !/^BB-(?:[0-9A-F]{6}-){7}[0-9A-F]{6}$/.test(row.code) ||
    !timestamp(row.createdAt) ||
    !timestamp(row.expiresAt) ||
    Date.parse(row.expiresAt) <= Date.parse(row.createdAt)
  )
    throw new Error(
      'Выдача не подтверждена. Загрузите список; не повторяйте выдачу автоматически.',
    );
  return {
    id: row.id,
    code: row.code,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}
export function readRevokedInvite(value: unknown, requestedId: string) {
  const row = record(value);
  if (
    !id(row.id) ||
    row.id.toLowerCase() !== requestedId.toLowerCase() ||
    !timestamp(row.revokedAt) ||
    typeof row.changed !== 'boolean'
  )
    throw new Error('Отзыв не подтверждён. Загрузите список заново.');
  return { id: row.id, revokedAt: row.revokedAt, changed: row.changed };
}
export function ServiceInvitesPanel({
  load,
}: {
  load: (
    path: string,
    signal: AbortSignal,
    body?: unknown,
    method?: 'POST',
  ) => Promise<unknown>;
}) {
  const [page, setPage] = useState<Page | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const pending = useRef<AbortController | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [days, setDays] = useState('7'),
    [createReason, setCreateReason] = useState(''),
    [createConfirmed, setCreateConfirmed] = useState(false);
  const [created, setCreated] = useState<ReturnType<
    typeof readCreatedInvite
  > | null>(null);
  const [selected, setSelected] = useState<Invite | null>(null),
    [revokeReason, setRevokeReason] = useState(''),
    [revokeConfirmed, setRevokeConfirmed] = useState(false);
  useEffect(() => () => pending.current?.abort(), []);
  async function request(next: boolean) {
    if (pending.current) return;
    const cursor = next ? page?.nextCursor : undefined;
    if (next && !cursor) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    setPage(null);
    setSelected(null);
    setCreateConfirmed(false);
    setRevokeConfirmed(false);
    setRevokeReason('');
    try {
      const result = readServiceInvites(
        await load(serviceInvitesPath(cursor ?? undefined), controller.signal),
        cursor ?? undefined,
      );
      if (!controller.signal.aborted) {
        setPage(result);
        setUncertain(false);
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
  async function mutate(action: 'create' | 'revoke') {
    if (pending.current || uncertain || (action === 'create' && created))
      return;
    const target = selected;
    let body: unknown;
    try {
      if (action === 'revoke' && !target) return;
      body =
        action === 'create'
          ? inviteCreateBody(days, createReason, createConfirmed)
          : inviteRevokeBody(target!, revokeReason, revokeConfirmed);
    } catch (error) {
      setMessage((error as Error).message);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    setPage(null);
    setSelected(null);
    setCreateConfirmed(false);
    setRevokeConfirmed(false);
    try {
      const response = await load(
        action === 'create'
          ? '/api/v1/admin/invites'
          : `/api/v1/admin/invites/${target!.id}/revoke`,
        controller.signal,
        body,
        'POST',
      );
      if (controller.signal.aborted) return;
      if (action === 'create') {
        setCreated(readCreatedInvite(response));
        setCreateReason('');
        setMessage(
          'Инвайт создан. Сохраните код сейчас — повторно получить его нельзя.',
        );
      } else {
        const result = readRevokedInvite(response, target!.id);
        setRevokeReason('');
        setMessage(
          result.changed
            ? 'Инвайт отозван, причина сохранена. Загрузите список заново.'
            : 'Инвайт уже отозван. Загрузите список заново.',
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setUncertain(true);
        setMessage(
          `${error instanceof Error ? error.message : 'Запрос не выполнен.'} Операция могла уже выполниться. Загрузите список; автоматического повтора нет.`,
        );
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const canCreate =
    !busy &&
    !uncertain &&
    !created &&
    createConfirmed &&
    /^[1-9]\d{0,2}$/.test(days) &&
    Number(days) <= 365 &&
    createReason.trim().length > 0 &&
    createReason.trim().length <= 1000;
  const canRevoke =
    !busy &&
    !uncertain &&
    selected?.status === 'active' &&
    revokeConfirmed &&
    revokeReason.trim().length > 0 &&
    revokeReason.trim().length <= 1000;
  return (
    <article className={styles.panel}>
      <h2>Инвайты стримеров</h2>
      <p>
        По 25 записей в порядке UUID, не по дате. Статусы определяет сервер.
        Коды и их хеши в списке не показываются.
      </p>
      <p>
        Выдача инвайта разрешает тому, кто получит код, активировать стримерский
        доступ. Не публикуйте код. Отзыв использованного кода не отнимает уже
        выданный доступ.
      </p>
      <form
        className={styles.editor}
        onSubmit={(event) => {
          event.preventDefault();
          void mutate('create');
        }}
      >
        <h3>Создать инвайт</h3>
        <label>
          Срок действия, дней
          <input
            type="number"
            min="1"
            max="365"
            step="1"
            value={days}
            disabled={busy || created !== null}
            onChange={(event) => {
              setDays(event.target.value);
              setCreateConfirmed(false);
            }}
          />
        </label>
        <label>
          Причина выдачи
          <textarea
            maxLength={1000}
            value={createReason}
            disabled={busy || created !== null}
            onChange={(event) => {
              setCreateReason(event.target.value);
              setCreateConfirmed(false);
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={createConfirmed}
            disabled={busy || created !== null}
            onChange={(event) => setCreateConfirmed(event.target.checked)}
          />
          Подтверждаю выдачу стримерского инвайта.
        </label>
        <button type="submit" disabled={!canCreate}>
          Создать инвайт
        </button>
      </form>
      {created ? (
        <section aria-label="Выданный инвайт">
          <h3>Сохраните код</h3>
          <p>
            UUID: <code>{created.id}</code>. Срок: {time(created.expiresAt)}.
            Код исчезнет при закрытии вкладки или скрытии.
          </p>
          <label>
            Код инвайта
            <input
              readOnly
              value={created.code}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() => setCreated(null)}
          >
            Я сохранил код — скрыть
          </button>
        </section>
      ) : null}
      {selected ? (
        <form
          className={styles.editor}
          onSubmit={(event) => {
            event.preventDefault();
            void mutate('revoke');
          }}
        >
          <h3>Отозвать инвайт</h3>
          <p>
            UUID: <code>{selected.id}</code>. Статус при загрузке:{' '}
            {labels[selected.status]}.
          </p>
          <label>
            Причина отзыва
            <textarea
              maxLength={1000}
              value={revokeReason}
              disabled={busy}
              onChange={(event) => {
                setRevokeReason(event.target.value);
                setRevokeConfirmed(false);
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={revokeConfirmed}
              disabled={busy}
              onChange={(event) => setRevokeConfirmed(event.target.checked)}
            />
            Подтверждаю отзыв инвайта {selected.id}.
          </label>
          <button type="submit" disabled={!canRevoke}>
            Подтвердить отзыв
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSelected(null);
              setRevokeConfirmed(false);
              setRevokeReason('');
            }}
          >
            Отмена
          </button>
        </form>
      ) : null}
      <button type="button" disabled={busy} onClick={() => void request(false)}>
        Загрузить инвайты
      </button>
      <p role="status">{message}</p>
      {page ? (
        <>
          <div className={styles.tableScroll}>
            <table>
              <caption>Инвайты без секретных кодов</caption>
              <thead>
                <tr>
                  <th>UUID / статус</th>
                  <th>Создан / истекает (UTC)</th>
                  <th>Использование / отзыв (UTC)</th>
                  <th>Действие</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <code>{row.id}</code>
                      <br />
                      {labels[row.status]}
                    </td>
                    <td>
                      {time(row.createdAt)}
                      <br />
                      {row.expiresAt ? time(row.expiresAt) : 'Без срока'}
                    </td>
                    <td>
                      {time(row.redeemedAt)}
                      <br />
                      {row.redeemedByAccountId ?? '—'}
                      <br />
                      {time(row.revokedAt)}
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={busy || row.status !== 'active'}
                        onClick={() => {
                          setSelected(row);
                          setRevokeReason('');
                          setRevokeConfirmed(false);
                          setMessage('');
                        }}
                      >
                        Отозвать {row.id}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {page.items.length === 0 ? <p>Инвайты не найдены.</p> : null}
          <button
            type="button"
            disabled={busy || page.nextCursor === null}
            onClick={() => void request(true)}
          >
            Следующие 25 инвайтов
          </button>
        </>
      ) : (
        <p>{busy ? 'Загрузка…' : 'Список ещё не загружен.'}</p>
      )}
    </article>
  );
}
