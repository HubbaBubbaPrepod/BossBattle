export const staffRoles = ['owner', 'support', 'content', 'analyst'] as const;
export type StaffRole = (typeof staffRoles)[number];
export const roleLabels: Record<StaffRole, string> = {
  owner: 'Владелец',
  support: 'Поддержка',
  content: 'Проверка контента',
  analyst: 'Аналитик',
};
export const permissionLabels = {
  'access:read': 'Вход в служебный кабинет',
  'users:read': 'Просмотр пользователей',
  'users:manage': 'Управление пользователями',
  'content:moderate': 'Модерация контента',
  'reports:read': 'Просмотр отчётов',
  'support:manage': 'Работа с обращениями',
  'delivery:read': 'Диагностика доставки',
  'staff:manage': 'Управление сотрудниками и аудит',
} as const;
export type StaffAccess = {
  role: StaffRole;
  permissions: (keyof typeof permissionLabels)[];
};
export type StaffAccount = {
  accountId: string;
  displayName: string;
  publicSlug: string;
  accountStatus: 'active' | 'restricted' | 'suspended' | 'closed';
  role: StaffRole | null;
  version: string;
};
export type StaffAuditEntry = {
  id: string;
  actorAccountId: string;
  targetAccountId: string;
  previousRole: StaffRole | null;
  nextRole: StaffRole | null;
  previousVersion: string;
  nextVersion: string;
  reason: string;
  createdAt: string;
};
export type StaffAuditPage = {
  items: StaffAuditEntry[];
  nextCursor: string | null;
};

