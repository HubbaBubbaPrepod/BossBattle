export const INTRO_REVEAL_START_MS = 4_100;
export const INTRO_DURATION_MS = 5_000;
export const INTRO_SKIP_DURATION_MS = 200;
export const INTRO_REDUCED_DURATION_MS = 300;

export type IntroPhase =
  | 'arrival'
  | 'roar'
  | 'follow-hit'
  | 'subscription-hit'
  | 'points-hit'
  | 'donation-hit'
  | 'death'
  | 'reveal'
  | 'complete';

export type IntroSnapshot = Readonly<{
  phase: IntroPhase;
  spriteFrame: number;
  hpPercent: number;
  eventLabel: string;
  damageLabel: string;
}>;

const stages = [
  [900, 'arrival', 0, 100],
  [1_500, 'roar', 0, 100],
  [1_950, 'follow-hit', 1, 85],
  [2_400, 'subscription-hit', 0, 62],
  [2_850, 'points-hit', 1, 34],
  [3_400, 'donation-hit', 2, 0],
  [INTRO_REVEAL_START_MS, 'death', 3, 0],
  [INTRO_DURATION_MS, 'reveal', 3, 0],
] as const satisfies readonly (readonly [
  number,
  Exclude<IntroPhase, 'complete'>,
  number,
  number,
])[];

const timelineCopy = {
  ru: {
    arrival: ['БОСС ВЫШЕЛ НА АРЕНУ', ''],
    roar: ['INFERNAL WARDEN · УР. 12', ''],
    'follow-hit': ['НОВЫЙ ФОЛЛОВЕР', '−150 HP'],
    'subscription-hit': ['НОВАЯ ПОДПИСКА', '−230 HP'],
    'points-hit': ['БАЛЛЫ КАНАЛА', '−280 HP'],
    'donation-hit': ['ДОНАТ · ФИНАЛЬНЫЙ УДАР', '−340 HP'],
    death: ['БОСС ПОВЕРЖЕН', ''],
    reveal: ['АРЕНА ОТКРЫТА', ''],
  },
  en: {
    arrival: ['THE BOSS ENTERS THE ARENA', ''],
    roar: ['INFERNAL WARDEN · LV. 12', ''],
    'follow-hit': ['NEW FOLLOWER', '−150 HP'],
    'subscription-hit': ['NEW SUBSCRIPTION', '−230 HP'],
    'points-hit': ['CHANNEL POINTS', '−280 HP'],
    'donation-hit': ['DONATION · FINAL BLOW', '−340 HP'],
    death: ['BOSS DEFEATED', ''],
    reveal: ['ARENA OPEN', ''],
  },
} as const satisfies Record<
  HomeLocale,
  Record<Exclude<IntroPhase, 'complete'>, readonly [string, string]>
>;

export function introSnapshotAt(
  elapsedMs: number,
  locale: HomeLocale = 'ru',
): IntroSnapshot {
  const elapsed = Math.max(0, elapsedMs);

  for (const [until, phase, spriteFrame, hpPercent] of stages) {
    if (elapsed < until) {
      const [eventLabel, damageLabel] = timelineCopy[locale][phase];
      return { phase, spriteFrame, hpPercent, eventLabel, damageLabel };
    }
  }

  const [eventLabel, damageLabel] = timelineCopy[locale].reveal;

  return {
    phase: 'complete',
    spriteFrame: 3,
    hpPercent: 0,
    eventLabel,
    damageLabel,
  };
}
import type { HomeLocale } from './home-copy';
