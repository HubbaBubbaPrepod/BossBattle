import type { Battle, RealtimeEnvelope } from './overlay-state';

export function readBossTestFrame(
  event: Pick<RealtimeEnvelope, 'eventId' | 'payload'>,
  active?: Battle | null,
):
  | {
      battle: Battle;
      kind: 'hit' | 'death';
      image?: string;
      sound?: string;
      volume: number;
    }
  | undefined {
  const payload = record(event.payload);
  const appearance = record(payload?.appearance);
  if (
    !payload ||
    (payload.kind !== 'hit' && payload.kind !== 'death') ||
    typeof payload.name !== 'string' ||
    !appearance ||
    !record(appearance.images) ||
    !record(appearance.sounds)
  )
    return undefined;
  let preview: { maximumHp: string; level: number } | undefined;
  if (payload.preview !== undefined) {
    const value = record(payload.preview);
    if (
      !value ||
      typeof value.maximumHp !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(value.maximumHp) ||
      BigInt(value.maximumHp) > 9223372036854775807n ||
      typeof value.level !== 'number' ||
      !Number.isInteger(value.level) ||
      value.level < 1 ||
      value.level > 1000
    )
      return undefined;
    preview = { maximumHp: value.maximumHp, level: value.level };
  }
  const visual = appearance as NonNullable<
    NonNullable<Battle['boss']>['appearance']
  >;
  const maximumHp = preview?.maximumHp ?? active?.maximumHp ?? '10000';
  return {
    kind: payload.kind,
    image: visual.images[payload.kind] ?? visual.images.idle,
    sound: visual.sounds[payload.kind],
    volume: visual.soundVolumes?.[payload.kind] ?? 100,
    battle: {
      id: `test-${event.eventId}`,
      level: preview?.level ?? active?.level ?? 1,
      status: payload.kind === 'death' ? 'defeated' : 'active',
      maximumHp,
      currentHp:
        payload.kind === 'death'
          ? '0'
          : (
              (BigInt(preview?.maximumHp ?? active?.currentHp ?? '10000') *
                3n) /
              4n
            ).toString(),
      version: '0',
      sequence: '0',
      boss: {
        ...(preview ? {} : active?.boss),
        name: payload.name,
        appearance: visual,
      },
    },
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
