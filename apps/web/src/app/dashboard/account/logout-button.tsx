'use client';

import { useEffect, useRef, useState } from 'react';
import { logoutBrowserSession } from './logout-session';
import styles from './account.module.css';
import { notifySessionEnded } from '../../session-channel';

export function LogoutButton({ apiOrigin }: Readonly<{ apiOrigin: string }>) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const operation = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      const controller = operation.current;
      operation.current = null;
      controller?.abort();
    },
    [],
  );

  async function logout() {
    if (operation.current !== null) return;
    const controller = new AbortController();
    operation.current = controller;
    setPending(true);
    setMessage('');
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    const result = await logoutBrowserSession({
      apiOrigin,
      storage: () => window.localStorage,
      request: fetch,
      signal: controller.signal,
    });
    window.clearTimeout(timeout);
    if (controller.signal.aborted && operation.current !== controller) return;
    operation.current = null;
    if (result.sessionEnded) notifySessionEnded(result.cacheCleared);
    if (result.sessionEnded && result.cacheCleared) {
      // Full navigation drops this tab's authenticated React state.
      window.location.replace('/');
      return;
    }
    setPending(false);
    setMessage(
      result.sessionEnded
        ? 'Сессия завершена, но браузер не разрешил очистить ссылки OBS. Очистите данные сайта вручную перед передачей компьютера другому человеку.'
        : result.cacheCleared
          ? 'Локальные ссылки OBS удалены. Выход на сервере не подтверждён — проверьте соединение и повторите.'
          : 'Выход не подтверждён, ссылки OBS не удалось очистить. Проверьте соединение и разрешения браузера.',
    );
  }

  return (
    <section
      className={styles.donationIntegration}
      aria-label="Выход из аккаунта"
    >
      <h2>БЕЗОПАСНЫЙ ВЫХОД</h2>
      <p>
        Завершает текущую сессию и удаляет сохранённые ссылки OBS из этого
        браузера. Настройки виджетов сохраняются. Источники в OBS продолжат
        работать; при утечке ссылки отдельно замените ключ виджета. Перед
        передачей компьютера закройте остальные вкладки аккаунта.
      </p>
      <div className={styles.integrationActions}>
        <button type="button" disabled={pending} onClick={() => void logout()}>
          {pending ? 'ВЫХОЖУ...' : 'ВЫЙТИ ИЗ АККАУНТА'}
        </button>
      </div>
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
