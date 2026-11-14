import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync } from 'node:fs';
import { legalDocuments, legalRevision } from './legal-content';
import LegalPage, { metadata as indexMetadata } from './page';
import PrivacyPage, { metadata as privacyMetadata } from './privacy/page';
import TermsPage, { metadata as termsMetadata } from './terms/page';
import ContentRulesPage, { metadata as contentMetadata } from './content/page';
import FaqPage from '../page';
import { HelpCenter } from '../../help/help-center';

describe('public legal drafts', () => {
  it('links all documents without reserving privacy, terms or content nicknames', () => {
    const html = renderToStaticMarkup(<LegalPage />);
    for (const [id, document] of Object.entries(legalDocuments)) {
      expect(html).toContain(`href="/faq/legal/${id}"`);
      expect(html).toContain(document.title);
      expect(existsSync(new URL(`../../${id}/page.tsx`, import.meta.url))).toBe(
        false,
      );
      expect(existsSync(new URL(`./${id}/page.tsx`, import.meta.url))).toBe(
        true,
      );
    }
    expect(renderToStaticMarkup(<FaqPage />)).toContain('href="/faq/legal"');
    expect(renderToStaticMarkup(<HelpCenter />)).toContain('href="/faq/legal"');
  });

  it.each([PrivacyPage, TermsPage, ContentRulesPage])(
    'renders public drafts with explicit limits and valid anchors',
    (Page) => {
      const html = renderToStaticMarkup(<Page />);
      expect(html).toContain('НЕ УТВЕРЖДЁН');
      expect(html).toContain(legalRevision);
      expect(html).toContain('Реальные платежи отключены');
      expect(html).toContain('Необходимы реквизиты владельца');
      expect(html).not.toContain('<form');
      expect(html).not.toContain('mailto:');
      expect(html).not.toContain('token=');
      for (const match of html.matchAll(/href="#([^"]+)"/g)) {
        expect(html).toContain(`id="${match[1]}"`);
      }
    },
  );

  it('keeps unapproved drafts out of indexing and documents technical limits honestly', () => {
    for (const metadata of [
      indexMetadata,
      privacyMetadata,
      termsMetadata,
      contentMetadata,
    ]) {
      expect(metadata.robots).toEqual({ index: false, follow: false });
    }
    const html = renderToStaticMarkup(<PrivacyPage />);
    expect(html).toContain(
      'Кнопка выхода в личном кабинете удаляет сохранённые ссылки',
    );
    expect(html).toContain(
      'контакт для запросов доступа, исправления и удаления пока не опубликован',
    );
    expect(html).not.toContain('данные никогда не передаются');
    for (const document of Object.values(legalDocuments)) {
      expect(new Set(document.sections.map(([id]) => id)).size).toBe(
        document.sections.length,
      );
      expect(document.sections.every((section) => section.every(Boolean))).toBe(
        true,
      );
    }
  });
});
