import { describe, expect, it } from 'vitest';
import { HOLD_TO_SKIP_MS, holdProgressAt } from './hold-to-skip';

describe('hold to skip', () => {
  it('fills from zero to one over the required hold duration', () => {
    expect(holdProgressAt(0)).toBe(0);
    expect(holdProgressAt(HOLD_TO_SKIP_MS / 2)).toBe(0.5);
    expect(holdProgressAt(HOLD_TO_SKIP_MS)).toBe(1);
  });

  it('clamps values outside the hold duration', () => {
    expect(holdProgressAt(-100)).toBe(0);
    expect(holdProgressAt(HOLD_TO_SKIP_MS + 100)).toBe(1);
  });
});
