import type { Metadata } from 'next';
import { LegalDocument } from '../legal-document';

export const metadata: Metadata = {
  title: 'Правила контента — проект — Boss Battle',
  robots: { index: false, follow: false },
};

export default function ContentRulesPage() {
  return <LegalDocument document="content" />;
}
