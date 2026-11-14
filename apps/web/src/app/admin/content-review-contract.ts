import type { CommunityBossView } from '../catalog/community-boss-types';
import { isAccountId } from './staff-contract';

export type ContentDossier = Pick<
  CommunityBossView,
  | 'id'
  | 'name'
  | 'description'
  | 'authorStreamerId'
  | 'authorDisplayName'
  | 'appearance'
  | 'baseMaximumHp'
  | 'version'
  | 'status'
> & { canModerate: boolean };
export type ContentHistoryEntry = {
  id: string;
  bossId: string;
  actorAccountId: string;
  authorAccountId: string;
  decision: 'approve' | 'reject';
  note: string | null;
  previousVersion: string;
  nextVersion: string;
  createdAt: string;
  submission: { name: string; description: string; baseMaximumHp: string };
};
export type ContentHistory = {
  items: ContentHistoryEntry[];
  nextCursor: string | null;
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Некорректные данные заявки.');
  return value as Record<string, unknown>;
}
function decimal(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[1-9]\d{0,18}$/.test(value) &&
    BigInt(value) <= 9223372036854775807n
  );
}
function uuid(value: unknown): value is string {
  return typeof value === 'string' && isAccountId(value);
}
export function readContentDossier(value: unknown, id: string): ContentDossier {
  const row = record(value);
  if (
    row.id !== id ||
    !uuid(row.id) ||
    !uuid(row.authorStreamerId) ||
    typeof row.name !== 'string' ||
    !row.name.trim() ||
    typeof row.description !== 'string' ||
    typeof row.authorDisplayName !== 'string' ||
    !decimal(row.baseMaximumHp) ||
    !decimal(row.version) ||
    !['draft', 'pending', 'approved', 'rejected'].includes(String(row.status))
  )
    throw new Error('Ответ не соответствует выбранной заявке.');
  const appearance = record(row.appearance);
  if (
    typeof appearance.accentColor !== 'string' ||
    !/^#[0-9a-f]{6}$/i.test(appearance.accentColor)
  )
    throw new Error('Некорректное оформление заявки.');
  record(appearance.images);
  record(appearance.sounds);
  const permissions =
    row.permissions === undefined ? {} : record(row.permissions);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    authorStreamerId: row.authorStreamerId,
    authorDisplayName: row.authorDisplayName,
    baseMaximumHp: row.baseMaximumHp,
    version: row.version,
    status: row.status as ContentDossier['status'],
    appearance: appearance as ContentDossier['appearance'],
    canModerate: permissions.canModerate === true,
  };
}
export function contentDecisionBody(
  boss: ContentDossier,
  decision: 'approve' | 'reject',
  reason: string,
  confirmed: boolean,
) {
  const note = reason.trim();
  if (
    !confirmed ||
    !boss.canModerate ||
    boss.status !== 'pending' ||
    note.length > 1000 ||
    (decision === 'reject' && !note)
  )
    throw new Error('Подтвердите решение; для отклонения укажите причину.');
  return { decision, expectedVersion: boss.version, ...(note ? { note } : {}) };
}
export function readContentHistory(
  value: unknown,
  bossId: string,
  before?: string,
): ContentHistory {
  const page = record(value);
  if (
    !Array.isArray(page.items) ||
    page.items.length > 25 ||
    (page.nextCursor !== null &&
      (!decimal(page.nextCursor) ||
        page.nextCursor === before ||
        page.items.length !== 25))
  )
    throw new Error('Некорректная страница истории.');
  const items = page.items.map((value): ContentHistoryEntry => {
    const row = record(value),
      submission = record(row.submission);
    if (
      !uuid(row.id) ||
      row.bossId !== bossId ||
      !uuid(row.actorAccountId) ||
      !uuid(row.authorAccountId) ||
      (row.decision !== 'approve' && row.decision !== 'reject') ||
      (row.note !== null && typeof row.note !== 'string') ||
      !decimal(row.previousVersion) ||
      !decimal(row.nextVersion) ||
      BigInt(row.nextVersion) !== BigInt(row.previousVersion) + 1n ||
      typeof row.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(row.createdAt)) ||
      typeof submission.name !== 'string' ||
      typeof submission.description !== 'string' ||
      !decimal(submission.baseMaximumHp)
    )
      throw new Error('История не соответствует выбранной заявке.');
    return {
      id: row.id,
      bossId,
      actorAccountId: row.actorAccountId,
      authorAccountId: row.authorAccountId,
      decision: row.decision,
      note: row.note as string | null,
      previousVersion: row.previousVersion,
      nextVersion: row.nextVersion,
      createdAt: row.createdAt,
      submission: {
        name: submission.name,
        description: submission.description,
        baseMaximumHp: submission.baseMaximumHp,
      },
    };
  });
  if (
    new Set(items.map((item) => item.id)).size !== items.length ||
    items.some(
      (item, index) =>
        (before !== undefined &&
          BigInt(item.previousVersion) >= BigInt(before)) ||
        (index > 0 &&
          BigInt(item.previousVersion) >=
            BigInt(items[index - 1]!.previousVersion)),
    )
  )
    throw new Error('Порядок истории нарушен.');
  if (
    page.nextCursor !== null &&
    page.nextCursor !== items.at(-1)?.previousVersion
  )
    throw new Error('Некорректный курсор истории.');
  return { items, nextCursor: page.nextCursor as string | null };
}
