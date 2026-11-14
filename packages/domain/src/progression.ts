const BASIS_POINTS_SCALE = 10_000n;
const MAXIMUM_LEVEL = 1_000;

type GrowthPolicyBase = {
  roundingStep?: bigint;
  maximumHp?: bigint;
};

export type LinearProgressionPolicy = GrowthPolicyBase & {
  kind: 'linear';
  growthBasisPoints: number;
};

export type ExponentialProgressionPolicy = GrowthPolicyBase & {
  kind: 'exponential';
  growthBasisPoints: number;
};

export type ManualProgressionPolicy = GrowthPolicyBase & {
  kind: 'manual_table';
  maximumHpByLevel: readonly bigint[];
};

export type ProgressionPolicy =
  | LinearProgressionPolicy
  | ExponentialProgressionPolicy
  | ManualProgressionPolicy;

export function calculateMaximumHp(
  baseMaximumHp: bigint,
  level: number,
  policy: ProgressionPolicy,
): bigint {
  assertPositive(baseMaximumHp, 'baseMaximumHp');
  assertLevel(level);
  assertOptionalPositive(policy.roundingStep, 'roundingStep');
  assertOptionalPositive(policy.maximumHp, 'maximumHp');

  const rawMaximumHp = calculateRawMaximumHp(baseMaximumHp, level, policy);
  const roundedMaximumHp = roundUp(rawMaximumHp, policy.roundingStep ?? 1n);

  return policy.maximumHp === undefined
    ? roundedMaximumHp
    : minimum(roundedMaximumHp, policy.maximumHp);
}

function calculateRawMaximumHp(
  baseMaximumHp: bigint,
  level: number,
  policy: ProgressionPolicy,
): bigint {
  switch (policy.kind) {
    case 'linear': {
      const growthBasisPoints = validateGrowthBasisPoints(
        policy.growthBasisPoints,
      );
      const multiplier =
        BASIS_POINTS_SCALE + growthBasisPoints * BigInt(level - 1);

      return divideRoundingUp(baseMaximumHp * multiplier, BASIS_POINTS_SCALE);
    }

    case 'exponential': {
      const growthBasisPoints = validateGrowthBasisPoints(
        policy.growthBasisPoints,
      );
      let maximumHp = baseMaximumHp;

      for (let currentLevel = 2; currentLevel <= level; currentLevel += 1) {
        maximumHp = divideRoundingUp(
          maximumHp * (BASIS_POINTS_SCALE + growthBasisPoints),
          BASIS_POINTS_SCALE,
        );

        if (policy.maximumHp !== undefined && maximumHp >= policy.maximumHp) {
          return policy.maximumHp;
        }
      }

      return maximumHp;
    }

    case 'manual_table': {
      const configuredMaximumHp =
        policy.maximumHpByLevel[level - 1] ?? policy.maximumHpByLevel.at(-1);
      if (configuredMaximumHp === undefined) {
        throw new RangeError('maximumHpByLevel must not be empty.');
      }

      assertPositive(configuredMaximumHp, 'maximumHpByLevel value');
      return configuredMaximumHp;
    }

    default:
      return assertNever(policy);
  }
}

function validateGrowthBasisPoints(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      'growthBasisPoints must be a non-negative safe integer.',
    );
  }

  return BigInt(value);
}

function assertLevel(level: number): void {
  if (!Number.isSafeInteger(level) || level < 1 || level > MAXIMUM_LEVEL) {
    throw new RangeError(
      `level must be an integer between 1 and ${MAXIMUM_LEVEL}.`,
    );
  }
}

function assertPositive(value: bigint, name: string): void {
  if (value <= 0n) {
    throw new RangeError(`${name} must be positive.`);
  }
}

function assertOptionalPositive(value: bigint | undefined, name: string): void {
  if (value !== undefined) {
    assertPositive(value, name);
  }
}

function divideRoundingUp(dividend: bigint, divisor: bigint): bigint {
  return (dividend + divisor - 1n) / divisor;
}

function roundUp(value: bigint, step: bigint): bigint {
  return divideRoundingUp(value, step) * step;
}

function minimum(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}

function assertNever(value: never): never {
  throw new TypeError(`Unsupported progression policy: ${String(value)}.`);
}
