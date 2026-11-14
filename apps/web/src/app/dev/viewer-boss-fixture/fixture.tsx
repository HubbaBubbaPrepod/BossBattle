'use client';
import { useState } from 'react';
import { DashboardSidebar } from '../../dashboard/dashboard-control-room';
import {
  ViewerBossCandidateCard,
  type ViewerBossCandidateView,
} from '../../dashboard/bosses/viewer-boss-candidates';
import dashboardStyles from '../../dashboard/dashboard.module.css';
import styles from '../../dashboard/bosses/bosses.module.css';

const candidates: readonly ViewerBossCandidateView[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    sourceBattleId: '20000000-0000-4000-8000-000000000001',
    twitchUserId: '12345',
    displayName: 'Viewer Hero',
    selectionRule: 'top_damage',
    score: '12600',
    status: 'proposed',
    expiresAt: '2099-12-31T23:59:59Z',
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    sourceBattleId: '20000000-0000-4000-8000-000000000001',
    twitchUserId: '54321',
    displayName: 'Последний удар',
    selectionRule: 'killing_blow',
    score: '3200',
    status: 'proposed',
    expiresAt: '2099-12-31T23:59:59Z',
  },
];

export function ViewerBossSelectionFixture() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <main className={dashboardStyles.shell}>
      <DashboardSidebar
        active="bosses"
        session={{
          streamerId: '10000000-0000-4000-8000-000000000099',
          displayName: 'DESIGN REVIEW',
          twitchBroadcasterId: '123456789',
          twitchLogin: 'design-review',
          twitchDisplayName: 'DESIGN REVIEW',
          publicSlug: 'design-review',
          accessRole: 'streamer',
          expiresAt: '2099-12-31T23:59:59Z',
        }}
      />
      <section className={styles.workspace}>
        <h1>Зритель-босс</h1>
        <p>
          Тест карточек. Выбор здесь не изменяет настоящий канал и не обращается
          к API.
        </p>
        <article className={styles.connectionCard} style={{ maxWidth: 620 }}>
          <h2>Кто станет следующим боссом?</h2>
          <p>Выбранный зритель ждёт завершения текущего боя.</p>
          <div className={styles.viewerCandidates}>
            {candidates.map((candidate) => (
              <ViewerBossCandidateCard
                key={candidate.id}
                candidate={{
                  ...candidate,
                  status: selected === candidate.id ? 'accepted' : 'proposed',
                }}
                disabled={false}
                onSelect={() => setSelected(candidate.id)}
              />
            ))}
          </div>
          <p role="status">
            {selected
              ? 'Кандидат выбран. Текущий бой не прерывается.'
              : 'Выберите кандидата.'}
          </p>
        </article>
      </section>
    </main>
  );
}
