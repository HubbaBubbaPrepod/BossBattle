import type { BattleState } from './battle.js';

export type BossProgress = Readonly<{
  bossTemplateId: string;
  currentLevel: number;
  defeatedCount: number;
  highestLevelReached: number;
}>;

export type BossLevelAdvancement = Readonly<{
  battleId: string;
  bossTemplateId: string;
  previousLevel: number;
  nextLevel: number;
}>;

export type AdvanceBossResult =
  | Readonly<{
      kind: 'advanced';
      progress: BossProgress;
      advancement: BossLevelAdvancement;
    }>
  | Readonly<{
      kind: 'already_advanced';
      progress: BossProgress;
      advancement: BossLevelAdvancement;
    }>;

export function advanceBossAfterDefeat(
  progress: BossProgress,
  battle: BattleState,
  existingAdvancement?: BossLevelAdvancement,
): AdvanceBossResult {
  if (battle.status !== 'defeated') {
    throw new TypeError('Boss level can advance only after a defeated battle.');
  }

  if (battle.mode !== 'custom_boss') {
    throw new TypeError('Viewer bosses do not advance a boss template.');
  }

  if (battle.bossTemplateId !== progress.bossTemplateId) {
    throw new TypeError('Battle and progress belong to different bosses.');
  }

  if (existingAdvancement !== undefined) {
    if (
      existingAdvancement.battleId !== battle.id ||
      existingAdvancement.bossTemplateId !== progress.bossTemplateId
    ) {
      throw new TypeError('Existing advancement belongs to another battle.');
    }

    return {
      kind: 'already_advanced',
      progress,
      advancement: existingAdvancement,
    };
  }

  const nextLevel = progress.currentLevel + 1;
  const advancement: BossLevelAdvancement = {
    battleId: battle.id,
    bossTemplateId: progress.bossTemplateId,
    previousLevel: progress.currentLevel,
    nextLevel,
  };

  return {
    kind: 'advanced',
    progress: {
      ...progress,
      currentLevel: nextLevel,
      defeatedCount: progress.defeatedCount + 1,
      highestLevelReached: Math.max(progress.highestLevelReached, nextLevel),
    },
    advancement,
  };
}
