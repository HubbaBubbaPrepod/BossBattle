import { describe, expect, it } from 'vitest';
import { calculateMaximumHp } from './progression.js';

describe('calculateMaximumHp', () => {
  it('calculates linear progression and rounds up to the configured step', () => {
    expect(
      calculateMaximumHp(10_000n, 3, {
        kind: 'linear',
        growthBasisPoints: 2_500,
        roundingStep: 100n,
      }),
    ).toBe(15_000n);
  });

  it('compounds exponential growth deterministically', () => {
    expect(
      calculateMaximumHp(100n, 3, {
        kind: 'exponential',
        growthBasisPoints: 2_500,
      }),
    ).toBe(157n);
  });

  it('uses a manual level table', () => {
    expect(
      calculateMaximumHp(100n, 3, {
        kind: 'manual_table',
        maximumHpByLevel: [100n, 250n, 600n],
      }),
    ).toBe(600n);
  });

  it('reuses the last configured HP after a manual table ends', () => {
    const policy = {
      kind: 'manual_table' as const,
      maximumHpByLevel: [100n, 250n],
    };
    expect(calculateMaximumHp(100n, 2, policy)).toBe(250n);
    expect(calculateMaximumHp(100n, 3, policy)).toBe(250n);
    expect(calculateMaximumHp(100n, 1000, policy)).toBe(250n);
    expect(() =>
      calculateMaximumHp(100n, 1, {
        kind: 'manual_table',
        maximumHpByLevel: [],
      }),
    ).toThrow('maximumHpByLevel must not be empty.');
  });

  it('applies an HP cap', () => {
    expect(
      calculateMaximumHp(100n, 10, {
        kind: 'linear',
        growthBasisPoints: 10_000,
        maximumHp: 500n,
      }),
    ).toBe(500n);
  });
});
