'use client';
import { useCallback, useRef } from 'react';
import { ServiceContentPanel } from '../../admin/service-content';
import styles from '../../admin/admin.module.css';

const id = '10000000-0000-4000-8000-000000000001';
const initial = {
  id,
  authorStreamerId: id,
  authorDisplayName: 'Автор демо-босса',
  name: 'HELL KNIGHT',
  description:
    'Повторная заявка: исправлены описание и оформление. Только демонстрационные данные.',
  baseMaximumHp: '10000',
  version: '5',
  status: 'pending',
  submittedAt: '2026-10-19T00:00:00Z',
  appearance: { accentColor: '#35d998', images: {}, sounds: {} },
  permissions: { canModerate: true },
};
type HistoryRow = {
  id: string;
  bossId: string;
  actorAccountId: string;
  authorAccountId: string;
  previousVersion: string;
  nextVersion: string;
  decision: string;
  note: string | null;
  createdAt: string;
  submission: typeof initial;
};
export function ContentReviewFixture() {
  const state = useRef({
    boss: structuredClone(initial),
    history: [
      {
        id: '20000000-0000-4000-8000-000000000001',
        bossId: id,
        actorAccountId: id,
        authorAccountId: id,
        decision: 'reject',
        previousVersion: '2',
        nextVersion: '3',
        note: 'Уточните описание и проверьте реакцию смерти.',
        createdAt: '2026-10-18T22:00:00Z',
        submission: initial,
      },
    ] as HistoryRow[],
  });
  const load = useCallback(
    async (
      path: string,
      signal: AbortSignal,
      body?: unknown,
      method?: 'POST',
    ) => {
      signal.throwIfAborted();
      if (path === '/api/v1/admin/community-bosses')
        return {
          items:
            state.current.boss.status === 'pending' ? [state.current.boss] : [],
          nextCursor: null,
        };
      if (path === `/api/v1/community-bosses/${id}`)
        return structuredClone(state.current.boss);
      if (path === `/api/v1/admin/community-bosses/${id}/history`)
        return {
          items: structuredClone(state.current.history),
          nextCursor: null,
        };
      if (
        path === `/api/v1/operator/community-bosses/${id}/moderate` &&
        method === 'POST'
      ) {
        const input = body as {
          decision: 'approve' | 'reject';
          expectedVersion: string;
          note?: string;
        };
        if (
          state.current.boss.status !== 'pending' ||
          input.expectedVersion !== state.current.boss.version
        )
          throw new Error('Версия заявки изменилась. Загрузите её заново.');
        if (input.note === 'test-conflict') {
          state.current.boss.version = String(
            BigInt(state.current.boss.version) + 1n,
          );
          throw new Error('Версия заявки изменилась. Загрузите её заново.');
        }
        state.current.history.unshift({
          id: '30000000-0000-4000-8000-000000000001',
          bossId: id,
          actorAccountId: id,
          authorAccountId: id,
          decision: input.decision,
          note: input.note ?? null,
          previousVersion: state.current.boss.version,
          nextVersion: String(BigInt(state.current.boss.version) + 1n),
          createdAt: new Date().toISOString(),
          submission: structuredClone(state.current.boss),
        });
        state.current.boss = {
          ...state.current.boss,
          status: input.decision === 'approve' ? 'approved' : 'rejected',
          version: String(BigInt(state.current.boss.version) + 1n),
          permissions: { canModerate: false },
        };
        return structuredClone(state.current.boss);
      }
      throw new Error('Демо-заявка не найдена.');
    },
    [],
  );
  return (
    <main className={styles.shell}>
      <aside className={styles.sidebar}>
        <h2>BOSS BATTLE</h2>
        <p>Проверка контента</p>
        <p>DEMO — синтетические данные, без БД, сессий и выдачи прав.</p>
      </aside>
      <div className={styles.workspace}>
        <header className={styles.header}>
          <small>СЛУЖЕБНЫЙ КАБИНЕТ / DEMO</small>
          <h1>Проверка библиотеки</h1>
          <p>
            Изменения существуют только на этой вкладке. Причина test-conflict
            имитирует конфликт версии.
          </p>
        </header>
        <ServiceContentPanel load={load} />
      </div>
    </main>
  );
}
