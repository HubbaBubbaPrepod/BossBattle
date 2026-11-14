'use client';

import { useState } from 'react';
import Link from 'next/link';
import type {
  CommunityBossPage,
  CommunityBossView,
} from '../../catalog/community-boss-types';
import styles from './moderation.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export function ModerationQueue({
  initialItems,
  initialCursor,
}: Readonly<{
  initialItems: CommunityBossView[];
  initialCursor: string | null;
}>) {
  const [items, setItems] = useState(initialItems);
  const [cursor, setCursor] = useState(initialCursor);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(
    boss: CommunityBossView,
    decision: 'approve' | 'reject',
  ) {
    const note = notes[boss.id]?.trim() ?? '';
    if (decision === 'reject' && !note) {
      setError('Для возврата на доработку напиши конкретное замечание.');
      return;
    }
    setBusyId(boss.id);
    setError(null);
    try {
      await api(`/api/v1/operator/community-bosses/${boss.id}/moderate`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          expectedVersion: boss.version,
          ...(note ? { note } : {}),
        }),
      });
      setItems((current) => current.filter((item) => item.id !== boss.id));
      setNotes((current) => {
        const next = { ...current };
        delete next[boss.id];
        return next;
      });
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusyId(null);
    }
  }

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    setError(null);
    try {
      const result = await api<CommunityBossPage>(
        `/api/v1/operator/community-bosses?limit=20&cursor=${encodeURIComponent(cursor)}`,
      );
      setItems((current) => [...current, ...result.items]);
      setCursor(result.page.nextCursor);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section className={styles.content}>
      <header className={styles.intro}>
        <div>
          <span>ARCHIVE CONTROL / REVIEW CHANNEL</span>
          <h1>МОДЕРАЦИЯ БОССОВ</h1>
        </div>
        <p>
          Проверяй имя, описание и прогрессию. Одобрение публикует босса в общей
          коллекции, возврат снова открывает автору редактирование.
        </p>
      </header>

      <div className={styles.queueHeader}>
        <span>ВХОДЯЩИЕ ДОСЬЕ</span>
        <b>{items.length.toString().padStart(2, '0')}</b>
      </div>
      {error ? <p className={styles.error}>{error}</p> : null}

      {items.length === 0 ? (
        <div className={styles.empty}>
          <i className="hn hn-fire-solid" />
          <h2>ОЧЕРЕДЬ ПУСТА</h2>
          <p>Все присланные досье уже получили решение.</p>
        </div>
      ) : (
        <div className={styles.queue}>
          {items.map((boss, index) => (
            <article className={styles.case} key={boss.id}>
              <div className={styles.caseNumber}>
                <span>CASE</span>
                <b>{(index + 1).toString().padStart(2, '0')}</b>
                <i className="hn hn-bolt-solid" />
              </div>
              <div className={styles.caseBody}>
                <header>
                  <div>
                    <span>АВТОР / {boss.authorDisplayName}</span>
                    <h2>{boss.name}</h2>
                  </div>
                  <Link href={`/catalog/${boss.id}`}>ОТКРЫТЬ ДОСЬЕ →</Link>
                </header>
                <p>{boss.description || 'Описание не заполнено.'}</p>
                <dl>
                  <div>
                    <dt>БАЗОВОЕ HP</dt>
                    <dd>{formatNumber(boss.baseMaximumHp)}</dd>
                  </div>
                  <div>
                    <dt>ПРОГРЕССИЯ</dt>
                    <dd>{growthLabel(boss.progressionPolicy)}</dd>
                  </div>
                  <div>
                    <dt>ВЕРСИЯ</dt>
                    <dd>#{boss.version}</dd>
                  </div>
                </dl>
                <label>
                  <span>ЗАМЕЧАНИЕ АВТОРУ / ОБЯЗАТЕЛЬНО ПРИ ВОЗВРАТЕ</span>
                  <textarea
                    aria-label={`Замечание для ${boss.name}`}
                    maxLength={1000}
                    rows={3}
                    value={notes[boss.id] ?? ''}
                    onChange={(event) =>
                      setNotes((current) => ({
                        ...current,
                        [boss.id]: event.target.value,
                      }))
                    }
                  />
                </label>
                <div className={styles.actions}>
                  <button
                    className={styles.reject}
                    disabled={busyId !== null}
                    onClick={() => decide(boss, 'reject')}
                  >
                    ВЕРНУТЬ НА ДОРАБОТКУ
                  </button>
                  <button
                    className={styles.approve}
                    disabled={busyId !== null}
                    onClick={() => decide(boss, 'approve')}
                  >
                    {busyId === boss.id ? 'СОХРАНЯЕМ…' : 'ОДОБРИТЬ В АРХИВ'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {cursor ? (
        <button
          className={styles.loadMore}
          disabled={loadingMore}
          onClick={loadMore}
        >
          {loadingMore ? 'СЧИТЫВАЕМ КАНАЛ…' : 'ПОКАЗАТЬ СЛЕДУЮЩИЕ ДОСЬЕ'}
        </button>
      ) : null}
    </section>
  );
}

async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiOrigin}${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new Error(problem?.message ?? 'Архив не принял решение.');
  }
  return response.json() as Promise<T>;
}

function growthLabel(policy: CommunityBossView['progressionPolicy']): string {
  if (policy.kind === 'manual_table') {
    return `${policy.maximumHpByLevel.length} УРОВНЕЙ`;
  }
  const prefix = policy.kind === 'exponential' ? 'EXP ' : '+';
  return `${prefix}${policy.growthBasisPoints / 100}%`;
}

function formatNumber(value: string): string {
  const number = Number(value);
  return Number.isSafeInteger(number)
    ? new Intl.NumberFormat('ru-RU').format(number)
    : value;
}

function message(reason: unknown): string {
  return reason instanceof Error ? reason.message : 'Архив не принял решение.';
}
