import { notFound } from 'next/navigation';
import { CatalogClient } from '../../catalog/catalog-client';
import { CatalogShell } from '../../catalog/catalog-shell';
import type { CommunityBossView } from '../../catalog/community-boss-types';
import styles from '../../catalog/catalog.module.css';

export default function CatalogFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <CatalogShell
      session={{
        streamerId: '10000000-0000-4000-8000-000000000099',
        displayName: 'ARCHIVE TESTER',
        twitchBroadcasterId: '123456789',
        twitchLogin: 'archive_tester',
        twitchDisplayName: 'ARCHIVE TESTER',
        publicSlug: 'archive-tester',
        accessRole: 'streamer',
        expiresAt: '2099-12-31T23:59:59.000Z',
      }}
    >
      <section className={styles.content}>
        <header className={styles.intro}>
          <div>
            <span className={styles.eyebrow}>
              COMMUNITY ARCHIVE / LIVE INDEX
            </span>
            <h1>КОЛЛЕКЦИЯ БОССОВ</h1>
          </div>
          <p>
            Создавай противников для общей библиотеки. После проверки они
            появятся в архиве и смогут стать основой битв других стримеров.
          </p>
        </header>
        <CatalogClient
          initialCatalog={fixtures}
          initialMine={[]}
          initialCursor={null}
        />
      </section>
    </CatalogShell>
  );
}

const fixtures: CommunityBossView[] = [
  fixture(
    '10000000-0000-4000-8000-000000000001',
    'ПЕПЕЛЬНЫЙ ТИРАН',
    'Страж разрушенного портала. С каждым уровнем его броня становится крепче.',
    '25000',
    2_500,
    'DARKMAGE',
  ),
  fixture(
    '10000000-0000-4000-8000-000000000002',
    'ЧЕРВЬ БЕЗДНЫ',
    'Пожирает свет и появляется только после серии смертельных ударов.',
    '48000',
    1_500,
    'VOIDRUNNER',
  ),
  fixture(
    '10000000-0000-4000-8000-000000000003',
    'КРАСНЫЙ АРХИВАРИУС',
    'Хранитель забытых имён и незавершённых битв.',
    '100000',
    5_000,
    'ARCHIVE TESTER',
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
    status: 'approved',
    moderationNote: null,
    submittedAt: '2026-09-24T07:00:00.000Z',
    reviewedAt: '2026-09-24T08:00:00.000Z',
    publishedAt: '2026-09-24T08:00:00.000Z',
    version: '3',
    createdAt: '2026-09-24T06:00:00.000Z',
    updatedAt: '2026-09-24T08:00:00.000Z',
  };
}
