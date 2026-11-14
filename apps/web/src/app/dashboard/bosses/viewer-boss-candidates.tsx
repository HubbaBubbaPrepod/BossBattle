'use client';

import { useEffect, useState } from 'react';
import styles from './bosses.module.css';

export type ViewerBossCandidateView = Readonly<{
  id: string;
  sourceBattleId: string;
  twitchUserId: string;
  displayName: string;
  selectionRule:
    | 'top_damage'
    | 'killing_blow'
    | 'random_participant'
    | 'random_active_chatter'
    | 'manual';
  score: string;
  status: 'proposed' | 'accepted';
  expiresAt: string;
}>;

const ruleNames: Record<ViewerBossCandidateView['selectionRule'], string> = {
  top_damage: 'Больше всего урона',
  killing_blow: 'Последний удар',
  random_participant: 'Случайный участник',
  random_active_chatter: 'Активный зритель',
  manual: 'Ручной выбор',
};

export function ViewerBossCandidates({
  apiOrigin,
  disabled = false,
}: Readonly<{ apiOrigin: string; disabled?: boolean }>) {
  const [items, setItems] = useState<readonly ViewerBossCandidateView[] | null>(
    null,
  );
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selecting, setSelecting] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    if (selecting !== null) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await fetch(
          `${apiOrigin}/api/v1/battles/viewer-boss/candidates`,
          {
            credentials: 'include',
            cache: 'no-store',
            signal: controller.signal,
          },
        );
        if (!response.ok) throw new Error('Не удалось загрузить кандидатов.');
        const candidates = readViewerBossCandidates(await response.json());
        if (controller.signal.aborted) return;
        setItems(candidates);
        setError('');
      } catch (caught) {
        if (controller.signal.aborted) return;
        setItems(null);
        setError(
          caught instanceof Error
            ? caught.message
            : 'Ошибка загрузки кандидатов.',
        );
      } finally {
        if (!controller.signal.aborted)
          timer = setTimeout(() => void load(), 5000);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [apiOrigin, selecting, refreshKey]);

  async function select(candidate: ViewerBossCandidateView) {
    if (disabled || selecting !== null) return;
    setSelecting(candidate.id);
    setNotice('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/battles/${encodeURIComponent(candidate.sourceBattleId)}/viewer-boss-candidates/${encodeURIComponent(candidate.id)}/select`,
        { method: 'POST', credentials: 'include' },
      );
      if (!response.ok)
        throw new Error(
          response.status === 409
            ? 'Кандидат уже недоступен или режим выключен. Список обновляется.'
            : 'Не удалось выбрать зрителя-босса.',
        );
      setNotice(
        `${candidate.displayName} выбран. Он появится после завершения текущего боя.`,
      );
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : 'Ошибка выбора.');
    } finally {
      setSelecting(null);
      setRefreshKey((value) => value + 1);
    }
  }

  return (
    <section
      className={styles.viewerCandidates}
      aria-label="Кандидаты в зрители-боссы"
    >
      <header>
        <h3>Кто станет боссом?</h3>
        <button
          type="button"
          disabled={selecting !== null}
          onClick={() => setRefreshKey((value) => value + 1)}
        >
          Обновить
        </button>
      </header>
      <p>
        До 30 последних доступных кандидатов. Выберите одного: он заменит босса
        только после смерти текущего. Данные обновляются автоматически.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : items === null ? (
        <p role="status">Загружаю кандидатов…</p>
      ) : null}
      {items?.length === 0 ? (
        <p>
          Пока нет кандидатов. Они появятся после победы над боссом при
          включённом режиме.
        </p>
      ) : null}
      {items?.map((candidate) => (
        <ViewerBossCandidateCard
          key={candidate.id}
          candidate={candidate}
          disabled={disabled || selecting !== null}
          selecting={selecting === candidate.id}
          onSelect={() => void select(candidate)}
        />
      ))}
      <p role="status">{notice}</p>
    </section>
  );
}

export function ViewerBossCandidateCard({
  candidate,
  disabled,
  selecting = false,
  onSelect,
}: Readonly<{
  candidate: ViewerBossCandidateView;
  disabled: boolean;
  selecting?: boolean;
  onSelect: () => void;
}>) {
  return (
    <article
      className={styles.viewerCandidate}
      data-selected={candidate.status === 'accepted'}
    >
      <span className={styles.viewerAvatar} aria-hidden="true">
        {candidate.displayName.slice(0, 1).toUpperCase()}
      </span>
      <div>
        <strong>{candidate.displayName}</strong>
        <small>
          {ruleNames[candidate.selectionRule]} ·{' '}
          {BigInt(candidate.score).toLocaleString('ru-RU')} HP
        </small>
        <small>
          Доступен до{' '}
          <time dateTime={candidate.expiresAt}>
            {new Date(candidate.expiresAt).toLocaleTimeString('ru-RU', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </time>
        </small>
      </div>
      <button
        type="button"
        disabled={disabled || candidate.status === 'accepted'}
        onClick={onSelect}
      >
        {selecting
          ? 'Выбираю…'
          : candidate.status === 'accepted'
            ? 'Ждёт следующего боя'
            : 'Выбрать'}
      </button>
    </article>
  );
}

export function readViewerBossCandidates(
  value: unknown,
): readonly ViewerBossCandidateView[] {
  const input = value as { items?: unknown } | null;
  if (!input || !Array.isArray(input.items) || input.items.length > 30)
    throw new Error('Некорректный список кандидатов.');
  return input.items.map((raw) => {
    const item = raw as ViewerBossCandidateView | null;
    if (
      !item ||
      !/^[0-9a-f-]{36}$/i.test(item.id) ||
      !/^[0-9a-f-]{36}$/i.test(item.sourceBattleId) ||
      typeof item.twitchUserId !== 'string' ||
      typeof item.displayName !== 'string' ||
      typeof item.score !== 'string' ||
      !/^\d{1,30}$/.test(item.score) ||
      !Object.hasOwn(ruleNames, item.selectionRule) ||
      !['proposed', 'accepted'].includes(item.status) ||
      !Number.isFinite(Date.parse(item.expiresAt))
    )
      throw new Error('Некорректный кандидат.');
    return item;
  });
}
