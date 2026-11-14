import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  ids: [] as string[],
  recoverable: new Set<string>(),
  recovered: [] as string[],
}));

vi.mock('@boss-battle/database', () => ({
  createDatabase: () => ({ db: {}, client: { end: async () => {} } }),
  BattleStore: class {
    async listUnadvancedDefeatedBattleIds(limit: number, afterId?: string) {
      return fixture.ids
        .filter((id) => !afterId || id > afterId)
        .slice(0, limit);
    }
    async recoverDefeatedBattle(id: string) {
      if (!fixture.recoverable.has(id)) return false;
      fixture.recoverable.delete(id);
      fixture.recovered.push(id);
      return true;
    }
  },
}));

import { BattleQueueReconcilerService } from './battle-queue-reconciler.service.js';

describe('battle queue recovery scan', () => {
  beforeEach(() => {
    fixture.ids = Array.from({ length: 51 }, (_, index) =>
      String(index).padStart(3, '0'),
    );
    fixture.recoverable = new Set(['050']);
    fixture.recovered = [];
  });

  it('advances a later channel even when the first page cannot advance', async () => {
    const service = new BattleQueueReconcilerService();
    const batch = service as unknown as { processBatch(): Promise<number> };
    expect(await batch.processBatch()).toBe(0);
    expect(await batch.processBatch()).toBe(1);
    expect(fixture.recovered).toEqual(['050']);
    await service.onApplicationShutdown();
  });

  it('revisits earlier blocked channels after the scan reaches its end', async () => {
    const service = new BattleQueueReconcilerService();
    const batch = service as unknown as { processBatch(): Promise<number> };
    await batch.processBatch();
    await batch.processBatch();
    fixture.recoverable.add('000');
    for (let pass = 0; pass < 2; pass += 1) await batch.processBatch();
    expect(fixture.recovered).toEqual(['050', '000']);
    await service.onApplicationShutdown();
  });
});
