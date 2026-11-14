import { notFound } from 'next/navigation';
import type { CommunityBossView } from '../../catalog/community-boss-types';
import { MemberShell } from '../../member-shell';
import { ModerationQueue } from '../../operator/community-bosses/moderation-queue';

export default function ModerationFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <MemberShell active="operator" displayName="OPS-01" showOperator>
      <ModerationQueue initialItems={fixtures} initialCursor={null} />
    </MemberShell>
  );
}

const fixtures: CommunityBossView[] = [
  fixture(
    '10000000-0000-4000-8000-000000000010',
    'ПЕПЕЛЬНЫЙ ТИРАН',
    'Страж разрушенного портала. Броня растёт вместе с уровнем.',
    '25000',
    2500,
    'DARKMAGE',
  ),
  fixture(
    '10000000-0000-4000-8000-000000000011',
    'ЧЕРВЬ БЕЗДНЫ',
    'Пожирает свет и появляется после серии смертельных ударов.',
    '48000',
    1500,
    'VOIDRUNNER',
  ),
];

function fixture(
  id: string,
  name: string,
  description: string,
  baseMaximumHp: string,
  growthBasisPoints: number,
  authorDisplayName: string,
): CommunityBossView {
  return {
    id,
    authorStreamerId: '10000000-0000-4000-8000-000000000099',
    authorDisplayName,
    name,
    description,
    baseMaximumHp,
    progressionPolicy: { kind: 'linear', growthBasisPoints },
    appearance: { accentColor: '#ff3b20', images: {}, sounds: {} },
    status: 'pending',
    moderationNote: null,
    submittedAt: '2026-09-24T09:00:00.000Z',
    reviewedAt: null,
    publishedAt: null,
    version: '2',
    createdAt: '2026-09-24T08:00:00.000Z',
    updatedAt: '2026-09-24T09:00:00.000Z',
  };
}
