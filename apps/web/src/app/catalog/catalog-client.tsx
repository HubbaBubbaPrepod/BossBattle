'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { CommunityBossPreview } from './community-boss-preview';
import type {
  CommunityBossPage,
  CommunityBossView,
} from './community-boss-types';
import styles from './catalog.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export function CatalogClient({
  initialCatalog,
  initialMine,
  initialCursor,
}: Readonly<{
  initialCatalog: CommunityBossView[];
  initialMine: CommunityBossView[];
  initialCursor: string | null;
}>) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [mine] = useState(initialMine);
  const [cursor, setCursor] = useState(initialCursor);
  const [search, setSearch] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const query = search.trim();
      const result = await requestCatalog(query);
      setCatalog(result.items);
      setCursor(result.page.nextCursor);
      setActiveSearch(query);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    if (!cursor) return;
    setBusy(true);
    setError(null);
    try {
      const result = await requestCatalog(activeSearch, cursor);
      setCatalog((current) => [...current, ...result.items]);
      setCursor(result.page.nextCursor);
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.workspace}>
      <aside className={styles.forge}>
        <div className={styles.panelHeading}>
          <span>ТВОИ ДОСЬЕ</span>
          <Link className={styles.createLink} href="/catalog/new">
            + СОЗДАТЬ
          </Link>
        </div>

        <p className={styles.forgeHint}>
          Новый босс открывается в полном редакторе: образ, состояния, звуки, HP
          и прогрессия. Этот же редактор используется для личных боссов
          стримера.
        </p>

        <div className={styles.ownedList}>
          {mine.length === 0 ? (
            <p className={styles.emptyOwned}>
              У тебя ещё нет досье. Создай первого босса для сообщества.
            </p>
          ) : (
            mine.map((boss) => (
              <Link
                className={styles.ownedBossLink}
                href={`/catalog/${boss.id}`}
                key={boss.id}
              >
                <OwnedBoss boss={boss} />
              </Link>
            ))
          )}
        </div>
      </aside>

      <section className={styles.archive}>
        <form className={styles.searchBar} onSubmit={runSearch}>
          <i className="hn hn-search" />
          <input
            aria-label="Поиск по коллекции"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ПОИСК ПО ИМЕНИ ИЛИ ОПИСАНИЮ"
            maxLength={80}
          />
          <button disabled={busy}>НАЙТИ</button>
        </form>

        {error ? <p className={styles.error}>{error}</p> : null}

        <div className={styles.archiveHeader}>
          <span>ОДОБРЕННЫЕ ЭКЗЕМПЛЯРЫ</span>
          <b>{catalog.length.toString().padStart(2, '0')}</b>
        </div>
        {catalog.length === 0 ? (
          <div className={styles.emptyArchive}>
            <i className="hn hn-fire-solid" />
            <h2>АРХИВ ПОКА ПУСТ</h2>
            <p>
              {activeSearch
                ? 'По этому сигналу боссы не найдены. Измени запрос.'
                : 'Первый одобренный босс займёт это место.'}
            </p>
          </div>
        ) : (
          <div className={styles.catalogGrid}>
            {catalog.map((boss, index) => (
              <Link
                className={styles.catalogBossLink}
                href={`/catalog/${boss.id}`}
                key={boss.id}
              >
                <CatalogBoss boss={boss} index={index} />
              </Link>
            ))}
          </div>
        )}
        {cursor ? (
          <button
            className={styles.loadMore}
            disabled={busy}
            onClick={loadMore}
          >
            {busy ? 'СЧИТЫВАЕМ…' : 'ПОКАЗАТЬ ЕЩЁ'}
          </button>
        ) : null}
      </section>
    </div>
  );
}

function OwnedBoss({ boss }: Readonly<{ boss: CommunityBossView }>) {
  const labels = {
    draft: 'ЧЕРНОВИК',
    pending: 'НА ПРОВЕРКЕ',
    approved: 'В АРХИВЕ',
    rejected: 'НУЖНЫ ПРАВКИ',
  } as const;
  return (
    <article className={styles.ownedBoss} data-status={boss.status}>
      <div>
        <strong>{boss.name}</strong>
        <span>{formatNumber(boss.baseMaximumHp)} HP</span>
      </div>
      <b>{labels[boss.status]}</b>
      {boss.moderationNote ? <p>{boss.moderationNote}</p> : null}
    </article>
  );
}

function CatalogBoss({
  boss,
  index,
}: Readonly<{ boss: CommunityBossView; index: number }>) {
  return (
    <article className={styles.catalogBoss}>
      <div className={styles.specimenTop}>
        <span>SPECIMEN / {(index + 1).toString().padStart(2, '0')}</span>
        <i className="hn hn-fire-solid" />
      </div>
      <div className={styles.bossPreview}>
        <CommunityBossPreview boss={boss} />
      </div>
      <h2>{boss.name}</h2>
      <p>{boss.description || 'Описание будет раскрыто в бою.'}</p>
      <dl>
        <div>
          <dt>HP / LVL 1</dt>
          <dd>{formatNumber(boss.baseMaximumHp)}</dd>
        </div>
        <div>
          <dt>РОСТ</dt>
          <dd>{growthLabel(boss.progressionPolicy)}</dd>
        </div>
      </dl>
      <footer>
        <span>АВТОР</span>
        <b>{boss.authorDisplayName}</b>
      </footer>
    </article>
  );
}

async function requestCatalog(search: string, cursor?: string) {
  const query = new URLSearchParams({ limit: '24' });
  if (search) query.set('search', search);
  if (cursor) query.set('cursor', cursor);
  return api<CommunityBossPage>(`/api/v1/community-bosses?${query.toString()}`);
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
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
    throw new Error(problem?.message ?? 'Архив не принял запрос.');
  }
  return response.json() as Promise<T>;
}

function growthLabel(policy: CommunityBossView['progressionPolicy']): string {
  if (policy.kind === 'manual_table') return 'ТАБЛИЦА';
  const prefix = policy.kind === 'exponential' ? 'EXP ' : '+';
  return `${prefix}${formatNumber(String(policy.growthBasisPoints / 100))}%`;
}

function formatNumber(value: string): string {
  const number = Number(value);
  return Number.isSafeInteger(number)
    ? new Intl.NumberFormat('ru-RU').format(number)
    : value;
}

function message(reason: unknown): string {
  return reason instanceof Error ? reason.message : 'Архив не принял запрос.';
}
