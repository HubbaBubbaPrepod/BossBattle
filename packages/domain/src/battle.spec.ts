import { describe, expect, it } from 'vitest';
import {
  activateBattle,
  applyDamage,
  startBattle,
  startViewerBattle,
} from './battle.js';
import { advanceBossAfterDefeat, type BossProgress } from './boss-progress.js';

describe('battle lifecycle', () => {
  it('keeps a viewer boss independent from custom boss progression', () => {
    const battle = startViewerBattle({
      battleId: 'viewer-battle-1',
      streamerId: 'streamer-1',
      viewerTwitchUserId: '123456',
      maximumHp: 100n,
      startedAt: '2026-10-02T00:00:00.000Z',
    });
    expect(battle).toMatchObject({
      mode: 'viewer_boss',
      bossTemplateId: null,
      viewerTwitchUserId: '123456',
      currentHp: 100n,
    });
    const result = applyDamage(battle, {
      hitId: 'hit-viewer-1',
      sourceEventId: 'event-viewer-1',
      participantId: 'attacker-1',
      source: 'channel_points',
      attemptedDamage: 100n,
      occurredAt: '2026-10-02T00:00:01.000Z',
      appliedAt: '2026-10-02T00:00:01.000Z',
    });
    expect(result.kind).toBe('applied');
    if (result.kind !== 'applied') return;
    expect(result.battle.status).toBe('defeated');
    expect(result.events[1]).toMatchObject({
      type: 'battle.defeated.v1',
      bossTemplateId: null,
    });
    expect(() =>
      advanceBossAfterDefeat(
        {
          bossTemplateId: 'custom-boss',
          currentLevel: 1,
          defeatedCount: 0,
          highestLevelReached: 1,
        },
        result.battle,
      ),
    ).toThrow(/Viewer bosses/);
    expect(() =>
      startViewerBattle({
        battleId: 'bad',
        streamerId: 'streamer-1',
        viewerTwitchUserId: '123456',
        maximumHp: 0n,
        startedAt: '2026-10-02T00:00:00.000Z',
      }),
    ).toThrow(/maximumHp/);
  });
  it('holds damage until a prepared battle is activated', () => {
    const preparing = startBattle({
      battleId: 'battle-preparing',
      streamerId: 'streamer-1',
      bossTemplateId: 'boss-1',
      baseMaximumHp: 100n,
      level: 1,
      progressionPolicy: { kind: 'linear', growthBasisPoints: 0 },
      startedAt: '2026-09-20T03:00:00.000Z',
      activationRequired: true,
    });
    expect(preparing.status).toBe('preparing');
    expect(
      applyDamage(preparing, {
        hitId: 'hit-before-activation',
        sourceEventId: 'event-before-activation',
        participantId: 'viewer-1',
        source: 'follow',
        attemptedDamage: 10n,
        occurredAt: '2026-09-20T03:00:01.000Z',
        appliedAt: '2026-09-20T03:00:01.000Z',
      }).kind,
    ).toBe('ignored_battle_ended');

    const active = activateBattle(preparing, '2026-09-20T03:00:02.000Z');
    expect(active).toMatchObject({ status: 'active', version: 2n });
  });

  it('runs the first vertical battle slice and advances the boss once', () => {
    const initialProgress: BossProgress = {
      bossTemplateId: 'boss-1',
      currentLevel: 1,
      defeatedCount: 0,
      highestLevelReached: 1,
    };

    const battle = startBattle({
      battleId: 'battle-1',
      streamerId: 'streamer-1',
      bossTemplateId: 'boss-1',
      baseMaximumHp: 100n,
      level: initialProgress.currentLevel,
      progressionPolicy: {
        kind: 'linear',
        growthBasisPoints: 2_500,
      },
      startedAt: '2026-09-19T12:00:00.000Z',
    });

    const firstHit = applyDamage(battle, {
      hitId: 'hit-1',
      sourceEventId: 'event-1',
      participantId: 'viewer-1',
      source: 'channel_points',
      attemptedDamage: 40n,
      occurredAt: '2026-09-19T12:00:01.000Z',
      appliedAt: '2026-09-19T12:00:01.100Z',
    });

    expect(firstHit.kind).toBe('applied');
    if (firstHit.kind !== 'applied') {
      throw new Error('Expected the first hit to be applied.');
    }

    expect(firstHit.battle.currentHp).toBe(60n);
    expect(firstHit.hit.effectiveDamage).toBe(40n);
    expect(firstHit.events.map((event) => event.type)).toEqual([
      'battle.hit.v1',
    ]);

    const killingHit = applyDamage(firstHit.battle, {
      hitId: 'hit-2',
      sourceEventId: 'event-2',
      participantId: 'viewer-2',
      source: 'donation',
      attemptedDamage: 75n,
      occurredAt: '2026-09-19T12:00:02.000Z',
      appliedAt: '2026-09-19T12:00:02.100Z',
    });

    expect(killingHit.kind).toBe('applied');
    if (killingHit.kind !== 'applied') {
      throw new Error('Expected the killing hit to be applied.');
    }

    expect(killingHit.battle.status).toBe('defeated');
    expect(killingHit.battle.currentHp).toBe(0n);
    expect(killingHit.hit.effectiveDamage).toBe(60n);
    expect(killingHit.hit.overkillDamage).toBe(15n);
    expect(killingHit.events.map((event) => event.type)).toEqual([
      'battle.hit.v1',
      'battle.defeated.v1',
    ]);

    const advancement = advanceBossAfterDefeat(
      initialProgress,
      killingHit.battle,
    );

    expect(advancement.kind).toBe('advanced');
    expect(advancement.progress.currentLevel).toBe(2);
    expect(advancement.progress.defeatedCount).toBe(1);

    const repeatedAdvancement = advanceBossAfterDefeat(
      advancement.progress,
      killingHit.battle,
      advancement.advancement,
    );

    expect(repeatedAdvancement.kind).toBe('already_advanced');
    expect(repeatedAdvancement.progress.currentLevel).toBe(2);

    const lateHit = applyDamage(killingHit.battle, {
      hitId: 'hit-3',
      sourceEventId: 'event-3',
      participantId: 'viewer-3',
      source: 'follow',
      attemptedDamage: 10n,
      occurredAt: '2026-09-19T12:00:03.000Z',
      appliedAt: '2026-09-19T12:00:03.100Z',
    });

    expect(lateHit.kind).toBe('ignored_battle_ended');
    expect(lateHit.battle.version).toBe(killingHit.battle.version);
  });
});
