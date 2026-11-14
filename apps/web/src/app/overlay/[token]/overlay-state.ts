export type OverlayKind = 'boss-bar' | 'leaderboard' | 'alerts';

export type Battle = Readonly<{
  id: string;
  level: number;
  status: string;
  maximumHp: string;
  currentHp: string;
  version: string;
  sequence: string;
  boss?: {
    name: string;
    viewerTwitchUserId?: string;
    viewerAvatarUrl?: string;
    appearance?: {
      spriteLayers?: readonly import('../../boss-sprite-layers').BossSpriteLayer[];
      presentation?: import('../../boss-presentation').BossPresentation;
      hpBar?: import('../../boss-bar-renderer').BossBarDocument;
      accentColor: string;
      images: { idle?: string; hit?: string; death?: string };
      sounds: { spawn?: string; hit?: string; death?: string };
      soundVolumes?: Readonly<{ spawn?: number; hit?: number; death?: number }>;
    };
    bossBar?: {
      templateId: string;
      revision: number;
      document: import('../../boss-bar-renderer').BossBarDocument;
    };
  };
}>;

export type LeaderboardEntry = Readonly<{
  rank: number;
  participantId: string;
  displayName: string;
  avatarUrl?: string;
  effectiveDamage: string;
  hitCount: number;
  isKillingBlow: boolean;
}>;

export type Snapshot = Readonly<{
  type: 'battle.snapshot.v1';
  schemaVersion: 1;
  overlayKind: OverlayKind;
  battle: Battle | null;
  leaderboard: {
    battleId: string;
    entries: readonly LeaderboardEntry[];
  } | null;
  latestSequence: string;
  generatedAt: string;
}>;

export type RealtimeEnvelope = Readonly<{
  eventId: string;
  streamerId: string;
  type: string;
  aggregateId: string;
  aggregateVersion: string;
  sequence: string;
  payload: unknown;
}>;

export type AlertEvent = Readonly<{
  id: string;
  source:
    | 'donation'
    | 'channel_points'
    | 'follow'
    | 'subscription'
    | 'resubscription'
    | 'gift_subscription';
  displayName: string;
  avatarUrl?: string;
  audioMessageUrl?: string;
  amountMinor?: string;
  currency?: string;
  donorMessage?: string;
  testGroupId?: string;
  testVariationId?: string;
  effectiveDamage: string;
  occurredAt: string;
}>;

export type OverlayEventReduction =
  | Readonly<{ action: 'ignore' }>
  | Readonly<{ action: 'refresh' }>
  | Readonly<{ action: 'apply'; snapshot: Snapshot; animateHit: boolean }>;

// A newer hit can invalidate an HTTP snapshot's HP without invalidating its
// freshly loaded presentation. Only the latest HTTP request, with no newer
// authoritative socket snapshot, may call this. Do not compare server clocks.
export function mergeBossPresentationSnapshot(
  current: Snapshot | undefined,
  incoming: Snapshot,
): Snapshot | undefined {
  if (
    !current ||
    current.overlayKind !== 'boss-bar' ||
    incoming.overlayKind !== 'boss-bar' ||
    !current.battle ||
    !incoming.battle ||
    current.battle.id !== incoming.battle.id ||
    !isDecimal(current.latestSequence) ||
    !isDecimal(incoming.latestSequence)
  )
    return undefined;
  if (BigInt(incoming.latestSequence) >= BigInt(current.latestSequence))
    return incoming;
  const { boss: previousBoss, ...battleState } = current.battle;
  void previousBoss;
  return {
    ...current,
    generatedAt: incoming.generatedAt,
    battle: {
      ...battleState,
      ...(incoming.battle.boss ? { boss: incoming.battle.boss } : {}),
    },
  };
}

