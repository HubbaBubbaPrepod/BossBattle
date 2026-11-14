import { describe, expect, it } from 'vitest';
import { buildBossProgression, previewBossMaximumHp } from './boss-progression';

describe('boss progression editor', () => {
  it('builds and previews linear and exponential growth without changing the policy kind', () => {
    const common = {
      growthPercent: '25',
      manualMaximumHp: '',
      roundingStep: '10',
      maximumHp: '150',
    };
    const linear = buildBossProgression({ ...common, kind: 'linear' });
    const exponential = buildBossProgression({
      ...common,
      kind: 'exponential',
    });
    expect(linear).toMatchObject({ kind: 'linear', growthBasisPoints: 2500 });
    expect(exponential).toMatchObject({
      kind: 'exponential',
      growthBasisPoints: 2500,
    });
    expect(previewBossMaximumHp('100', 3, linear)).toBe(150n);
    expect(previewBossMaximumHp('100', 3, exponential)).toBe(150n);
  });

  it('edits explicit HP levels and previews the selected level', () => {
    const policy = buildBossProgression({
      kind: 'manual_table',
      growthPercent: '25',
      manualMaximumHp: '100\n250\n500',
      roundingStep: '',
      maximumHp: '',
    });
    expect(policy).toEqual({
      kind: 'manual_table',
      maximumHpByLevel: ['100', '250', '500'],
    });
    expect(previewBossMaximumHp('100', 2, policy)).toBe(250n);
    expect(previewBossMaximumHp('100', 4, policy)).toBe(500n);
  });

  it('rejects missing or invalid HP settings before sending them to the API', () => {
    expect(() =>
      buildBossProgression({
        kind: 'manual_table',
        growthPercent: '25',
        manualMaximumHp: '100\n0',
        roundingStep: '',
        maximumHp: '',
      }),
    ).toThrow();
    expect(() =>
      buildBossProgression({
        kind: 'linear',
        growthPercent: '',
        manualMaximumHp: '',
        roundingStep: '',
        maximumHp: '',
      }),
    ).toThrow();
  });
});
