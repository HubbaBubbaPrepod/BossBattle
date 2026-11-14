'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { HomeLocale } from '../home/home-copy';
import { searchHelp } from './help-content';
import info from '../info-page.module.css';
import styles from './help.module.css';

export function HelpCenter() {
  const [locale, setLocale] = useState<HomeLocale>('ru');
  const [query, setQuery] = useState('');
  const ru = locale === 'ru';
  const articles = searchHelp(query, locale);
  return (
    <main className={info.page} lang={locale}>
      <header className={info.header}>
        <Link className={info.back} href="/">
          ← BOSS BATTLE
        </Link>
        <div
          className={styles.languages}
          aria-label={ru ? 'Язык помощи' : 'Help language'}
        >
          <button
            type="button"
            aria-pressed={ru}
            onClick={() => setLocale('ru')}
          >
            RU
          </button>
          <button
            type="button"
            aria-pressed={!ru}
            onClick={() => setLocale('en')}
          >
            EN
          </button>
        </div>
        <span className={info.kicker}>
          {ru ? 'СПРАВОЧНИК / БЕЗ ВХОДА' : 'GUIDES / NO SIGN-IN REQUIRED'}
        </span>
        <h1>{ru ? 'ЦЕНТР ПОМОЩИ' : 'HELP CENTER'}</h1>
        <p>
          {ru
            ? 'Настройка Boss Battle и диагностика. Реальные платежи пока отключены; демо не подтверждает работу интеграций на вашем канале.'
            : 'Boss Battle setup and troubleshooting. Real payments are disabled; demos do not prove integration delivery on your channel.'}
        </p>
      </header>
      <section className={styles.content}>
        <label className={styles.search}>
          {ru ? 'Поиск по инструкциям' : 'Search guides'}
          <input
            type="search"
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <nav
          className={styles.index}
          aria-label={ru ? 'Разделы помощи' : 'Help topics'}
        >
          {articles.map((article) => (
            <a key={article.id} href={`#${article.id}`}>
              {article[locale][0]}
            </a>
          ))}
        </nav>
        <p role="status">
          {ru ? 'Найдено разделов' : 'Topics found'}: {articles.length}
        </p>
        {articles.map((article) => (
          <article className={styles.article} id={article.id} key={article.id}>
            <h2>{article[locale][0]}</h2>
            <p>{article[locale][1]}</p>
            <Link href={article.href}>
              {ru ? 'Открыть раздел сервиса →' : 'Open service section →'}
            </Link>
          </article>
        ))}
        {articles.length === 0 ? (
          <p>
            {ru
              ? 'Ничего не найдено. Попробуйте «OBS», «инвайт» или «урон».'
              : 'No matches. Try “OBS”, “invitation” or “damage”.'}
          </p>
        ) : null}
        <aside className={styles.article}>
          <h2>{ru ? 'Контакты поддержки' : 'Support contacts'}</h2>
          <p>
            {ru
              ? 'Публичные контакты поддержки ещё не утверждены владельцем. На этой странице нет формы отправки обращений. Не передавайте секретные ссылки виджетов, пароли или коды инвайтов.'
              : 'Public support contacts have not yet been approved by the owner. This page has no ticket submission form. Never share secret widget URLs, passwords or invitation codes.'}
          </p>
          <Link href="/faq">FAQ →</Link>
          <Link href="/faq/legal">
            {ru
              ? 'Конфиденциальность и правила — проекты →'
              : 'Privacy and rules — Russian drafts →'}
          </Link>
        </aside>
      </section>
    </main>
  );
}
