import { notFound } from 'next/navigation';
import { CommunityBossDetail } from '../../catalog/[id]/community-boss-detail';
import type { CommunityBossDetailView } from '../../catalog/community-boss-types';
import { MemberShell } from '../../member-shell';

export default function CommunityBossDetailFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <MemberShell active="catalog" displayName="ARCHIVE TESTER" showOperator>
      <CommunityBossDetail initialBoss={fixture} />
    </MemberShell>
  );
}

const fixture: CommunityBossDetailView = {
  id: '10000000-0000-4000-8000-000000000010',
  authorStreamerId: '10000000-0000-4000-8000-000000000001',
  authorDisplayName: 'ARCHIVE TESTER',
  name: 'ПЕПЕЛЬНЫЙ ТИРАН',
  description:
    'Страж разрушенного портала. С каждым уровнем его броня становится крепче, а пламя — яростнее.',
  baseMaximumHp: '25000',
  progressionPolicy: {
    kind: 'linear',
    growthBasisPoints: 2500,
    roundingStep: '100',
    maximumHp: '500000',
  },
  appearance: { accentColor: '#ff3b20', images: {}, sounds: {} },
  status: 'rejected',
  moderationNote:
    'Уточни, чем этот босс отличается от других хранителей портала.',
  submittedAt: '2026-09-24T07:00:00.000Z',
  reviewedAt: '2026-09-24T08:00:00.000Z',
  publishedAt: null,
  version: '4',
  createdAt: '2026-09-24T06:00:00.000Z',
  updatedAt: '2026-09-24T08:00:00.000Z',
  permissions: { canEdit: true, canModerate: false, canImport: false },
};
