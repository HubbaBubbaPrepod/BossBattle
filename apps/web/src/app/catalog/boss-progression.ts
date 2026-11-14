import type { CommunityBossView } from './community-boss-types';

export type BossProgressionKind = 'linear' | 'exponential' | 'manual_table';
export type BossProgressionPolicy = CommunityBossView['progressionPolicy'];

export function buildBossProgression(input: {
  kind: BossProgressionKind;
  growthPercent: string;
  manualMaximumHp: string;
  roundingStep: string;
  maximumHp: string;
}): BossProgressionPolicy {
  const roundingStep = optionalPositiveDecimal(
    input.roundingStep,
    'Шаг округления',
  );
  const maximumHp = optionalPositiveDecimal(input.maximumHp, 'Предел HP');
  const common = {
    ...(roundingStep === undefined ? {} : { roundingStep }),
    ...(maximumHp === undefined ? {} : { maximumHp }),
  };
  if (input.kind === 'manual_table') {
    const values = input.manualMaximumHp.trim().split(/[\s,;]+/);
    if (values.length === 0 || values.length > 1000 || values[0] === '') {
      throw new Error('Укажите от 1 до 1000 значений HP по уровням.');
    }
    return {
      ...common,
      kind: 'manual_table',
      maximumHpByLevel: values.map((value) =>
        positiveDecimal(value, 'HP уровня'),
      ),
    };
  }
  const percent = Number(input.growthPercent);
  if (
    input.growthPercent.trim() === '' ||
    !Number.isFinite(percent) ||
    percent < 0 ||
    percent > 1000
  ) {
    throw new Error('Рост HP должен быть от 0 до 1000%.');
  }
  return {
    ...common,
    kind: input.kind,
    growthBasisPoints: Math.round(percent * 100),
  };
}

export function previewBossMaximumHp(
  baseMaximumHp: string,
  level: number,
  policy: BossProgressionPolicy,
): bigint | null {
  if (!/^\d+$/.test(baseMaximumHp) || !Number.isInteger(level) || level < 1) {
    return null;
  }
  const base = BigInt(baseMaximumHp);
  if (base < 1n) return null;
  let hp: bigint;
  if (policy.kind === 'manual_table') {
    const value =
      policy.maximumHpByLevel[level - 1] ?? policy.maximumHpByLevel.at(-1);
    if (value === undefined) return null;
    hp = BigInt(value);
  } else {
    const growth = BigInt(policy.growthBasisPoints);
    hp = base;
    if (policy.kind === 'linear') {
      hp = divideUp(base * (10_000n + growth * BigInt(level - 1)), 10_000n);
    } else {
      for (let current = 2; current <= level; current += 1) {
        hp = divideUp(hp * (10_000n + growth), 10_000n);
      }
    }
  }
  const step = BigInt(policy.roundingStep ?? '1');
  hp = divideUp(hp, step) * step;
  const cap = policy.maximumHp === undefined ? null : BigInt(policy.maximumHp);
  return cap !== null && hp > cap ? cap : hp;
}

function optionalPositiveDecimal(
  value: string,
  label: string,
): string | undefined {
  return value.trim() === '' ? undefined : positiveDecimal(value.trim(), label);
}

function positiveDecimal(value: string, label: string): string {
  if (!/^\d+$/.test(value) || BigInt(value) < 1n) {
    throw new Error(`${label}: укажите положительное целое число.`);
  }
  return value;
}

function divideUp(value: bigint, divisor: bigint): bigint {
  return (value + divisor - 1n) / divisor;
}
