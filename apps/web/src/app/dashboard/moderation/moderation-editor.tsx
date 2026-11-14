'use client';

import { useState } from 'react';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../dashboard-control-room';
import section from '../section.module.css';
import styles from './moderation.module.css';
import { TrustedModerators, type TrustedModerator } from './trusted-moderators';

export type FilterSettings = Readonly<{
  version: string;
  document: Readonly<{
    schemaVersion: 1;
    profanityEnabled: boolean;
    removeLinks: boolean;
    replacementWords: readonly string[];
    blockedWords?: readonly string[];
    contentPolicy?: Readonly<{
      enabled: boolean;
      maximumRating: 'E' | 'T' | 'M' | 'A';
      blockedTopics: readonly string[];
      requireTwitchSafe: boolean;
      requireCopyrightSafe: boolean;
    }>;
  }>;
}>;

export function ModerationEditor({
  session,
  apiOrigin,
  initialSettings,
  moderators,
}: Readonly<{
  session: DashboardSession;
  apiOrigin: string;
  initialSettings: FilterSettings;
  moderators: readonly TrustedModerator[];
}>) {
  const [settings, setSettings] = useState(initialSettings);
  const [profanity, setProfanity] = useState(
    initialSettings.document.profanityEnabled,
  );
  const [links, setLinks] = useState(initialSettings.document.removeLinks);
  const [words, setWords] = useState(
    initialSettings.document.replacementWords.join('\n'),
  );
  const [status, setStatus] = useState('');
  const [blockedWords, setBlockedWords] = useState(
    (initialSettings.document.blockedWords ?? []).join('\n'),
  );
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState(
    initialSettings.document.contentPolicy ?? {
      enabled: false,
      maximumRating: 'A' as const,
      blockedTopics: [],
      requireTwitchSafe: false,
      requireCopyrightSafe: false,
    },
  );
  const [topicText, setTopicText] = useState(policy.blockedTopics.join('\n'));

  async function save() {
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch(`${apiOrigin}/api/v1/moderation/filters`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: settings.version,
          document: {
            schemaVersion: 1,
            contentPolicy: {
              ...policy,
              blockedTopics: topicText
                .split('\n')
                .map((topic) => topic.trim())
                .filter(Boolean),
            },
            profanityEnabled: profanity,
            removeLinks: links,
            blockedWords: blockedWords
              .split('\n')
              .map((word) => word.trim())
              .filter(Boolean),
            replacementWords: words
              .split('\n')
              .map((word) => word.trim())
              .filter(Boolean),
          },
        }),
      });
      if (response.status === 409)
        throw new Error(
          'Настройки изменены в другом окне. Обнови страницу перед сохранением.',
        );
      if (!response.ok)
        throw new Error(
          'Не удалось сохранить. Допускается до 200 слов или фраз, каждое до 80 символов.',
        );
      setSettings((await response.json()) as FilterSettings);
      setStatus(
        'Сохранено. Правила применяются к новым публичным сообщениям донатов.',
      );
    } catch (error) {
      setStatus(
        error instanceof Error ? error.message : 'Нет связи с сервером.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={section.shell}>
      <DashboardSidebar session={session} active="moderation" />
      <main className={section.workspace}>
        <header className={section.pageHeader}>
          <span>СТРИМЕРСКАЯ / МОДЕРАЦИЯ</span>
          <h1>Модерация сообщений</h1>
          <p>
            Управляй текстом, который увидят и услышат зрители в оповещениях.
          </p>
        </header>
        <div className={styles.layout}>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label className={styles.toggle}>
              <span>
                <b>Ограничения контента боссов</b>
                <small>
                  Проверять метки перед добавлением босса и запуском. Очередь
                  пропускает запрещённых боссов. Неразмеченные боссы
                  блокируются; текущий бой не прерывается.
                </small>
              </span>
              <input
                type="checkbox"
                checked={policy.enabled}
                onChange={(event) =>
                  setPolicy((current) => ({
                    ...current,
                    enabled: event.target.checked,
                  }))
                }
              />
              <i aria-hidden="true" />
            </label>
            <label className={styles.words}>
              <b>Максимальный рейтинг</b>
              <select
                value={policy.maximumRating}
                onChange={(event) =>
                  setPolicy((current) => ({
                    ...current,
                    maximumRating: event.target.value as 'E' | 'T' | 'M' | 'A',
                  }))
                }
              >
                <option value="E">E — для всех</option>
                <option value="T">T — подростки</option>
                <option value="M">M — зрелая аудитория</option>
                <option value="A">A — только взрослые</option>
              </select>
            </label>
            <label className={styles.words}>
              <b>Запрещённые темы / теги</b>
              <small>
                До 50 тегов по 80 символов. Точное совпадение с меткой автора
                без учёта регистра. Например: кровь, насилие, азартные игры.
              </small>
              <textarea
                rows={5}
                maxLength={4050}
                value={topicText}
                onChange={(event) => setTopicText(event.target.value)}
                aria-label="Запрещённые темы"
              />
            </label>
            <label className={styles.toggle}>
              <span>
                <b>Требовать Twitch Safe</b>
              </span>
              <input
                type="checkbox"
                checked={policy.requireTwitchSafe}
                onChange={(event) =>
                  setPolicy((current) => ({
                    ...current,
                    requireTwitchSafe: event.target.checked,
                  }))
                }
              />
              <i aria-hidden="true" />
            </label>
            <label className={styles.toggle}>
              <span>
                <b>Требовать права на медиа</b>
              </span>
              <input
                type="checkbox"
                checked={policy.requireCopyrightSafe}
                onChange={(event) =>
                  setPolicy((current) => ({
                    ...current,
                    requireCopyrightSafe: event.target.checked,
                  }))
                }
              />
              <i aria-hidden="true" />
            </label>
            <label className={styles.words}>
              <b>Бан-слова и запрещённые фразы</b>
              <small>
                По одному слову или фразе на строку. При совпадении целого слова
                сообщение полностью скрывается в оповещении и не озвучивается.
                Имя донатера, сумма и урон остаются. До 200 записей по 80
                символов.
              </small>
              <textarea
                aria-label="Бан-слова и запрещённые фразы"
                rows={6}
                maxLength={16200}
                value={blockedWords}
                onChange={(event) => setBlockedWords(event.target.value)}
                placeholder={'Запрещённое слово\nЗапрещённая фраза'}
              />
            </label>
            <label className={styles.toggle}>
              <span>
                <b>Фильтр мата</b>
                <small>
                  Заменять слова из базового словаря на ***. Словарь не
                  покрывает все формы и обходы.
                </small>
              </span>
              <input
                type="checkbox"
                checked={profanity}
                onChange={(event) => setProfanity(event.target.checked)}
              />
              <i aria-hidden="true" />
            </label>
            <label className={styles.toggle}>
              <span>
                <b>Удалять ссылки</b>
                <small>
                  Скрывать http/https, www и распространённые доменные ссылки.
                </small>
              </span>
              <input
                type="checkbox"
                checked={links}
                onChange={(event) => setLinks(event.target.checked)}
              />
              <i aria-hidden="true" />
            </label>
            <label className={styles.words}>
              <b>Замена слов и фраз</b>
              <small>
                По одному слову или фразе на строку. Без учёта регистра;
                заменяются целые слова.
              </small>
              <textarea
                aria-label="Слова для замены"
                rows={10}
                maxLength={16200}
                value={words}
                onChange={(event) => setWords(event.target.value)}
                placeholder={'Запрещённое слово\nЗапрещённая фраза'}
              />
            </label>
            <button className={styles.save} disabled={busy} type="submit">
              {busy ? 'Сохраняю…' : 'Сохранить правила'}
            </button>
            {status && (
              <p role="status" className={styles.status}>
                {status}
              </p>
            )}
          </form>
          <aside className={styles.help}>
            <span>КАК РАБОТАЕТ</span>
            <h2>Сначала фильтр, потом эфир</h2>
            <p>
              Фильтрация выполняется на сервере перед отправкой сообщения в OBS.
              Озвучка получает этот же текст.
            </p>
            <p>
              Оригинал остаётся в приватной истории стримера. Фильтры не
              отменяют оплату и урон по боссу.
            </p>
            <p>
              Эти фильтры не анализируют содержание изображений и видео. Список
              бан-слов проверяет буквальные совпадения, а не смысл текста.
              Ограничения боссов используют метки автора, а не распознавание
              содержимого файлов. Проверяй разметку перед использованием; Twitch
              Safe и права на медиа не являются гарантией сервиса.
            </p>
          </aside>
        </div>
        <TrustedModerators
          apiOrigin={apiOrigin}
          accountId={session.streamerId}
          initialItems={moderators}
        />
      </main>
    </div>
  );
}
