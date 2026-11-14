import { BossEditor } from '../../catalog/boss-editor';
import { MemberShell } from '../../member-shell';
import { notFound } from 'next/navigation';

export default function BossEditorFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <MemberShell active="catalog" displayName="DESIGN REVIEW">
      <BossEditor />
    </MemberShell>
  );
}
