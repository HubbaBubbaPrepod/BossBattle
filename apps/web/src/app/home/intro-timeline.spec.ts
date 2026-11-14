import { describe, expect, it } from 'vitest';
import {
  INTRO_DURATION_MS,
  INTRO_REVEAL_START_MS,
  introSnapshotAt,
} from './intro-timeline';

describe('intro timeline', () => {
  it('runs the approved damage sequence', () => {
    expect(introSnapshotAt(0).phase).toBe('arrival');
    expect(introSnapshotAt(1_600)).toMatchObject({
      phase: 'follow-hit',
      hpPercent: 85,
      spriteFrame: 1,
    });
    expect(introSnapshotAt(2_000)).toMatchObject({
      phase: 'subscription-hit',
      hpPercent: 62,
    });
    expect(introSnapshotAt(2_500)).toMatchObject({
      phase: 'points-hit',
      hpPercent: 34,
    });
    expect(introSnapshotAt(3_000)).toMatchObject({
      phase: 'donation-hit',
      hpPercent: 0,
      spriteFrame: 2,
    });
  });

  it('switches from death to the portal reveal', () => {
    expect(introSnapshotAt(INTRO_REVEAL_START_MS - 1).phase).toBe('death');
    expect(introSnapshotAt(INTRO_REVEAL_START_MS - 1).spriteFrame).toBe(3);
    expect(introSnapshotAt(INTRO_REVEAL_START_MS).phase).toBe('reveal');
  });

  it('completes deterministically and clamps negative time', () => {
    expect(introSnapshotAt(-100).phase).toBe('arrival');
    expect(introSnapshotAt(INTRO_DURATION_MS).phase).toBe('complete');
  });

  it('localizes event labels without changing combat timing', () => {
    expect(introSnapshotAt(1_600, 'en')).toMatchObject({
      phase: 'follow-hit',
      eventLabel: 'NEW FOLLOWER',
      damageLabel: '−150 HP',
      hpPercent: 85,
    });
    expect(introSnapshotAt(INTRO_REVEAL_START_MS, 'en').eventLabel).toBe(
      'ARENA OPEN',
    );
  });
});
