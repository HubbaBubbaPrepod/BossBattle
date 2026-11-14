'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { BossSummary } from '../dashboard-control-room';
import styles from './bosses.module.css';
import { ViewerBossCandidates } from './viewer-boss-candidates';

export type ViewerBossSettings = Readonly<{
  enabled: boolean;
  maximumHp: string;
  appearanceTemplateId?: string | null;
  version: string;
}>;

export function ViewerBossControls({
  apiOrigin,
  initialSettings,
  bosses = [],
}: Readonly<{
  apiOrigin: string;
  initialSettings: ViewerBossSettings | null;
  bosses?: readonly BossSummary[];
}>) {
  const [settings, setSettings] = useState(initialSettings);
  const [enabled, setEnabled] = useState(initialSettings?.enabled ?? false);
  const [maximumHp, setMaximumHp] = useState(
    initialSettings?.maximumHp ?? '10000',
  );
  const [busy, setBusy] = useState(false);
  const [appearanceTemplateId, setAppearanceTemplateId] = useState(
    initialSettings?.appearanceTemplateId ?? '',
  );
  const [message, setMessage] = useState('');
  const validHp =
    /^[1-9]\d{0,12}$/.test(maximumHp) &&
    BigInt(maximumHp) <= 1_000_000_000_000n;
  async function save() {
    if (settings === null || !validHp) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/battles/viewer-boss/settings`,
        {
          method: 'PUT',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            enabled,
            maximumHp,
            appearanceTemplateId: appearanceTemplateId || null,
            expectedVersion: settings.version,
          }),
        },
      );
      if (!response.ok)
        throw new Error(
          response.status === 409
            ? 'Настройки изменились в другой вкладке. Обновите страницу.'
            : 'Не удалось сохранить режим зрителя-босса.',
        );
      const saved = (await response.json()) as ViewerBossSettings;
      setSettings(saved);
      setMessage('Сохранено. HP текущего боя не сброшено.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Ошибка сохранения.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className={styles.connectionCard} id="viewer-boss">
      <div className={styles.connectionHead}>
        <span className={styles.connectionIcon} aria-hidden="true">
          <svg viewBox="0 -4 24 28" focusable="false">
            <polygon points="7 9 6 9 6 5 7 5 7 3 8 3 8 2 10 2 10 1 14 1 14 2 16 2 16 3 17 3 17 5 18 5 18 9 17 9 17 11 16 11 16 12 14 12 14 13 10 13 10 12 8 12 8 11 7 11 7 9" />
            <polygon points="22 19 22 22 21 22 21 23 3 23 3 22 2 22 2 19 3 19 3 18 4 18 4 17 5 17 5 16 7 16 7 15 17 15 17 16 19 16 19 17 20 17 20 18 21 18 21 19 22 19" />
            <path d="M8 5H5V4H4V2H3V-3H5V0H6V1H8V2H10V4H8ZM16 5H19V4H20V2H21V-3H19V0H18V1H16V2H14V4H16Z" />
          </svg>
        </span>
        <div>
          <small>03 / VIEWER BOSS</small>
          <h2>Зритель-босс</h2>
        </div>
      </div>
      <p>
        После победы зритель может стать следующим боссом. По умолчанию
        выключено. Отключение отменяет ожидающие назначения, но не прерывает уже
        активного зрителя-босса.
      </p>
      <label className={styles.viewerToggle}>
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy || settings === null}
          onChange={(event) => setEnabled(event.target.checked)}
        />{' '}
        Включить режим зрителя-босса
      </label>
      <div className={styles.viewerHp}>
        <label>
          HP будущего зрителя-босса{' '}
          <input
            aria-label="HP зрителя-босса"
            inputMode="numeric"
            value={maximumHp}
            disabled={busy || settings === null}
            onChange={(event) =>
              setMaximumHp(event.target.value.replace(/\D/g, ''))
            }
          />
        </label>
      </div>
      {!validHp ? (
        <p role="alert">Укажите целое HP от 1 до 1 000 000 000 000.</p>
      ) : null}
      <div className={styles.viewerHp}>
        <label>
          Оформление зрителя-босса
          <select
            value={appearanceTemplateId}
            disabled={busy || settings === null}
            onChange={(event) => setAppearanceTemplateId(event.target.value)}
          >
            <option value="">Аватар зрителя и стандартный HP-бар</option>
            {appearanceTemplateId &&
            !bosses.some(
              (boss) =>
                boss.id === appearanceTemplateId && boss.status === 'enabled',
            ) ? (
              <option value={appearanceTemplateId}>
                Шаблон недоступен — выберите другой
              </option>
            ) : null}
            {bosses
              .filter((boss) => boss.status === 'enabled')
              .map((boss) => (
                <option key={boss.id} value={boss.id}>
                  {boss.name}
                </option>
              ))}
          </select>
        </label>
        <p>
          Из выбранного босса берутся изображения, звуки, положение и
          опубликованный HP-бар. Имя зрителя и HP этого режима сохраняются. Без
          изображения используется аватар зрителя. Оформление обновляется и у
          активного зрителя-босса без сброса его HP. Новое значение HP
          применяется только к следующим боям.
        </p>
        {appearanceTemplateId ? (
          <Link
            href={`/dashboard/bosses/${encodeURIComponent(appearanceTemplateId)}`}
          >
            Редактировать оформление
          </Link>
        ) : null}
      </div>
      <button
        className={styles.primaryButton}
        type="button"
        disabled={busy || settings === null || !validHp}
        onClick={() => void save()}
      >
        {busy ? 'СОХРАНЯЮ…' : 'СОХРАНИТЬ РЕЖИМ'}
      </button>
      {settings === null || message !== '' ? (
        <p role="status">
          {settings === null
            ? 'Настройки недоступны. Обновите страницу после подключения API.'
            : message}
        </p>
      ) : null}
      {settings?.enabled ? (
        <ViewerBossCandidates
          apiOrigin={apiOrigin}
          disabled={busy || !enabled}
        />
      ) : null}
    </article>
  );
}
