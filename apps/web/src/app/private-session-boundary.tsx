'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { observePrivateSessionEnd } from './session-channel';
import styles from './info-page.module.css';

// Attach only to authenticated page shells, never public/OBS routes.
export function PrivateSessionBoundary({
  children,
}: Readonly<{ children: ReactNode }>) {
  const [ended, setEnded] = useState<boolean | null>(null);
  useEffect(() => {
    const end = (cacheCleared: boolean) => {
      setEnded(cacheCleared);
      if (cacheCleared) window.location.replace('/');
    };
    return observePrivateSessionEnd(end, window);
  }, []);

  if (ended === null) return children;
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>ОБНОВЛЯЕМ КАБИНЕТ</h1>
        <p role="status">
          {ended
            ? 'Приватный интерфейс закрыт. Проверяем актуальную сессию на главной.'
            : 'Браузер не разрешил очистить сохранённые ссылки OBS. Очистите данные сайта вручную перед передачей компьютера другому человеку. Приватный интерфейс закрыт.'}
        </p>
        <Link className={styles.back} href="/">
          НА ГЛАВНУЮ
        </Link>
      </header>
    </main>
  );
}
