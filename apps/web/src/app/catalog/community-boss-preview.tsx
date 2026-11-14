import { BossBar } from '../overlay/[token]/overlay-client';
import type { Snapshot } from '../overlay/[token]/overlay-state';
import type { CommunityBossView } from './community-boss-types';
import styles from './community-boss-preview.module.css';

export function CommunityBossPreview({
  boss,
  state = 'idle',
  pulse = 0,
}: Readonly<{
  boss: Pick<CommunityBossView, 'id' | 'name' | 'baseMaximumHp' | 'appearance'>;
  state?: 'idle' | 'hit' | 'death';
  pulse?: number;
}>) {
  const battle: NonNullable<Snapshot['battle']> = {
    id: boss.id,
    level: 1,
    status: state === 'death' ? 'defeated' : 'active',
    maximumHp: boss.baseMaximumHp,
    currentHp:
      state === 'death'
        ? '0'
        : state === 'hit'
          ? ((BigInt(boss.baseMaximumHp) * 3n) / 4n).toString()
          : boss.baseMaximumHp,
    version: '0',
    sequence: '0',
    boss: { name: boss.name, appearance: boss.appearance },
  };
  const snapshot: Snapshot = {
    type: 'battle.snapshot.v1',
    schemaVersion: 1,
    overlayKind: 'boss-bar',
    generatedAt: '1970-01-01T00:00:00Z',
    latestSequence: '0',
    leaderboard: null,
    battle,
  };
  return (
    <div
      className={styles.surface}
      role="img"
      aria-label={`Предпросмотр: ${boss.name}`}
    >
      <BossBar
        key={`${state}:${pulse}`}
        embedded
        snapshot={snapshot}
        connection="connected"
        hitPulse={state === 'idle' ? 0 : pulse}
        {...(state === 'idle' ? {} : { effectFrame: { battle, kind: state } })}
      />
    </div>
  );
}