export function isAccountId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Сервер вернул некорректные данные.');
  return value as Record<string, unknown>;
}
function isRole(value: unknown): value is StaffRole {
  return staffRoles.some((role) => role === value);
}
function isNullableRole(value: unknown): value is StaffRole | null {
  return value === null || isRole(value);
}
function isVersion(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value);
}
function isId(value: unknown): value is string {
  return typeof value === 'string' && isAccountId(value);
}
export function readStaffAccess(value: unknown): StaffAccess {
  const row = record(value);
  if (
    !isRole(row.role) ||
    !Array.isArray(row.permissions) ||
    !row.permissions.every(
      (key) => typeof key === 'string' && Object.hasOwn(permissionLabels, key),
    ) ||
    !row.permissions.includes('access:read')
  )
    throw new Error('Некорректные служебные права.');
  return {
    role: row.role,
    permissions: row.permissions as StaffAccess['permissions'],
  };
}
export function readStaffAccount(
  value: unknown,
  requestedId: string,
): StaffAccount {
  const row = record(value);
  if (
    !isId(row.accountId) ||
    row.accountId.toLowerCase() !== requestedId.toLowerCase() ||
    typeof row.displayName !== 'string' ||
    typeof row.publicSlug !== 'string' ||
    !['active', 'restricted', 'suspended', 'closed'].includes(
      String(row.accountStatus),
    ) ||
    !isNullableRole(row.role) ||
    !isVersion(row.version)
  )
    throw new Error('Некорректный ответ об аккаунте.');
  return {
    accountId: row.accountId,
    displayName: row.displayName,
    publicSlug: row.publicSlug,
    accountStatus: row.accountStatus as StaffAccount['accountStatus'],
    role: row.role,
    version: row.version,
  };
}
export function staffChangeBody(
  account: StaffAccount,
  role: StaffRole | null,
  reason: string,
  confirmed: boolean,
) {
  const trimmed = reason.trim();
  if (
    !confirmed ||
    !trimmed ||
    trimmed.length > 1000 ||
    !isNullableRole(role) ||
    role === account.role ||
    (role !== null && account.accountStatus !== 'active')
  )
    throw new Error(
      'Загрузите аккаунт, выберите новую роль, укажите причину и подтвердите изменение.',
    );
  return {
    role,
    reason: trimmed,
    expectedVersion: account.version,
    confirmed: true as const,
  };
}
export function readStaffChange(
  value: unknown,
  account: StaffAccount,
  role: StaffRole | null,
) {
  const row = record(value);
  if (
    row.role !== role ||
    !isVersion(row.version) ||
    typeof row.changed !== 'boolean' ||
    (!row.changed && role !== account.role) ||
    BigInt(row.version) !== BigInt(account.version) + (row.changed ? 1n : 0n)
  )
    throw new Error(
      'Ответ не подтверждает изменение. Загрузите аккаунт заново перед повторной попыткой.',
    );
  return { role, version: row.version, changed: row.changed };
}
export function readStaffAudit(value: unknown): StaffAuditPage {
  const page = record(value);
  if (
    !Array.isArray(page.items) ||
    page.items.length > 25 ||
    (page.nextCursor !== null && !isId(page.nextCursor))
  )
    throw new Error('Некорректная страница аудита.');
  const items = page.items.map((item) => {
    const row = record(item);
    if (
      !isId(row.id) ||
      !isId(row.actorAccountId) ||
      !isId(row.targetAccountId) ||
      !isNullableRole(row.previousRole) ||
      !isNullableRole(row.nextRole) ||
      !isVersion(row.previousVersion) ||
      !isVersion(row.nextVersion) ||
      BigInt(row.nextVersion) !== BigInt(row.previousVersion) + 1n ||
      typeof row.reason !== 'string' ||
      !row.reason.trim() ||
      row.reason.length > 1000 ||
      typeof row.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(row.createdAt))
    )
      throw new Error('Некорректная запись аудита.');
    return {
      id: row.id,
      actorAccountId: row.actorAccountId,
      targetAccountId: row.targetAccountId,
      previousRole: row.previousRole,
      nextRole: row.nextRole,
      previousVersion: row.previousVersion,
      nextVersion: row.nextVersion,
      reason: row.reason,
      createdAt: row.createdAt,
    };
  });
  if (
    new Set(items.map((item) => item.id)).size !== items.length ||
    (page.nextCursor !== null && page.nextCursor !== items.at(-1)?.id)
  )
    throw new Error('Некорректный курсор аудита.');
  return { items, nextCursor: page.nextCursor as string | null };
}
export function staffAuditPath(targetAccountId: string, before?: string) {
  const target = targetAccountId.trim();
  if (
    (target && !isAccountId(target)) ||
    (before !== undefined && !isAccountId(before))
  )
    throw new Error('Укажите UUID аккаунта.');
  const query = new URLSearchParams({ limit: '25' });
  if (target) query.set('targetAccountId', target);
  if (before) query.set('before', before);
  return `/api/v1/admin/staff-audit?${query}`;
}
export function staffErrorMessage(status: number, code?: string) {
  if (status === 401) return 'Сессия завершена. Войдите заново.';
  if (status === 403)
    return 'Доступ отозван или недостаточно прав. Обновите страницу.';
  switch (code) {
    case 'user_status_version_conflict':
      return 'Статус уже изменён. Загрузите актуальное состояние аккаунта.';
    case 'user_last_owner':
      return 'Нельзя заблокировать последнего активного владельца.';
    case 'user_self_status_change':
      return 'Нельзя изменять статус собственного аккаунта.';
    case 'user_target_closed':
      return 'Закрытый аккаунт нельзя восстановить этим действием.';
    case 'user_target_not_found':
      return 'Аккаунт не найден. Проверьте UUID.';
    case 'staff_last_owner':
      return 'Нельзя удалить последнего активного владельца. Сначала назначьте другого.';
    case 'staff_version_conflict':
      return 'Роль уже изменена. Загрузите аккаунт заново и проверьте актуальные права.';
    case 'staff_target_inactive':
      return 'Нельзя выдавать права неактивному аккаунту.';
    case 'staff_target_not_found':
      return 'Аккаунт не найден. Проверьте UUID.';
    default:
      return 'Запрос не выполнен. Проверьте подключение и повторите загрузку.';
  }
}
