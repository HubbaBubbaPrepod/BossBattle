import type { Metadata } from 'next';
import { LegalDocument } from '../legal-document';

export const metadata: Metadata = {
  title: 'Правила использования — проект — Boss Battle',
  robots: { index: false, follow: false },
};

export default function TermsPage() {
  return <LegalDocument document="terms" />;
}
