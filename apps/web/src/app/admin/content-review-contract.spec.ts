import { describe, expect, it } from 'vitest';
import {
  contentDecisionBody,
  readContentDossier,
  readContentHistory,
} from './content-review-contract';
const id = '10000000-0000-4000-8000-000000000001';
const dossier = {
  id,
  name: 'Boss',
  description: '<script>literal</script>',
  authorStreamerId: id,
  authorDisplayName: 'Author',
  status: 'pending',
  version: '9007199254740993',
  baseMaximumHp: '9007199254740993',
  appearance: { accentColor: '#35d998', images: {}, sounds: {} },
  permissions: { canModerate: true },
};
describe('content review contracts', () => {
  it('binds the loaded dossier and decision to the exact version', () => {
    const current = readContentDossier(dossier, id);
    expect(
      contentDecisionBody(current, 'reject', '  Исправьте описание  ', true),
    ).toEqual({
      decision: 'reject',
      note: 'Исправьте описание',
      expectedVersion: '9007199254740993',
    });
    expect(current.baseMaximumHp).toBe('9007199254740993');
    expect(() => readContentDossier({ ...dossier, id: 'other' }, id)).toThrow();
  });
  it('blocks unchecked decisions, empty rejection reasons and non-pending revisions', () => {
    const current = readContentDossier(dossier, id);
    expect(() => contentDecisionBody(current, 'approve', '', false)).toThrow();
    expect(() => contentDecisionBody(current, 'reject', ' ', true)).toThrow();
    expect(() =>
      contentDecisionBody(
        { ...current, status: 'approved' },
        'approve',
        '',
        true,
      ),
    ).toThrow();
    expect(() =>
      contentDecisionBody(
        { ...current, canModerate: false },
        'approve',
        '',
        true,
      ),
    ).toThrow();
  });
  it('retains scoped history while rejecting cross-boss or repeated cursors', () => {
    const row = {
      id,
      bossId: id,
      actorAccountId: id,
      authorAccountId: id,
      decision: 'reject',
      note: 'Reason',
      previousVersion: '2',
      nextVersion: '3',
      createdAt: '2026-10-19T00:00:00Z',
      submission: dossier,
    };
    expect(
      readContentHistory({ items: [row], nextCursor: null }, id).items[0],
    ).toMatchObject({ previousVersion: '2', note: 'Reason' });
    expect(() =>
      readContentHistory(
        { items: [{ ...row, bossId: 'other' }], nextCursor: null },
        id,
      ),
    ).toThrow();
    expect(() =>
      readContentHistory({ items: [row, row], nextCursor: null }, id),
    ).toThrow();
    expect(() =>
      readContentHistory({ items: [row], nextCursor: '2' }, id, '2'),
    ).toThrow();
  });
});
