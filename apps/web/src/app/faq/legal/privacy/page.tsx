import type { Metadata } from 'next';
import { LegalDocument } from '../legal-document';

export const metadata: Metadata = {
  title: 'Политика конфиденциальности — проект — Boss Battle',
  robots: { index: false, follow: false },
};

export default function PrivacyPage() {
  return <LegalDocument document="privacy" />;
}
