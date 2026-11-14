'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  isAccountId,
  permissionLabels,
  readStaffAccess,
  readStaffAccount,
  readStaffAudit,
  readStaffChange,
  roleLabels,
  staffAuditPath,
  staffChangeBody,
  staffErrorMessage,
  staffRoles,
  type StaffAccess,
  type StaffAccount,
  type StaffAuditPage,
  type StaffRole,
} from './staff-contract';
import styles from './admin.module.css';
import { ServiceOverviewPanel } from './service-overview';
import { ServiceUsersPanel } from './service-users';
import { ServiceStatusAuditPanel } from './service-status-audit';
import { ServiceInvitesPanel } from './service-invites';
import { ServiceInviteAuditPanel } from './service-invite-audit';
import { ServiceContentPanel } from './service-content';

export function AdminConsole({
  apiOrigin,
  access,
}: Readonly<{ apiOrigin: string; access: StaffAccess }>) {
  const owner =
    access.role === 'owner' && access.permissions.includes('staff:manage');
  const reports =
    (access.role === 'owner' || access.role === 'analyst') &&
    access.permissions.includes('reports:read');
  const users =
    (access.role === 'owner' || access.role === 'support') &&
    access.permissions.includes('users:read');
  const statusAudit =
    access.role === 'owner' && access.permissions.includes('users:manage');
  const content =
    (access.role === 'owner' || access.role === 'content') &&
    access.permissions.includes('content:moderate');
  const [tab, setTab] = useState<
    | 'staff'
    | 'audit'
    | 'reports'
    | 'users'
    | 'status-audit'
    | 'invites'
    | 'invite-audit'
    | 'content'
  >(reports ? 'reports' : users ? 'users' : content ? 'content' : 'staff');
  const [accountId, setAccountId] = useState('');
  const [account, setAccount] = useState<StaffAccount | null>(null);
  const [role, setRole] = useState<StaffRole | null>(null);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [filter, setFilter] = useState('');
  const [loadedFilter, setLoadedFilter] = useState('');
  const [audit, setAudit] = useState<StaffAuditPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (request.current || locked) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    try {
      await action(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(error instanceof Error ? error.message : 'Ошибка запроса.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }
  async function json(
    path: string,
    signal: AbortSignal,
    body?: unknown,
    method?: 'POST',
  ) {
    const response = await fetch(`${apiOrigin}${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'PATCH'),
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      ...(body === undefined
        ? {}
        : {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        setLocked(true);
        setAccount(null);
        setAudit(null);
        setReason('');
        setConfirmed(false);
      }
      const data = (await response.json().catch(() => null)) as {
        code?: string;
      } | null;
      throw new Error(staffErrorMessage(response.status, data?.code));
    }
    return response.json() as Promise<unknown>;
  }
  function loadAccount(event: FormEvent) {
    event.preventDefault();
    const id = accountId.trim();
    if (!isAccountId(id)) return;
    setAccount(null);
    setConfirmed(false);
    setReason('');
    void run(async (signal) => {
      const next = readStaffAccount(
        await json(`/api/v1/admin/staff/${encodeURIComponent(id)}`, signal),
        id,
      );
      setAccount(next);
      setRole(next.role);
    });
  }
  function changeRole(event: FormEvent) {
    event.preventDefault();
    if (!account) return;
    const target = account;
    let body;
    try {
      body = staffChangeBody(target, role, reason, confirmed);
    } catch (error) {
      setMessage((error as Error).message);
      return;
    }
    setConfirmed(false);
    void run(async (signal) => {
      try {
        const result = readStaffChange(
          await json(`/api/v1/admin/staff/${target.accountId}`, signal, body),
          target,
          role,
        );
        setAccount({ ...target, role: result.role, version: result.version });
        setReason('');
        setAudit(null);
        setMessage(
          result.changed
            ? 'Права изменены. Причина и автор сохранены в журнале.'
            : 'Права не изменились.',
        );
        // Revoking our own owner access is allowed if another owner remains.
        // Recheck on the next request; never leave old owner controls enabled.
        const current = readStaffAccess(
          await json('/api/v1/admin/access', signal),
        );
        if (
          current.role !== 'owner' ||
          !current.permissions.includes('staff:manage')
        ) {
          setLocked(true);
          setAccount(null);
          setAudit(null);
          setMessage('Ваши права владельца изменены. Обновите страницу.');
        }
      } catch (error) {
        // A network failure may follow a committed mutation; do not retry a stale grant.
        setAccount(null);
        throw error;
      }
    });
  }
  function loadAudit(next = false) {
    const target = next ? loadedFilter : filter.trim();
    const cursor = next ? audit?.nextCursor : undefined;
    if (next && !cursor) return;
    let path;
    try {
      path = staffAuditPath(target, cursor ?? undefined);
    } catch (error) {
      setMessage((error as Error).message);
      return;
    }
    if (!next) setAudit(null);
    void run(async (signal) => {
      const page = readStaffAudit(await json(path, signal));
      if (
        target &&
        page.items.some(
          (item) => item.targetAccountId.toLowerCase() !== target.toLowerCase(),
        )
      )
        throw new Error('Ответ не соответствует фильтру аудита.');
      setAudit(page);
      setLoadedFilter(target);
    });
  }
  const disabled = busy || locked;
  const changed = account !== null && role !== account.role;
  const canSave =
    !disabled &&
    changed &&
    confirmed &&
    reason.trim().length > 0 &&
    reason.trim().length <= 1000 &&
    (role === null || account?.accountStatus === 'active');

  return (
    <main className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link
          href="/"
          className={styles.brand}
          aria-label="Boss Battle — главная"
        >
          <svg
            aria-hidden="true"
            shapeRendering="crispEdges"
            viewBox="0 0 42 52"
          >
            <g fill="#ff3b20">
              <path d="M19 0h4v8h3v4h-3v17h4v4h-4v13h-4V33h-4v-4h4V12h-3V8h3V0Z" />
              <path d="M8 10h4v5h3v5h-3v13h3v7h-4v-4H7v-4H4V20h3v-6h1v-4Zm26 0v4h1v6h3v12h-3v4h-4v4h-4v-7h3V20h-3v-5h3v-5h4Z" />
            </g>
            <g fill="#ff7654">
              <path d="M15 16h3v11h-3V16Zm9 0h3v11h-3V16ZM8 21h3v10H8V21Zm23 0h3v10h-3V21ZM17 37h8v4h-3v8h-2v-8h-3v-4Z" />
            </g>
          </svg>
          <span>BOSS BATTLE</span>
        </Link>
        <small>КОМАНДА СЕРВИСА</small>
        <nav aria-label="Служебная навигация">
          {content ? (
            <button
              type="button"
              disabled={disabled}
              aria-current={tab === 'content' ? 'page' : undefined}
              onClick={() => {
                setTab('content');
                setMessage('');
              }}
            >
              Проверка контента
            </button>
          ) : null}
          {users ? (
            <button
              type="button"
              disabled={disabled}
              aria-current={tab === 'users' ? 'page' : undefined}
              onClick={() => {
                setTab('users');
                setMessage('');
              }}
            >
              <i className="hn hn-user-solid" aria-hidden="true" /> Пользователи
            </button>
          ) : null}
          {reports ? (
            <button
              type="button"
              disabled={disabled}
              aria-current={tab === 'reports' ? 'page' : undefined}
              onClick={() => {
                setTab('reports');
                setMessage('');
              }}
            >
              <i className="hn hn-chart-line-solid" aria-hidden="true" /> Обзор
              сервиса
            </button>
          ) : null}
          {owner ? (
            <>
              <button
                type="button"
                disabled={disabled}
                aria-current={tab === 'staff' ? 'page' : undefined}
                onClick={() => {
                  setTab('staff');
                  setMessage('');
                }}
              >
                <i className="hn hn-user-solid" aria-hidden="true" /> Сотрудники
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-current={tab === 'audit' ? 'page' : undefined}
                onClick={() => {
                  setTab('audit');
                  setMessage('');
                }}
              >
                <i className="hn hn-check-list-solid" aria-hidden="true" />{' '}
                Журнал действий
              </button>
            </>
          ) : !reports && !users && !content ? (
            <span>Мои права</span>
          ) : null}
          <Link href="/catalog">Общая библиотека →</Link>
          {statusAudit ? (
            <button
              type="button"
              disabled={disabled}
              aria-current={tab === 'invite-audit' ? 'page' : undefined}
              onClick={() => {
                setTab('invite-audit');
                setMessage('');
              }}
            >
              Журнал инвайтов
            </button>
          ) : null}
          {statusAudit ? (
            <button
              type="button"
              disabled={disabled}
              aria-current={tab === 'invites' ? 'page' : undefined}
              onClick={() => {
                setTab('invites');
                setMessage('');
              }}
            >
              Инвайты
            </button>
          ) : null}
          {statusAudit ? (
            <button
              type="button"
              disabled={disabled}
              aria-current={tab === 'status-audit' ? 'page' : undefined}
              onClick={() => {
                setTab('status-audit');
                setMessage('');
              }}
            >
              <i className="hn hn-check-list-solid" aria-hidden="true" />{' '}
              Блокировки и восстановления
            </button>
          ) : null}
        </nav>
        <div className={styles.identity}>
          Текущая роль
          <strong>
            {locked ? 'Требуется проверка доступа' : roleLabels[access.role]}
          </strong>
          <span>Реальные платежи отключены</span>
        </div>
      </aside>
      <section className={styles.workspace}>
        <header className={styles.header}>
          <small>CONTROL ROOM / SERVICE TEAM</small>
          <h1>
            {tab === 'content'
              ? 'Проверка контента'
              : tab === 'invite-audit'
                ? 'Журнал инвайтов'
                : tab === 'invites'
                  ? 'Инвайты стримеров'
                  : tab === 'status-audit'
                    ? 'Блокировки и восстановления'
                    : tab === 'users'
                      ? 'Пользователи'
                      : tab === 'reports'
                        ? 'Обзор сервиса'
                        : owner
                          ? tab === 'staff'
                            ? 'Сотрудники'
                            : 'Журнал действий'
                          : 'Служебный кабинет'}
          </h1>
          <p>
            Права команды Boss Battle не связаны с ролями стримера и модератора
            канала.
          </p>
        </header>
        <p className={styles.message} role="status" aria-live="polite">
          {message}
        </p>
        {locked ? (
          <article className={styles.panel}>
            <h2>Доступ закрыт</h2>
            <p>
              Данные убраны, действия заблокированы. Обновите страницу для
              проверки текущих прав.
            </p>
            <button type="button" onClick={() => window.location.reload()}>
              Проверить доступ заново →
            </button>
          </article>
        ) : tab === 'content' && content ? (
          <ServiceContentPanel load={json} />
        ) : tab === 'invite-audit' && statusAudit ? (
          <ServiceInviteAuditPanel load={json} />
        ) : tab === 'invites' && statusAudit ? (
          <ServiceInvitesPanel load={json} />
        ) : tab === 'status-audit' && statusAudit ? (
          <ServiceStatusAuditPanel load={json} />
        ) : tab === 'users' && users ? (
          <ServiceUsersPanel
            load={json}
            manage={
              access.role === 'owner' &&
              access.permissions.includes('users:manage')
            }
            onSelect={
              owner
                ? (id) => {
                    setAccountId(id);
                    setAccount(null);
                    setReason('');
                    setConfirmed(false);
                    setMessage(
                      'Проверьте UUID и загрузите аккаунт перед изменением прав.',
                    );
                    setTab('staff');
                  }
                : undefined
            }
          />
        ) : tab === 'reports' && reports ? (
          <ServiceOverviewPanel load={json} />
        ) : !owner ? (
          <article className={styles.panel}>
            <h2>Ваши разрешения</h2>
            <ul>
              {access.permissions.map((key) => (
                <li key={key}>{permissionLabels[key]}</li>
              ))}
            </ul>
            <p>
              Поддержка и проверка контента ещё в разработке. Отчёты доступны
              владельцу и аналитикам. Здесь отображаются ваши разрешения.
            </p>
          </article>
        ) : tab === 'staff' ? (
          <div className={styles.columns}>
            <article className={styles.panel}>
              <h2>01 / Найти аккаунт</h2>
              <p>
                Введите UUID существующего аккаунта. Ник не используется для
                выдачи прав.
              </p>
              <form onSubmit={loadAccount} className={styles.lookup}>
                <label>
                  UUID аккаунта
                  <input
                    value={accountId}
                    disabled={disabled}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => {
                      setAccountId(event.target.value);
                      setAccount(null);
                      setConfirmed(false);
                      setReason('');
                    }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={disabled || !isAccountId(accountId.trim())}
                >
                  Загрузить аккаунт
                </button>
              </form>
              {account ? (
                <>
                  <dl className={styles.account}>
                    <div>
                      <dt>Имя</dt>
                      <dd>{account.displayName}</dd>
                    </div>
                    <div>
                      <dt>Страница</dt>
                      <dd>/{account.publicSlug}</dd>
                    </div>
                    <div>
                      <dt>UUID</dt>
                      <dd>{account.accountId}</dd>
                    </div>
                    <div>
                      <dt>Статус</dt>
                      <dd>{account.accountStatus}</dd>
                    </div>
                    <div>
                      <dt>Текущая роль</dt>
                      <dd>
                        {account.role
                          ? roleLabels[account.role]
                          : 'Без служебного доступа'}
                      </dd>
                    </div>
                    <div>
                      <dt>Версия прав</dt>
                      <dd>{account.version}</dd>
                    </div>
                  </dl>
                  <form onSubmit={changeRole} className={styles.editor}>
                    <h2>02 / Изменить права</h2>
                    <label>
                      Новая роль
                      <select
                        disabled={disabled}
                        value={role ?? ''}
                        onChange={(event) => {
                          setRole(
                            event.target.value === ''
                              ? null
                              : (event.target.value as StaffRole),
                          );
                          setConfirmed(false);
                        }}
                      >
                        <option value="">
                          Без служебного доступа / отозвать
                        </option>
                        {staffRoles.map((value) => (
                          <option
                            key={value}
                            value={value}
                            disabled={account.accountStatus !== 'active'}
                          >
                            {roleLabels[value]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Причина изменения
                      <textarea
                        disabled={disabled}
                        maxLength={1000}
                        rows={4}
                        value={reason}
                        onChange={(event) => {
                          setReason(event.target.value);
                          setConfirmed(false);
                        }}
                      />
                    </label>
                    <p>
                      {reason.length} / 1000. Причина сохраняется в аудите. Не
                      указывайте токены и секреты.
                    </p>
                    <label className={styles.confirmation}>
                      <input
                        type="checkbox"
                        checked={confirmed}
                        disabled={disabled || !changed}
                        onChange={(event) => setConfirmed(event.target.checked)}
                      />
                      <span>
                        Подтверждаю: {account.displayName} получит роль «
                        {role ? roleLabels[role] : 'Без служебного доступа'}».
                      </span>
                    </label>
                    <button
                      type="submit"
                      className={styles.primary}
                      disabled={!canSave}
                    >
                      {busy
                        ? 'Сохраняю…'
                        : role === null
                          ? 'Отозвать доступ'
                          : 'Сохранить права'}
                    </button>
                  </form>
                </>
              ) : (
                <p className={styles.empty}>
                  Данные аккаунта появятся после загрузки. Никакие права не
                  меняются автоматически.
                </p>
              )}
            </article>
            <article className={styles.panel}>
              <h2>Границы доступа</h2>
              <div className={styles.roles}>
                {staffRoles.map((value) => (
                  <div key={value}>
                    <h3>{roleLabels[value]}</h3>
                    <p>
                      {value === 'owner'
                        ? 'Служебное управление, сотрудники и аудит. Последнего активного владельца удалить нельзя.'
                        : value === 'support'
                          ? 'Пользователи, обращения и диагностика доставки. Без управления правами и финансовыми операциями.'
                          : value === 'content'
                            ? 'Проверка общей библиотеки. Не модератор чата стримера.'
                            : 'Чтение служебных отчётов. Без смены прав и редактирования пользователей.'}
                    </p>
                  </div>
                ))}
              </div>
              <p>
                Если роль уже изменена в другой вкладке, сервер отклонит старую
                версию. После ошибки заново загрузите аккаунт; автоматического
                повторного назначения нет.
              </p>
            </article>
          </div>
        ) : (
          <article className={styles.panel}>
            <h2>Аудит служебных прав</h2>
            <p>
              Кто изменил роль, кому и почему. По 25 записей на страницу, новые
              — первыми. Новые записи между загрузками не сдвигают курсор.
            </p>
            <form
              className={styles.lookup}
              onSubmit={(event) => {
                event.preventDefault();
                loadAudit();
              }}
            >
              <label>
                UUID аккаунта — необязательно
                <input
                  value={filter}
                  disabled={disabled}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Пустое поле — все аккаунты"
                  onChange={(event) => {
                    setFilter(event.target.value);
                    setAudit(null);
                    setLoadedFilter('');
                  }}
                />
              </label>
              <button
                type="submit"
                disabled={
                  disabled ||
                  (filter.trim() !== '' && !isAccountId(filter.trim()))
                }
              >
                Загрузить журнал
              </button>
            </form>
            {audit ? (
              <>
                <p>
                  Фильтр: {loadedFilter || 'Все аккаунты'}. Записей на странице:{' '}
                  {audit.items.length}.
                </p>
                <div className={styles.tableScroll}>
                  <table>
                    <thead>
                      <tr>
                        <th>Время</th>
                        <th>Автор / аккаунт</th>
                        <th>Роль и версия</th>
                        <th>Причина</th>
                      </tr>
                    </thead>
                    <tbody>
                      {audit.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <time dateTime={item.createdAt}>
                              {new Date(item.createdAt).toLocaleString('ru-RU')}
                            </time>
                            <small>{item.id}</small>
                          </td>
                          <td>
                            <small>АВТОР</small>
                            <code>{item.actorAccountId}</code>
                            <small>АККАУНТ</small>
                            <code>{item.targetAccountId}</code>
                          </td>
                          <td>
                            {item.previousRole
                              ? roleLabels[item.previousRole]
                              : 'Нет доступа'}{' '}
                            →{' '}
                            {item.nextRole
                              ? roleLabels[item.nextRole]
                              : 'Нет доступа'}
                            <small>
                              v{item.previousVersion} → v{item.nextVersion}
                            </small>
                          </td>
                          <td>{item.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {audit.items.length === 0 ? (
                  <p className={styles.empty}>По этому фильтру записей нет.</p>
                ) : null}
                <div className={styles.actions}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => loadAudit()}
                  >
                    Сначала / обновить
                  </button>
                  <button
                    type="button"
                    disabled={disabled || audit.nextCursor === null}
                    onClick={() => loadAudit(true)}
                  >
                    Более ранние записи →
                  </button>
                </div>
              </>
            ) : (
              <p className={styles.empty}>
                Журнал не загружен. Задайте фильтр или загрузите все аккаунты.
              </p>
            )}
          </article>
        )}
      </section>
    </main>
  );
}
