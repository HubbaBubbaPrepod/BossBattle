import type { Metadata } from 'next';
import Link from 'next/link';
import info from '../../info-page.module.css';
import { legalDocuments, legalRevision } from './legal-content';

export const metadata: Metadata = {
  title: 'Документы — Boss Battle',
  robots: { index: false, follow: false },
};

export default function LegalPage() {
  return (
    <main className={info.page} lang="ru">
      <header className={info.header}>
        <Link className={info.back} href="/">
          ← BOSS BATTLE
        </Link>
        <span className={info.kicker}>
          ПРОЕКТЫ ДОКУМЕНТОВ / {legalRevision}
        </span>
        <h1>Документы</h1>
        <p>
          Конфиденциальность, использование сервиса и контент. Проекты ещё не
          утверждены владельцем; реальные платежи отключены. Реквизиты и
          контакты не выдумываются.
        </p>
      </header>
      <div className={info.grid}>
        {Object.entries(legalDocuments).map(([id, item]) => (
          <article key={id} className={info.card}>
            <span>ПРОЕКТ / НЕ УТВЕРЖДЁН</span>
            <h2>
              <Link href={`/faq/legal/${id}`}>{item.title}</Link>
            </h2>
            <p>{item.summary}</p>
          </article>
        ))}
      </div>
    </main>
  );
}
