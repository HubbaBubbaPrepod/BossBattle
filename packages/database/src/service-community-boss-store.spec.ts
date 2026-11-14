import { describe, expect, it, vi } from 'vitest';
import {
  CommunityBossStore,
  ServiceCommunityBossAccessError,
} from './community-boss-store.js';
import type { Database } from './client.js';
import { accountAccess, communityBosses } from './schema.js';

// Query-chain substitutes verify sequencing/projection; PostgreSQL execution
// and concurrent lock behavior still require the integration suite.
function setup(role: string | undefined, rows: object[] = []) {
  const lock = vi.fn().mockResolvedValue(role ? [{ role }] : []);
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn();
  const from = vi.fn();
  const select = vi.fn((fields: object) => {
    const auth = 'role' in fields;
    const chain = {
      from,
      innerJoin: vi.fn(),
      where,
      for: lock,
      orderBy: vi.fn(),
      limit,
    };
    from.mockImplementation(() => chain);
    chain.innerJoin.mockReturnValue(chain);
    where.mockReturnValue(chain);
    chain.orderBy.mockReturnValue(chain);
    if (!auth) expect(lock).toHaveBeenCalledWith('share');
    return chain;
  });
  const execute = vi.fn().mockResolvedValue(undefined);
  const transaction = vi.fn(async (callback: (tx: unknown) => unknown) =>
    callback({ execute, select }),
  );
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Deliberate query-chain substitute, not a real database.
  const store = new CommunityBossStore({ transaction } as unknown as Database);
  return { store, transaction, select, from, lock, limit, execute };
}
describe('service community queue storage boundary', () => {
  it.each(['owner', 'content'])(
    'rechecks active %s before reading minimal metadata',
    async (role) => {
      const context = setup(role);
      expect(
        await context.store.listServicePending({ actorAccountId: 'actor' }),
      ).toEqual({ items: [], nextCursor: null });
      expect(context.transaction).toHaveBeenCalledOnce();
      expect(context.execute).toHaveBeenCalledOnce();
      expect(context.from.mock.calls.map((call) => call[0])).toEqual([
        accountAccess,
        communityBosses,
      ]);
      expect(context.limit).toHaveBeenCalledWith(26);
      const projection = context.select.mock.calls[1]![0];
      expect(Object.keys(projection).sort()).toEqual(
        [
          'id',
          'authorStreamerId',
          'authorDisplayName',
          'name',
          'description',
          'baseMaximumHp',
          'version',
          'submittedAt',
        ].sort(),
      );
    },
  );
  it.each([undefined, 'support', 'analyst', 'operator', 'streamer', 'unknown'])(
    'fails closed for %s before reading bosses',
    async (role) => {
      const context = setup(role);
      await expect(
        context.store.listServicePending({ actorAccountId: 'actor' }),
      ).rejects.toBeInstanceOf(ServiceCommunityBossAccessError);
      expect(context.select).toHaveBeenCalledOnce();
      expect(context.limit).not.toHaveBeenCalled();
    },
  );
  it('uses the last displayed row, not the lookahead, for 25-row pagination', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({
      id: String(i),
      submittedAt: '2026-10-11 00:00:00.123456+00',
    }));
    const context = setup('content', rows);
    const page = await context.store.listServicePending({
      actorAccountId: 'actor',
      before: { id: 'cursor', submittedAt: '2026-10-12T00:00:00Z' },
    });
    expect(page.items).toHaveLength(25);
    expect(page.nextCursor).toEqual(rows[24]);
  });
});
