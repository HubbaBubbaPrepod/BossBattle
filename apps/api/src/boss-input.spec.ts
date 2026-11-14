import { describe, expect, it } from 'vitest';
import { parseBossInput } from './boss-input.js';

describe('parseBossInput', () => {
  it('parses decimal strings without losing precision', () => {
    const input = parseBossInput({
      name: 'Frost King',
      baseMaximumHp: '90071992547409930',
      progressionPolicy: {
        kind: 'linear',
        growthBasisPoints: 2500,
        roundingStep: '100',
      },
    });

    expect(input.baseMaximumHp).toBe(90_071_992_547_409_930n);
    expect(input).not.toHaveProperty('damageProfile');
  });

  it('rejects numeric HP because JSON numbers can lose precision', () => {
    expect(() =>
      parseBossInput({
        name: 'Boss',
        baseMaximumHp: 1000,
      }),
    ).toThrow('baseMaximumHp must be a non-negative decimal string.');
  });

  it('accepts an empty description from the shared editor', () => {
    expect(
      parseBossInput({
        name: 'Boss',
        description: '   ',
        baseMaximumHp: '1000',
        progressionPolicy: { kind: 'linear', growthBasisPoints: 2500 },
      }).description,
    ).toBe('');
  });
});
