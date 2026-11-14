import Link from 'next/link';
import info from '../../info-page.module.css';
import styles from '../../help/help.module.css';
import {
  legalDocuments,
  legalRevision,
  type LegalDocumentId,
} from './legal-content';

export function LegalDocument({
  document,
}: Readonly<{ document: LegalDocumentId }>) {
  const content = legalDocuments[document];
  return (
    <main className={info.page} lang="ru">
      <header className={info.header}>
        <Link className={info.back} href="/faq/legal">
          ← ДОКУМЕНТЫ BOSS BATTLE
        </Link>
        <span className={info.kicker}>
          ПРОЕКТ / НЕ УТВЕРЖДЁН / {legalRevision}
        </span>
        <h1>{content.title}</h1>
        <p>{content.summary}</p>
      </header>
      <div className={styles.content}>
        <aside className={styles.article} aria-label="Статус документа">
          <h2>До публичного запуска</h2>
          <p>
            Документ не является опубликованной офертой или подтверждением
            юридической готовности сервиса. Необходимы реквизиты владельца,
            рабочие контакты и утверждение условий. Реальные платежи отключены.
          </p>
        </aside>
        <nav className={styles.index} aria-label="Содержание документа">
          {content.sections.map(([id, title]) => (
            <a key={id} href={`#${id}`}>
              {title}
            </a>
          ))}
        </nav>
        {content.sections.map(([id, title, text]) => (
          <section key={id} id={id} className={styles.article}>
            <h2>{title}</h2>
            <p>{text}</p>
          </section>
        ))}
        <nav className={styles.index} aria-label="Другие документы">
          {Object.entries(legalDocuments)
            .filter(([id]) => id !== document)
            .map(([id, item]) => (
              <Link key={id} href={`/faq/legal/${id}`}>
                {item.title}
              </Link>
            ))}
          <Link href="/faq/help">Помощь</Link>
        </nav>
      </div>
    </main>
  );
}