export function reduceRealtimeEvent(
  snapshot: Snapshot | undefined,
  event: RealtimeEnvelope,
): OverlayEventReduction {
  if (event.type === 'battle.started.v1') return { action: 'refresh' };
  if (snapshot === undefined) return { action: 'refresh' };
  if (!isDecimal(event.sequence)) return { action: 'refresh' };

  const battle = snapshot.battle;
  if (battle === null) return { action: 'ignore' };
  if (event.aggregateId !== battle.id) return { action: 'ignore' };

  const currentSequence = BigInt(snapshot.latestSequence);
  const nextSequence = BigInt(event.sequence);
  if (nextSequence < currentSequence) return { action: 'ignore' };
  if (nextSequence > currentSequence + 1n) return { action: 'refresh' };

  if (event.type === 'battle.hit.v1') {
    if (nextSequence <= currentSequence) return { action: 'ignore' };
    const hit = readHitPayload(event.payload);
    if (hit === undefined || hit.battleId !== battle.id) {
      return { action: 'refresh' };
    }
    return {
      action: 'apply',
      animateHit: true,
      snapshot: {
        ...snapshot,
        latestSequence: event.sequence,
        battle: {
          ...battle,
          currentHp: hit.hpAfter,
          sequence: event.sequence,
          version: event.aggregateVersion,
        },
      },
    };
  }

  if (
    event.type === 'battle.stopped.v1' ||
    event.type === 'battle.defeated.v1' ||
    event.type === 'leaderboard.updated.v1'
  ) {
    return { action: 'refresh' };
  }

  return { action: 'ignore' };
}

export function readAlertEvent(
  event: RealtimeEnvelope,
): AlertEvent | undefined {
  if (
    event.type !== 'battle.hit.v1' &&
    event.type !== 'overlay.alert.test.v1'
  ) {
    return undefined;
  }
  if (typeof event.payload !== 'object' || event.payload === null) {
    return undefined;
  }
  const payload = event.payload as Record<string, unknown>;
  if (typeof payload.hit !== 'object' || payload.hit === null) return undefined;
  if (typeof payload.actor !== 'object' || payload.actor === null) {
    return undefined;
  }
  const hit = payload.hit as Record<string, unknown>;
  const actor = payload.actor as Record<string, unknown>;
  if (!isAlertSource(hit.source)) return undefined;
  if (
    typeof hit.effectiveDamage !== 'string' ||
    !isDecimal(hit.effectiveDamage) ||
    typeof hit.occurredAt !== 'string' ||
    typeof actor.displayName !== 'string'
  ) {
    return undefined;
  }
  return {
    id: event.eventId,
    source: hit.source,
    displayName: actor.displayName,
    ...(typeof actor.avatarUrl === 'string'
      ? { avatarUrl: actor.avatarUrl }
      : {}),
    ...(typeof payload.audioMessageUrl === 'string' &&
    (payload.audioMessageUrl.startsWith('/') ||
      payload.audioMessageUrl.startsWith('https://'))
      ? { audioMessageUrl: payload.audioMessageUrl }
      : {}),
    ...(typeof hit.amountMinor === 'string' && isDecimal(hit.amountMinor)
      ? { amountMinor: hit.amountMinor }
      : {}),
    ...(hit.source === 'donation' &&
    typeof hit.currency === 'string' &&
    /^[A-Z]{3}$/.test(hit.currency)
      ? { currency: hit.currency }
      : {}),
    ...(hit.source === 'donation' &&
    typeof payload.donorMessage === 'string' &&
    payload.donorMessage.trim().length > 0 &&
    payload.donorMessage.length <= 500
      ? { donorMessage: payload.donorMessage }
      : {}),
    ...(event.type === 'overlay.alert.test.v1' && isIdentifier(hit.groupId)
      ? { testGroupId: hit.groupId }
      : {}),
    ...(event.type === 'overlay.alert.test.v1' && isIdentifier(hit.variationId)
      ? { testVariationId: hit.variationId }
      : {}),
    effectiveDamage: hit.effectiveDamage,
    occurredAt: hit.occurredAt,
  };
}

function readHitPayload(
  value: unknown,
): { battleId: string; hpAfter: string } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const payload = value as Record<string, unknown>;
  if (typeof payload.battleId !== 'string') return undefined;
  if (typeof payload.hit !== 'object' || payload.hit === null) return undefined;
  const hpAfter = (payload.hit as Record<string, unknown>).hpAfter;
  if (typeof hpAfter !== 'string' || !isDecimal(hpAfter)) return undefined;
  return { battleId: payload.battleId, hpAfter };
}

function isDecimal(value: string): boolean {
  return /^\d+$/.test(value);
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}

function isAlertSource(value: unknown): value is AlertEvent['source'] {
  return (
    value === 'donation' ||
    value === 'channel_points' ||
    value === 'follow' ||
    value === 'subscription' ||
    value === 'resubscription' ||
    value === 'gift_subscription'
  );
}
