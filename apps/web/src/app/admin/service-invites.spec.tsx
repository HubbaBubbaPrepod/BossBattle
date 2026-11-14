import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  readServiceInvites,
  serviceInvitesPath,
  ServiceInvitesPanel,
  inviteCreateBody,
  inviteRevokeBody,
  readCreatedInvite,
  readRevokedInvite,
} from './service-invites';
const id = '50000000-0000-4000-8000-000000000001';
const row = {
  id,
  createdAt: '2026-10-10T00:00:00Z',
  expiresAt: null,
  redeemedAt: null,
  redeemedByAccountId: null,
  revokedAt: null,
  status: 'active',
};
describe('invitation directory contract', () => {
  it('strips codes/hashes and preserves non-expiring metadata', () => {
    expect(
      readServiceInvites({
        items: [{ ...row, code: 'secret', codeHash: 'secret' }],
        nextCursor: null,
      }),
    ).toEqual({ items: [row], nextCursor: null });
  });
  it('allows used invites whose account was deleted and valid lifecycle states', () => {
    for (const value of [
      { ...row, status: 'redeemed', redeemedAt: row.createdAt },
      { ...row, status: 'revoked', revokedAt: row.createdAt },
      { ...row, status: 'expired', expiresAt: row.createdAt },
    ])
      expect(
        readServiceInvites({ items: [value], nextCursor: null }).items,
      ).toEqual([value]);
  });
  it.each([
    { id: 'bad' },
    { createdAt: 'bad' },
    { expiresAt: 3 },
    { status: 'bad' },
    { status: 'expired' },
    { status: 'redeemed' },
    { status: 'revoked' },
    { revokedAt: row.createdAt },
    { redeemedByAccountId: id },
    { redeemedAt: row.createdAt },
  ])('rejects malformed invite %j', (override) => {
    expect(() =>
      readServiceInvites({
        items: [{ ...row, ...override }],
        nextCursor: null,
      }),
    ).toThrow();
  });
  it('rejects duplicate/reversed pages, cursor mismatch and stale next page', () => {
    for (const page of [
      null,
      { items: Array(26).fill(row), nextCursor: null },
      { items: [row, row], nextCursor: null },
      { items: [], nextCursor: id },
      { items: [row], nextCursor: 'bad' },
    ])
      expect(() => readServiceInvites(page)).toThrow();
    expect(() =>
      readServiceInvites({ items: [row], nextCursor: null }, id),
    ).toThrow();
  });
  it('builds a validated cursor URL', () => {
    expect(serviceInvitesPath()).toBe('/api/v1/admin/invites');
    expect(serviceInvitesPath(id)).toBe(`/api/v1/admin/invites?after=${id}`);
    expect(() => serviceInvitesPath('bad')).toThrow();
  });
  it('does not load automatically or show a code before issuance', () => {
    const html = renderToStaticMarkup(
      <ServiceInvitesPanel
        load={async () => {
          throw new Error('Unexpected request');
        }}
      />,
    );
    expect(html).toContain('Список ещё не загружен');
    expect(html).toContain('Подтверждаю выдачу');
    expect(html).not.toContain('Выданный инвайт');
    expect(html).not.toContain('secret');
  });
  it('requires reason, confirmation and bounded lifetime for issuance', () => {
    expect(inviteCreateBody('7', '  beta  ', true)).toEqual({
      lifetimeDays: 7,
      reason: 'beta',
      confirmed: true,
    });
    for (const days of ['0', '366', '1.5', '01', '1e2', ''])
      expect(() => inviteCreateBody(days, 'beta', true)).toThrow();
    expect(() => inviteCreateBody('7', 'beta', false)).toThrow();
    expect(() => inviteCreateBody('7', '', true)).toThrow();
    expect(() => inviteCreateBody('7', 'x'.repeat(1001), true)).toThrow();
  });
  it('only revokes a selected active invitation after confirmation', () => {
    const invite = readServiceInvites({ items: [row], nextCursor: null })
      .items[0]!;
    expect(inviteRevokeBody(invite, ' cancel ', true)).toEqual({
      reason: 'cancel',
      confirmed: true,
    });
    expect(() => inviteRevokeBody(invite, 'cancel', false)).toThrow();
    expect(() => inviteRevokeBody(invite, '', true)).toThrow();
    for (const status of ['expired', 'redeemed', 'revoked'] as const)
      expect(() =>
        inviteRevokeBody({ ...invite, status }, 'cancel', true),
      ).toThrow();
  });
  it('validates created code and timestamps without retaining extra secrets', () => {
    const result = {
      id,
      code: `BB-${Array(8).fill('ABCDEF').join('-')}`,
      createdAt: row.createdAt,
      expiresAt: '2026-10-17T00:00:00Z',
    };
    expect(readCreatedInvite({ ...result, codeHash: 'secret' })).toEqual(
      result,
    );
    for (const override of [
      { id: 'bad' },
      { code: 'bad' },
      { createdAt: 'bad' },
      { expiresAt: row.createdAt },
      { expiresAt: 'bad' },
    ])
      expect(() => readCreatedInvite({ ...result, ...override })).toThrow();
  });
  it('requires matching revocation acknowledgement and timestamp', () => {
    const result = { id, revokedAt: row.createdAt, changed: true };
    expect(readRevokedInvite({ ...result, code: 'secret' }, id)).toEqual(
      result,
    );
    expect(readRevokedInvite({ ...result, changed: false }, id).changed).toBe(
      false,
    );
    for (const override of [
      { id: 'bad' },
      { id: '50000000-0000-4000-8000-000000000002' },
      { revokedAt: 'bad' },
      { changed: null },
    ])
      expect(() => readRevokedInvite({ ...result, ...override }, id)).toThrow();
  });
});
