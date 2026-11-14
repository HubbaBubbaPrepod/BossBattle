import { calculateMaximumHp, type ProgressionPolicy } from './progression.js';

export type BattleStatus = 'preparing' | 'active' | 'defeated' | 'stopped';
export type BattleMode = 'custom_boss' | 'viewer_boss';

export type DamageSource =
  | 'channel_points'
  | 'donation'
  | 'follow'
  | 'subscription'
  | 'resubscription'
  | 'gift_subscription';

export type BattleState = Readonly<{
  id: string;
  streamerId: string;
  mode: BattleMode;
  bossTemplateId: string | null;
  viewerTwitchUserId?: string;
  level: number;
  status: BattleStatus;
  maximumHp: bigint;
  currentHp: bigint;
  version: bigint;
  sequence: bigint;
  startedAt: string;
  defeatedAt?: string;
  stoppedAt?: string;
}>;

export type StartBattleCommand = Readonly<{
  battleId: string;
  streamerId: string;
  bossTemplateId: string;
  baseMaximumHp: bigint;
  level: number;
  progressionPolicy: ProgressionPolicy;
  startedAt: string;
  activationRequired?: boolean;
}>;

export type StartViewerBattleCommand = Readonly<{
  battleId: string;
  streamerId: string;
  viewerTwitchUserId: string;
  maximumHp: bigint;
  startedAt: string;
}>;

export type ApplyDamageCommand = Readonly<{
  hitId: string;
  sourceEventId: string;
  participantId: string;
  source: DamageSource;
  attemptedDamage: bigint;
  occurredAt: string;
  appliedAt: string;
}>;

export type Hit = Readonly<{
  id: string;
  battleId: string;
  sequence: bigint;
  sourceEventId: string;
  participantId: string;
  source: DamageSource;
  attemptedDamage: bigint;
  effectiveDamage: bigint;
  overkillDamage: bigint;
  hpBefore: bigint;
  hpAfter: bigint;
  occurredAt: string;
  appliedAt: string;
}>;

export type BattleDomainEvent =
  | Readonly<{
      type: 'battle.hit.v1';
      battleId: string;
      battleVersion: bigint;
      battleSequence: bigint;
      hit: Hit;
    }>
  | Readonly<{
      type: 'battle.defeated.v1';
      battleId: string;
      battleVersion: bigint;
      battleSequence: bigint;
      bossTemplateId: string | null;
      participantId: string;
      defeatedAt: string;
    }>;

export type ApplyDamageResult =
  | Readonly<{
      kind: 'applied';
      battle: BattleState;
      hit: Hit;
      events: readonly BattleDomainEvent[];
    }>
  | Readonly<{
      kind: 'ignored_battle_ended';
      battle: BattleState;
      events: readonly [];
    }>;

export function startBattle(command: StartBattleCommand): BattleState {
  assertNonEmpty(command.battleId, 'battleId');
  assertNonEmpty(command.streamerId, 'streamerId');
  assertNonEmpty(command.bossTemplateId, 'bossTemplateId');

  const maximumHp = calculateMaximumHp(
    command.baseMaximumHp,
    command.level,
    command.progressionPolicy,
  );

  return {
    id: command.battleId,
    streamerId: command.streamerId,
    mode: 'custom_boss',
    bossTemplateId: command.bossTemplateId,
    level: command.level,
    status: command.activationRequired === true ? 'preparing' : 'active',
    maximumHp,
    currentHp: maximumHp,
    version: 1n,
    sequence: 0n,
    startedAt: command.startedAt,
  };
}

export function startViewerBattle(
  command: StartViewerBattleCommand,
): BattleState {
  assertNonEmpty(command.battleId, 'battleId');
  assertNonEmpty(command.streamerId, 'streamerId');
  assertNonEmpty(command.viewerTwitchUserId, 'viewerTwitchUserId');
  if (command.maximumHp <= 0n) {
    throw new RangeError('maximumHp must be positive.');
  }
  return {
    id: command.battleId,
    streamerId: command.streamerId,
    mode: 'viewer_boss',
    bossTemplateId: null,
    viewerTwitchUserId: command.viewerTwitchUserId,
    level: 1,
    status: 'active',
    maximumHp: command.maximumHp,
    currentHp: command.maximumHp,
    version: 1n,
    sequence: 0n,
    startedAt: command.startedAt,
  };
}

export function activateBattle(
  battle: BattleState,
  startedAt: string,
): BattleState {
  if (battle.status !== 'preparing') return battle;
  return {
    ...battle,
    status: 'active',
    startedAt,
    version: battle.version + 1n,
  };
}

export function applyDamage(
  battle: BattleState,
  command: ApplyDamageCommand,
): ApplyDamageResult {
  if (battle.status !== 'active') {
    return {
      kind: 'ignored_battle_ended',
      battle,
      events: [],
    };
  }

  assertNonEmpty(command.hitId, 'hitId');
  assertNonEmpty(command.sourceEventId, 'sourceEventId');
  assertNonEmpty(command.participantId, 'participantId');

  if (command.attemptedDamage < 0n) {
    throw new RangeError('attemptedDamage must not be negative.');
  }

  const effectiveDamage = minimum(command.attemptedDamage, battle.currentHp);
  const hpAfter = battle.currentHp - effectiveDamage;
  const defeated = hpAfter === 0n;
  const nextVersion = battle.version + 1n;
  const nextSequence = battle.sequence + 1n;

  const hit: Hit = {
    id: command.hitId,
    battleId: battle.id,
    sequence: nextSequence,
    sourceEventId: command.sourceEventId,
    participantId: command.participantId,
    source: command.source,
    attemptedDamage: command.attemptedDamage,
    effectiveDamage,
    overkillDamage: command.attemptedDamage - effectiveDamage,
    hpBefore: battle.currentHp,
    hpAfter,
    occurredAt: command.occurredAt,
    appliedAt: command.appliedAt,
  };

  const nextBattle: BattleState = {
    ...battle,
    status: defeated ? 'defeated' : 'active',
    currentHp: hpAfter,
    version: nextVersion,
    sequence: nextSequence,
    ...(defeated ? { defeatedAt: command.appliedAt } : {}),
  };

  const events: BattleDomainEvent[] = [
    {
      type: 'battle.hit.v1',
      battleId: nextBattle.id,
      battleVersion: nextBattle.version,
      battleSequence: nextBattle.sequence,
      hit,
    },
  ];

  if (defeated) {
    events.push({
      type: 'battle.defeated.v1',
      battleId: nextBattle.id,
      battleVersion: nextBattle.version,
      battleSequence: nextBattle.sequence,
      bossTemplateId: nextBattle.bossTemplateId,
      participantId: command.participantId,
      defeatedAt: command.appliedAt,
    });
  }

  return {
    kind: 'applied',
    battle: nextBattle,
    hit,
    events,
  };
}

export function stopBattle(
  battle: BattleState,
  stoppedAt: string,
): BattleState {
  if (battle.status !== 'active' && battle.status !== 'preparing') {
    return battle;
  }

  return {
    ...battle,
    status: 'stopped',
    version: battle.version + 1n,
    sequence: battle.sequence + 1n,
    stoppedAt,
  };
}

function assertNonEmpty(value: string, name: string): void {
  if (value.trim().length === 0) {
    throw new TypeError(`${name} must not be empty.`);
  }
}

function minimum(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}
