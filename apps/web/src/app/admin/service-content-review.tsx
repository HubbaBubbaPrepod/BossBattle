'use client';
import { useState } from 'react';
import { BossBar } from '../overlay/[token]/overlay-client';
import type { Snapshot } from '../overlay/[token]/overlay-state';
import {
  contentDecisionBody,
  type ContentDossier,
  type ContentHistory,
} from './content-review-contract';
import styles from './admin.module.css';

export function ServiceContentReview({
  boss,
  history,
  busy,
  onDecision,
  onMore,
  onReload,
  onClose,
}: {
  boss: ContentDossier;
  history: ContentHistory;
  busy: boolean;
  onDecision: (body: ReturnType<typeof contentDecisionBody>) => void;
  onMore: () => void;
  onReload: () => void;
  onClose: () => void;
}) {
  const [reaction, setReaction] = useState<'idle' | 'hit' | 'death'>('idle');
  const [pulse, setPulse] = useState(0);
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [reason, setReason] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState('');
  const battle: NonNullable<Snapshot['battle']> = {
    id: boss.id,
    level: 1,
    status: reaction === 'death' ? 'defeated' : 'active',
    maximumHp: boss.baseMaximumHp,
    currentHp:
      reaction === 'death'
        ? '0'
        : reaction === 'hit'
          ? ((BigInt(boss.baseMaximumHp) * 3n) / 4n).toString()
          : boss.baseMaximumHp,
    version: '0',
    sequence: '0',
    boss: { name: boss.name, appearance: boss.appearance },
  };
  const snapshot: Snapshot = {
    type: 'battle.snapshot.v1',
    schemaVersion: 1,
    overlayKind: 'boss-bar',
    generatedAt: '1970-01-01T00:00:00Z',
    latestSequence: '0',
    leaderboard: null,
    battle,
  };
  const status = {
    pending: 'На проверке',
    approved: 'Опубликован',
    rejected: 'Отклонён',
    draft: 'Черновик',
  }[boss.status];
  return (
    <section className={styles.contentReview} aria-label="Проверка заявки">
      <header className={styles.reviewHeading}>
        <div>
          <small>
            ЗАЯВКА / ВЕРСИЯ {boss.version} · {status}
          </small>
          <h2>{boss.name}</h2>
          <p>Автор: {boss.authorDisplayName || boss.authorStreamerId}</p>
        </div>
        <button type="button" disabled={busy} onClick={onClose}>
          К очереди
        </button>
      </header>
      <div className={styles.reviewColumns}>
        <div>
          <div className={styles.reviewPreview} aria-label="Предпросмотр босса">
            <BossBar
              snapshot={snapshot}
              connection="connected"
              hitPulse={pulse}
              {...(reaction === 'idle'
                ? {}
                : { effectFrame: { battle, kind: reaction } })}
            />
          </div>
          <div
            className={styles.reviewActions}
            aria-label="Локальная проверка состояний"
          >
            {(['idle', 'hit', 'death'] as const).map((state) => (
              <button
                type="button"
                key={state}
                aria-pressed={reaction === state}
                onClick={() => {
                  setReaction(state);
                  setPulse((value) => value + 1);
                }}
              >
                {{ idle: 'Покой', hit: 'Удар', death: 'Смерть' }[state]}
              </button>
            ))}
          </div>
          <p>
            Только локальный предпросмотр. HP канала и источники OBS не
            изменяются.
          </p>
          <p className={styles.reviewDescription}>
            {boss.description || 'Описание не заполнено.'}
          </p>
          <p>
            Базовое HP: {BigInt(boss.baseMaximumHp).toLocaleString('ru-RU')}
          </p>
          {(['spawn', 'hit', 'death'] as const).map((slot) => {
            const source = boss.appearance.sounds[slot];
            if (
              !source ||
              !/^\/api\/v1\/public\/media\/[0-9a-f-]{36}\.(?:mp3|ogg|wav|webm|m4a)$/i.test(
                source,
              )
            )
              return null;
            return (
              <label key={slot}>
                Звук:{' '}
                {{ spawn: 'появление', hit: 'удар', death: 'смерть' }[slot]}
                <audio
                  controls
                  preload="none"
                  src={`${(process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001').replace(/\/$/, '')}${source}`}
                />
              </label>
            );
          })}
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setError('');
            try {
              const body = contentDecisionBody(
                boss,
                decision,
                reason,
                confirmed,
              );
              setConfirmed(false);
              onDecision(body);
            } catch (error) {
              setError(
                error instanceof Error ? error.message : 'Проверьте решение.',
              );
            }
          }}
        >
          <h3>Решение по версии {boss.version}</h3>
          <fieldset
            disabled={busy || !boss.canModerate || boss.status !== 'pending'}
          >
            <label>
              Решение
              <select
                value={decision}
                onChange={(event) => {
                  setDecision(event.target.value as 'approve' | 'reject');
                  setConfirmed(false);
                }}
              >
                <option value="approve">Опубликовать босса</option>
                <option value="reject">Отклонить заявку</option>
              </select>
            </label>
            <label>
              Причина или комментарий
              <textarea
                maxLength={1000}
                value={reason}
                required={decision === 'reject'}
                onChange={(event) => {
                  setReason(event.target.value);
                  setConfirmed(false);
                }}
              />
            </label>
            <label className={styles.confirmation}>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              Содержание проверено, решение по этой версии подтверждаю
            </label>
            <button type="submit" disabled={!confirmed}>
              {decision === 'approve'
                ? 'Опубликовать босса'
                : 'Отклонить заявку'}
            </button>
          </fieldset>
          <p role="alert">{error}</p>
          <button type="button" disabled={busy} onClick={onReload}>
            Обновить заявку и историю
          </button>
        </form>
      </div>
      <h3>История решений</h3>
      <p>
        Журнал ведётся с момента его включения; прежние решения задним числом не
        добавлялись.
      </p>
      {history.items.length ? (
        <ol className={styles.reviewHistory}>
          {history.items.map((item) => (
            <li key={item.id}>
              <strong>
                {item.decision === 'approve' ? 'Опубликован' : 'Отклонён'} ·
                версия {item.previousVersion} → {item.nextVersion}
              </strong>
              <p>
                {new Date(item.createdAt).toLocaleString('ru-RU', {
                  timeZone: 'UTC',
                })}{' '}
                UTC · сотрудник <code>{item.actorAccountId}</code>
              </p>
              <p>{item.note || 'Без комментария'}</p>
              <details>
                <summary>Название и описание проверенной версии</summary>
                <p>{item.submission.name}</p>
                <p>{item.submission.description || 'Без описания'}</p>
                <p>HP: {item.submission.baseMaximumHp}</p>
              </details>
            </li>
          ))}
        </ol>
      ) : (
        <p>Решений в журнале пока нет.</p>
      )}
      <button
        type="button"
        disabled={busy || !history.nextCursor}
        onClick={onMore}
      >
        Предыдущие 25 решений
      </button>
    </section>
  );
}
