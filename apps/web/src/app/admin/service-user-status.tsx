'use client';
import { useEffect, useRef, useState } from 'react';
import { isAccountId } from './staff-contract';
import styles from './admin.module.css';

export type UserStatusSnapshot = {
  accountId: string;
  displayName: string;
  publicSlug: string;
  accountStatus: 'active' | 'restricted' | 'suspended' | 'closed';
  version: string;
};
function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректное состояние аккаунта.');
  return value as Record<string, unknown>;
}
export function readUserStatus(value: unknown, id: string): UserStatusSnapshot {
  const row = record(value);
  if (
    typeof row.accountId !== 'string' ||
    !isAccountId(row.accountId) ||
    row.accountId.toLowerCase() !== id.toLowerCase() ||
    typeof row.displayName !== 'string' ||
    typeof row.publicSlug !== 'string' ||
    !row.publicSlug ||
    typeof row.accountStatus !== 'string' ||
    !['active', 'restricted', 'suspended', 'closed'].includes(
      row.accountStatus,
    ) ||
    typeof row.version !== 'string' ||
    !/^(0|[1-9]\d{0,18})$/.test(row.version)
  )
    throw new Error('Ответ не соответствует выбранному аккаунту.');
  return {
    accountId: row.accountId.toLowerCase(),
    displayName: row.displayName,
    publicSlug: row.publicSlug,
    accountStatus: row.accountStatus as UserStatusSnapshot['accountStatus'],
    version: row.version,
  };
}
export function userStatusBody(
  snapshot: UserStatusSnapshot,
  status: 'active' | 'suspended',
  reason: string,
  confirmed: boolean,
) {
  if (
    !confirmed ||
    snapshot.accountStatus === 'closed' ||
    snapshot.accountStatus === status ||
    !reason.trim() ||
    reason.trim().length > 1000
  )
    throw new Error(
      'Проверьте изменение, укажите причину и подтвердите решение.',
    );
  return {
    status,
    expectedVersion: snapshot.version,
    reason: reason.trim(),
    confirmed: true,
  };
}
export function readUserStatusChange(
  value: unknown,
  snapshot: UserStatusSnapshot,
  status: 'active' | 'suspended',
) {
  const row = record(value);
  if (
    row.status !== status ||
    row.changed !== true ||
    typeof row.version !== 'string' ||
    !/^(0|[1-9]\d{0,18})$/.test(row.version) ||
    BigInt(row.version) !== BigInt(snapshot.version) + 1n
  )
    throw new Error(
      'Результат изменения не подтверждён. Загрузите аккаунт заново.',
    );
}
const labels = {
  active: 'Активен',
  restricted: 'Ограничен',
  suspended: 'Заблокирован',
  closed: 'Закрыт',
};
export function ServiceUserStatusPanel({
  accountId,
  manage,
  load,
  onBusyChange,
}: {
  accountId: string;
  manage: boolean;
  load: (path: string, signal: AbortSignal, body?: unknown) => Promise<unknown>;
  onBusyChange: (busy: boolean) => void;
}) {
  const [snapshot, setSnapshot] = useState<UserStatusSnapshot | null>(null);
  const [status, setStatus] = useState<'active' | 'suspended'>('suspended');
  const [reason, setReason] = useState(''),
    [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function request(mutate: boolean) {
    if (pending.current) return;
    const target = snapshot;
    let body: unknown;
    try {
      if (mutate) {
        if (!manage || !target) return;
        body = userStatusBody(target, status, reason, confirmed);
      }
    } catch (error) {
      setMessage((error as Error).message);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    onBusyChange(true);
    setMessage('');
    setConfirmed(false);
    setSnapshot(null);
    try {
      const value = await load(
        `/api/v1/admin/users/${encodeURIComponent(accountId)}/status`,
        controller.signal,
        body,
      );
      if (controller.signal.aborted) return;
      if (mutate && target) {
        readUserStatusChange(value, target, status);
        setReason('');
        setMessage(
          'Статус изменён, сессии удалены, причина сохранена в аудите. Для следующего действия загрузите аккаунт заново.',
        );
      } else {
        const next = readUserStatus(value, accountId);
        setSnapshot(next);
        setStatus(next.accountStatus === 'active' ? 'suspended' : 'active');
        setReason('');
      }
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(
          `${error instanceof Error ? error.message : 'Запрос не выполнен.'} Загрузите состояние заново; изменение автоматически не повторяется.`,
        );
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) {
        setBusy(false);
        onBusyChange(false);
      }
    }
  }
  const canSave =
    manage &&
    snapshot !== null &&
    snapshot.accountStatus !== 'closed' &&
    snapshot.accountStatus !== status &&
    confirmed &&
    reason.trim().length > 0 &&
    reason.trim().length <= 1000 &&
    !busy;
  return (
    <section className={styles.panel} aria-label="Состояние аккаунта">
      <h2>Состояние аккаунта</h2>
      <p>
        <code>{accountId}</code>
      </p>
      <button type="button" disabled={busy} onClick={() => void request(false)}>
        Загрузить состояние
      </button>
      <p role="status">{message}</p>
      {snapshot ? (
        <>
          <dl>
            <dt>Имя</dt>
            <dd>{snapshot.displayName || 'Без имени'}</dd>
            <dt>Статус</dt>
            <dd>{labels[snapshot.accountStatus]}</dd>
            <dt>Версия статуса</dt>
            <dd>{snapshot.version}</dd>
          </dl>
          {manage && snapshot.accountStatus !== 'closed' ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void request(true);
              }}
            >
              <p>
                Это доступ к аккаунту, не остановка OBS или событий Twitch. Все
                сессии будут удалены. Восстановление возвращает доступ по
                сохранённым правам стримера и сотрудника; вход потребуется
                заново.
              </p>
              <label>
                Новый статус
                <select
                  value={status}
                  disabled={busy}
                  onChange={(event) => {
                    setStatus(event.target.value as 'active' | 'suspended');
                    setConfirmed(false);
                  }}
                >
                  <option value="suspended">Заблокирован</option>
                  <option value="active">Активен</option>
                </select>
              </label>
              <label>
                Причина решения
                <textarea
                  value={reason}
                  maxLength={1000}
                  disabled={busy}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setConfirmed(false);
                  }}
                />
              </label>
              <p>
                Причина сохраняется в аудите. Не указывайте секреты и токены.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy || snapshot.accountStatus === status}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                Подтверждаю: {snapshot.displayName || accountId} —{' '}
                {labels[status]}.
              </label>
              <button type="submit" disabled={!canSave}>
                {status === 'suspended'
                  ? 'Заблокировать аккаунт'
                  : 'Восстановить аккаунт'}
              </button>
            </form>
          ) : (
            <p>
              {snapshot.accountStatus === 'closed'
                ? 'Закрытый аккаунт нельзя восстановить этим действием.'
                : 'Просмотр без права изменения статуса.'}
            </p>
          )}
        </>
      ) : (
        <p>
          {busy
            ? 'Запрос выполняется…'
            : 'Загрузите актуальное состояние перед решением.'}
        </p>
      )}
    </section>
  );
}
