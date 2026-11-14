import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { helpArticles, searchHelp } from './help-content';
import { HelpCenter } from './help-center';
import { existsSync } from 'node:fs';
import FaqPage from '../faq/page';
import HelpPage from '../faq/help/page';

describe('public help center', () => {
  it('uses the nested FAQ route and does not reserve the help nickname', () => {
    expect(existsSync(new URL('./page.tsx', import.meta.url))).toBe(false);
    expect(existsSync(new URL('../faq/help/page.tsx', import.meta.url))).toBe(
      true,
    );
    expect(renderToStaticMarkup(<HelpPage />)).toContain('ЦЕНТР ПОМОЩИ');
    expect(renderToStaticMarkup(<FaqPage />)).toContain('href="/faq/help"');
    expect(renderToStaticMarkup(<FaqPage />)).not.toContain('href="/help"');
  });
  it('provides unique topics in both existing languages', () => {
    expect(new Set(helpArticles.map((article) => article.id)).size).toBe(
      helpArticles.length,
    );
    for (const article of helpArticles) {
      expect(article.href.startsWith('/')).toBe(true);
      expect(article.ru.every(Boolean)).toBe(true);
      expect(article.en.every(Boolean)).toBe(true);
    }
    expect(searchHelp('', 'ru')).toHaveLength(12);
    expect(searchHelp('', 'en')).toHaveLength(12);
  });
  it('matches words case-insensitively, handles whitespace and requires all terms', () => {
    expect(
      searchHelp('  obs  токен  ', 'ru').map((article) => article.id),
    ).toContain('obs');
    expect(searchHelp('ＨＰ', 'en').map((article) => article.id)).toContain(
      'bosses',
    );
    expect(
      searchHelp('invitation private', 'en').map((article) => article.id),
    ).toContain('start');
    expect(searchHelp('unknown nonexistent', 'ru')).toEqual([]);
    expect(searchHelp('<script>', 'en')).toEqual([]);
  });
  it('renders without API access, declares money disabled and does not fake support submission', () => {
    const html = renderToStaticMarkup(<HelpCenter />);
    expect(html).toContain('ЦЕНТР ПОМОЩИ');
    expect(html).toContain('Реальные платежи пока отключены');
    expect(html).toContain('ещё не утверждены владельцем');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('mailto:');
    expect(html).not.toContain('token=');
  });
});
