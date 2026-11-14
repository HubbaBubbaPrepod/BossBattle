import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { DashboardSession } from '../dashboard/dashboard-control-room';
import { CatalogClient } from './catalog-client';
import { CatalogShell } from './catalog-shell';
import type {
  CommunityBossPage,
  CommunityBossView,
} from './community-boss-types';
import styles from './catalog.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export default async function CatalogPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader ? { cookie: cookieHeader } : undefined;
  const [sessionResponse, catalogResponse, mineResponse] = await Promise.all([
    fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
    fetch(`${apiOrigin}/api/v1/community-bosses?limit=24`, {
      cache: 'no-store',
      headers,
    }),
    fetch(`${apiOrigin}/api/v1/community-bosses/mine`, {
      cache: 'no-store',
      headers,
    }),
  ]);
  if (!sessionResponse.ok) redirect('/');
  const session = (await sessionResponse.json()) as DashboardSession;
  const catalog = catalogResponse.ok
    ? ((await catalogResponse.json()) as CatalogResponse)
    : emptyCatalog();
  const mine = mineResponse.ok
    ? ((await mineResponse.json()) as { items: CommunityBossView[] })
    : { items: [] };

  return (
    <CatalogShell session={session}>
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
          initialCatalog={catalog.items}
          initialMine={mine.items}
          initialCursor={catalog.page.nextCursor}
        />
      </section>
    </CatalogShell>
  );
}

type CatalogResponse = CommunityBossPage;

function emptyCatalog(): CatalogResponse {
  return { items: [], page: { nextCursor: null, hasMore: false } };
}
