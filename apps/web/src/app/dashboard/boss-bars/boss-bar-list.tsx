'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { defaultBossBarDocument } from '../../default-boss-bar';
import styles from './editor.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

type Template = Readonly<{
  id: string;
  name: string;
  draftRevision: number;
  publishedRevision: number | null;
  status: string;
}>;

export function BossBarList() {
  const [items, setItems] = useState<readonly Template[]>([]);
  const [error, setError] = useState<string>();
  const router = useRouter();

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${apiOrigin}/api/v1/boss-bar-templates`, {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return (await response.json()) as { items: Template[] };
      })
      .then((result) => setItems(result.items))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(String(reason));
      });
    return () => controller.abort();
  }, []);

  const create = async () => {
    setError(undefined);
    const response = await fetch(`${apiOrigin}/api/v1/boss-bar-templates`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: `Boss bar ${items.length + 1}`,
        sourcePresetId: 'minimal-horizontal-v1',
        document: defaultBossBarDocument,
      }),
    });
    if (!response.ok) {
      setError(`Не удалось создать шаблон: ${response.status}`);
      return;
    }
    const template = (await response.json()) as Template;
    router.push(`/dashboard/boss-bars/${template.id}`);
  };

  return (
    <main className={styles.dashboard}>
      <header className={styles.pageHeader}>
        <div>
          <span className={styles.eyebrow}>BOSS BATTLE</span>
          <h1>Boss bar templates</h1>
        </div>
        <button className={styles.primaryButton} onClick={() => void create()}>
          Создать шаблон
        </button>
      </header>
      {error === undefined ? null : <p className={styles.error}>{error}</p>}
      <section className={styles.templateGrid}>
        {items.map((item) => (
          <Link
            className={styles.templateCard}
            href={`/dashboard/boss-bars/${item.id}`}
            key={item.id}
          >
            <strong>{item.name}</strong>
            <span>Draft {item.draftRevision}</span>
            <span>
              {item.publishedRevision === null
                ? 'Не опубликован'
                : `Published ${item.publishedRevision}`}
            </span>
          </Link>
        ))}
      </section>
    </main>
  );
}
