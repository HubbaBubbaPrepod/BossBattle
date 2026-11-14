import { randomUUID } from 'node:crypto';
import {
  advanceBossAfterDefeat,
  activateBattle,
  applyDamage,
  calculateDamage,
  startBattle,
  startViewerBattle,
  stopBattle,
  type BattleDamageRules,
  type BattleState,
  type DamageRuleInput,
  type DamageSource,
} from '@boss-battle/domain';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { Database } from './client.js';
import { refreshBossPresentation } from './boss-presentation.js';
import {
  defaultModerationFilters,
  filterPublicMessage,
  bossContentAllowed,
  BossContentBlockedError,
} from './moderation-store.js';
import {
  restoreProgressionPolicy,
  restoreBattleDamageRules,
  storeBattleDamageRules,
  type StoredBattleDamageRules,
} from './serialization.js';
import {
  battleParticipants,
  battles,
  bossBarTemplateRevisions,
  bossBarTemplates,
  bossLevelAdvancements,
  bossProgress,
  bossTemplates,
  channelPointDamageRules,
  damageProfiles,
  donationDamageBands,
  hits,
  inboundEvents,
  managedChannelPointRewards,
  outboxEvents,
  paymentTransactions,
  streamerDamageProfiles,
  subscriptionDamageRules,
  streamers,
  viewerBossCandidates,
  streamerModerationSettings,
  hiddenDonorMessages,
} from './schema.js';

export type StartStoredBattleCommand = Readonly<{
  battleId?: string;
  streamerId: string;
  bossTemplateId: string;
  startedAt: string;
}>;

type ApplyStoredDamageCommandBase = Readonly<{
  battleId: string;
  provider: string;
  providerEventId: string;
  providerEventType: string;
  rawPayload: unknown;
  twitchUserId: string;
  displayName: string;
  avatarUrl?: string;
  occurredAt: string;
  appliedAt: string;
  paymentTransactionId?: string;
  /** Untrusted external text; filtered transactionally before public outbox delivery. */
  externalDonorMessage?: string;
  persistedEvent?: Readonly<{ id: string; workerId: string }>;
}>;

export type ApplyStoredDamageCommand = ApplyStoredDamageCommandBase &
  (
    | Readonly<{
        calculation: 'rules';
        ruleInput: DamageRuleInput;
      }>
    | Readonly<{
        calculation: 'trusted_simulation';
        source: DamageSource;
        attemptedDamage: bigint;
      }>
  );

export type ApplyStoredDamageResult =
  | Readonly<{ kind: 'duplicate' }>
  | Readonly<{ kind: 'ignored_battle_ended'; battle: BattleState }>
  | Readonly<{
      kind:
        | 'ignored_no_matching_rule'
        | 'ignored_unknown_reward'
        | 'ignored_duplicate_actor_source';
      battle: BattleState;
    }>
  | Readonly<{
      kind: 'applied';
      battle: BattleState;
      effectiveDamage: bigint;
      defeated: boolean;
    }>;

export type LeaderboardEntry = Readonly<{
  rank: number;
  participantId: string;
  twitchUserId: string;
  displayName: string;
  avatarUrl?: string;
  effectiveDamage: bigint;
  attemptedDamage: bigint;
  hitCount: number;
  largestHit: bigint;
  isKillingBlow: boolean;
}>;

export type RecentDamageEvent = Readonly<{
  id: string;
  battleId: string;
  bossName: string;
  displayName: string;
  source: DamageSource;
  effectiveDamage: bigint;
  occurredAt: string;
}>;

export type ViewerBossCandidate = Readonly<{
  id: string;
  sourceBattleId: string;
  twitchUserId: string;
  displayName: string;
  avatarUrl?: string;
  selectionRule:
    | 'top_damage'
    | 'killing_blow'
    | 'random_participant'
    | 'random_active_chatter'
    | 'manual';
  score: bigint;
  status: 'proposed' | 'accepted' | 'declined' | 'expired' | 'used';
  expiresAt: string;
  selectedAt?: string;
}>;

export class ViewerBossCandidateUnavailableError extends Error {
  public constructor() {
    super('Viewer boss candidate is missing, expired, or unavailable.');
    this.name = 'ViewerBossCandidateUnavailableError';
  }
}

export class ActiveBattleExistsError extends Error {
  public constructor() {
    super('An active battle already exists for this streamer.');
    this.name = 'ActiveBattleExistsError';
  }
}

export class BattleVersionConflictError extends Error {
  public constructor(public readonly currentVersion: bigint) {
    super('Battle version does not match the expected version.');
    this.name = 'BattleVersionConflictError';
  }
}

export class BattleTransitionPendingError extends Error {
  public constructor() {
    super('The next boss is not ready yet; retry this inbound event.');
    this.name = 'BattleTransitionPendingError';
  }
}

export class ManagedRewardsNotSynchronizedError extends Error {
  public constructor() {
    super('Managed Channel Points rewards are not synchronized.');
    this.name = 'ManagedRewardsNotSynchronizedError';
  }
}

export class BattleStore {
  public constructor(private readonly db: Database) {}

  public async startBattle(
    command: StartStoredBattleCommand,
  ): Promise<BattleState> {
    try {
      return await this.db.transaction(async (transaction) => {
        const [template] = await transaction
          .select({
            id: bossTemplates.id,
            name: bossTemplates.name,
            description: bossTemplates.description,
            streamerId: bossTemplates.streamerId,
            baseMaximumHp: bossTemplates.baseMaximumHp,
            progressionPolicy: bossTemplates.progressionPolicy,
            appearance: bossTemplates.appearance,
            damageProfileId: bossTemplates.damageProfileId,
            bossBarTemplateId: bossTemplates.bossBarTemplateId,
            status: bossTemplates.status,
            currentLevel: bossProgress.currentLevel,
          })
          .from(bossTemplates)
          .innerJoin(
            bossProgress,
            eq(bossProgress.bossTemplateId, bossTemplates.id),
          )
          .where(
            and(
              eq(bossTemplates.id, command.bossTemplateId),
              eq(bossTemplates.streamerId, command.streamerId),
            ),
          )
          .for('update');

        if (template === undefined) {
          throw new Error('Boss template or progress was not found.');
        }

        if (template.status !== 'enabled') {
          throw new Error('Boss template is not enabled.');
        }

        const [moderation] = await transaction
          .select({ document: streamerModerationSettings.document })
          .from(streamerModerationSettings)
          .where(eq(streamerModerationSettings.streamerId, command.streamerId));
        if (
          !bossContentAllowed(
            template.appearance.content,
            moderation?.document.contentPolicy,
          )
        )
          throw new BossContentBlockedError();

        const damageConfiguration = await loadChannelDamageConfiguration(
          transaction,
          template.streamerId,
          template.damageProfileId,
        );
        const battle = startBattle({
          battleId: command.battleId ?? randomUUID(),
          streamerId: template.streamerId,
          bossTemplateId: template.id,
          baseMaximumHp: template.baseMaximumHp,
          level: template.currentLevel,
          progressionPolicy: restoreProgressionPolicy(
            template.progressionPolicy,
          ),
          startedAt: command.startedAt,
        });
        const bossBar =
          template.bossBarTemplateId === null
            ? undefined
            : await loadPublishedBossBar(
                transaction,
                template.streamerId,
                template.bossBarTemplateId,
              );

        await transaction.insert(battles).values({
          id: battle.id,
          streamerId: battle.streamerId,
          bossTemplateId: battle.bossTemplateId,
          mode: battle.mode,
          status: battle.status,
          level: battle.level,
          maximumHp: battle.maximumHp,
          currentHp: battle.currentHp,
          bossSnapshot: {
            bossTemplateId: template.id,
            name: template.name,
            description: template.description,
            level: battle.level,
            maximumHp: battle.maximumHp.toString(),
            appearance: template.appearance,
            ...(bossBar === undefined ? {} : { bossBar }),
          },
          damageRulesSnapshot: storedDamageSnapshot(damageConfiguration),
          startedAt: battle.startedAt,
          version: battle.version,
          realtimeSequence: battle.sequence,
        });

        await prepareManagedRewards(transaction, {
          battleId: battle.id,
          streamerId: battle.streamerId,
          tiers: damageConfiguration.channelPointTiers,
          now: command.startedAt,
        });
        await recordBattleStarted(transaction, battle);

        return battle;
      });
    } catch (error) {
      if (isPostgresConstraint(error, 'battles_one_open_per_streamer_unique')) {
        throw new ActiveBattleExistsError();
      }
      throw error;
    }
  }

  public async activatePreparedBattle(input: {
    battleId: string;
    activatedAt: string;
  }): Promise<BattleState | undefined> {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(battles)
        .where(eq(battles.id, input.battleId))
        .for('update');
      if (row === undefined) return undefined;
      const battle = mapBattle(row);
      if (battle.status !== 'preparing') return battle;

      const rewards = await transaction
        .select()
        .from(managedChannelPointRewards)
        .where(
          and(
            eq(managedChannelPointRewards.streamerId, battle.streamerId),
            eq(managedChannelPointRewards.desiredBattleId, battle.id),
            eq(managedChannelPointRewards.desiredEnabled, true),
            eq(managedChannelPointRewards.syncStatus, 'synchronized'),
            isNotNull(managedChannelPointRewards.twitchRewardId),
          ),
        );
      const active = activateBattle(battle, input.activatedAt);
      await transaction
        .update(battles)
        .set({
          status: active.status,
          version: active.version,
          startedAt: active.startedAt,
          damageRulesSnapshot: withSynchronizedRewardIds(
            row.damageRulesSnapshot,
            rewards,
          ),
          activationLockedAt: null,
          activationLockedBy: null,
          activationError: null,
        })
        .where(eq(battles.id, active.id));
      await recordBattleStarted(transaction, active);
      return active;
    });
  }

  public async refreshActiveChannelPointRewards(
    battleId: string,
  ): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const [battle] = await transaction
        .select()
        .from(battles)
        .where(eq(battles.id, battleId))
        .for('update');
      if (battle?.status !== 'active') return false;

      const rewards = await transaction
        .select()
        .from(managedChannelPointRewards)
        .where(
          and(
            eq(managedChannelPointRewards.streamerId, battle.streamerId),
            eq(managedChannelPointRewards.desiredBattleId, battle.id),
            eq(managedChannelPointRewards.desiredEnabled, true),
            eq(managedChannelPointRewards.syncStatus, 'synchronized'),
            isNotNull(managedChannelPointRewards.twitchRewardId),
          ),
        );
      const snapshot = withSynchronizedRewardIds(
        battle.damageRulesSnapshot,
        rewards,
      );
      if (
        JSON.stringify(snapshot.channelPointRewards) ===
        JSON.stringify(battle.damageRulesSnapshot.channelPointRewards)
      ) {
        return false;
      }
      await transaction
        .update(battles)
        .set({ damageRulesSnapshot: snapshot })
        .where(eq(battles.id, battle.id));
      return true;
    });
  }

  public async getBattle(battleId: string): Promise<BattleState | undefined> {
    const [row] = await this.db
      .select()
      .from(battles)
      .where(eq(battles.id, battleId));
    return row === undefined ? undefined : mapBattle(row);
  }

  public async listPreparingBattleIds(limit = 50): Promise<readonly string[]> {
    const rows = await this.db
      .select({ id: battles.id })
      .from(battles)
      .where(eq(battles.status, 'preparing'))
      .orderBy(asc(battles.createdAt), asc(battles.id))
      .limit(Math.min(Math.max(limit, 1), 100));
    return rows.map((row) => row.id);
  }

  public async getBattleForStreamer(
    battleId: string,
    streamerId: string,
  ): Promise<BattleState | undefined> {
    const [row] = await this.db
      .select()
      .from(battles)
      .where(and(eq(battles.id, battleId), eq(battles.streamerId, streamerId)));
    return row === undefined ? undefined : mapBattle(row);
  }

  public async getActiveBattle(
    streamerId: string,
  ): Promise<BattleState | undefined> {
    const [row] = await this.db
      .select()
      .from(battles)
      .where(
        and(eq(battles.streamerId, streamerId), eq(battles.status, 'active')),
      );
    return row === undefined ? undefined : mapBattle(row);
  }

  public async getActiveBattleView(streamerId: string) {
    const [row] = await this.db
      .select()
      .from(battles)
      .where(
        and(
          eq(battles.streamerId, streamerId),
          inArray(battles.status, ['preparing', 'active']),
        ),
      );
    if (row === undefined) return undefined;
    return {
      ...mapBattle(row),
      boss: row.bossSnapshot,
    };
  }

  public async getPublicActiveBattleView(streamerId: string) {
    const [row] = await this.db
      .select()
      .from(battles)
      .where(
        and(
          eq(battles.streamerId, streamerId),
          inArray(battles.status, ['preparing', 'active']),
        ),
      );
    if (row === undefined) return undefined;
    return {
      ...mapBattle(row),
      boss: row.bossSnapshot,
      damageRules: row.damageRulesSnapshot,
    };
  }

  public async getLeaderboard(
    battleId: string,
    limit = 10,
  ): Promise<readonly LeaderboardEntry[]> {
    const rows = await this.db
      .select()
      .from(battleParticipants)
      .where(eq(battleParticipants.battleId, battleId))
      .orderBy(
        desc(battleParticipants.effectiveDamage),
        desc(battleParticipants.largestHit),
        asc(battleParticipants.firstHitAt),
        asc(battleParticipants.id),
      )
      .limit(Math.min(Math.max(limit, 1), 100));

    return rows.map((row, index) => ({
      rank: index + 1,
      participantId: row.id,
      twitchUserId: row.twitchUserId,
      displayName: row.displayNameSnapshot,
      ...(row.avatarUrlSnapshot === null
        ? {}
        : { avatarUrl: row.avatarUrlSnapshot }),
      effectiveDamage: row.effectiveDamage,
      attemptedDamage: row.attemptedDamage,
      hitCount: row.hitCount,
      largestHit: row.largestHit,
      isKillingBlow: row.isKillingBlow,
    }));
  }

  public async listViewerBossCandidates(
    streamerId: string,
    sourceBattleId: string,
  ): Promise<readonly ViewerBossCandidate[]> {
    const rows = await this.db
      .select()
      .from(viewerBossCandidates)
      .where(
        and(
          eq(viewerBossCandidates.streamerId, streamerId),
          eq(viewerBossCandidates.sourceBattleId, sourceBattleId),
        ),
      )
      .orderBy(
        asc(viewerBossCandidates.createdAt),
        asc(viewerBossCandidates.id),
      );
    return rows.map(mapViewerBossCandidate);
  }

  public async getViewerBossSettings(streamerId: string) {
    const [settings] = await this.db
      .select({
        enabled: streamers.viewerBossEnabled,
        maximumHp: streamers.viewerBossMaximumHp,
        appearanceTemplateId: streamers.viewerBossTemplateId,
        version: streamers.version,
      })
      .from(streamers)
      .where(eq(streamers.id, streamerId));
    return settings;
  }

  public async listAvailableViewerBossCandidates(
    streamerId: string,
    now: string,
  ): Promise<readonly ViewerBossCandidate[]> {
    const rows = await this.db
      .select({ candidate: viewerBossCandidates })
      .from(viewerBossCandidates)
      .innerJoin(streamers, eq(streamers.id, viewerBossCandidates.streamerId))
      .innerJoin(battles, eq(battles.id, viewerBossCandidates.sourceBattleId))
      .where(
        and(
          eq(viewerBossCandidates.streamerId, streamerId),
          eq(streamers.viewerBossEnabled, true),
          eq(battles.streamerId, streamerId),
          eq(battles.status, 'defeated'),
          inArray(viewerBossCandidates.status, ['proposed', 'accepted']),
          gt(viewerBossCandidates.expiresAt, now),
        ),
      )
      .orderBy(
        desc(sql`${viewerBossCandidates.status} = 'accepted'`),
        desc(viewerBossCandidates.createdAt),
        desc(viewerBossCandidates.id),
      )
      .limit(30);
    return rows.map(({ candidate }) => mapViewerBossCandidate(candidate));
  }

  public async updateViewerBossSettings(input: {
    streamerId: string;
    enabled: boolean;
    maximumHp: bigint;
    appearanceTemplateId?: string | null;
    expectedVersion: bigint;
    now: string;
  }) {
    if (input.maximumHp < 1n || input.maximumHp > 1_000_000_000_000n) {
      throw new RangeError('Viewer boss HP must be from 1 to 1000000000000.');
    }
    return this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select()
        .from(streamers)
        .where(eq(streamers.id, input.streamerId))
        .for('update');
      if (
        streamer === undefined ||
        streamer.version !== input.expectedVersion
      ) {
        throw new BattleVersionConflictError(streamer?.version ?? 0n);
      }
      if (input.appearanceTemplateId) {
        const [template] = await transaction
          .select()
          .from(bossTemplates)
          .where(
            and(
              eq(bossTemplates.id, input.appearanceTemplateId),
              eq(bossTemplates.streamerId, input.streamerId),
              eq(bossTemplates.status, 'enabled'),
            ),
          );
        if (!template)
          throw new RangeError('Viewer appearance template is unavailable.');
        const [moderation] = await transaction
          .select({ document: streamerModerationSettings.document })
          .from(streamerModerationSettings)
          .where(eq(streamerModerationSettings.streamerId, input.streamerId));
        if (
          !bossContentAllowed(
            template.appearance.content,
            moderation?.document.contentPolicy,
          )
        )
          throw new BossContentBlockedError();
      }
      const [saved] = await transaction
        .update(streamers)
        .set({
          viewerBossEnabled: input.enabled,
          viewerBossMaximumHp: input.maximumHp,
          ...(input.appearanceTemplateId === undefined
            ? {}
            : { viewerBossTemplateId: input.appearanceTemplateId }),
          version: streamer.version + 1n,
          updatedAt: input.now,
        })
        .where(eq(streamers.id, input.streamerId))
        .returning();
      if (!input.enabled) {
        await transaction
          .update(viewerBossCandidates)
          .set({ status: 'declined', updatedAt: input.now })
          .where(
            and(
              eq(viewerBossCandidates.streamerId, input.streamerId),
              inArray(viewerBossCandidates.status, ['proposed', 'accepted']),
            ),
          );
      }
      if (input.appearanceTemplateId !== undefined) {
        await refreshBossPresentation(transaction, {
          streamerId: input.streamerId,
          viewerOnly: true,
          now: input.now,
        });
      }
      return {
        enabled: saved!.viewerBossEnabled,
        maximumHp: saved!.viewerBossMaximumHp,
        appearanceTemplateId: saved!.viewerBossTemplateId,
        version: saved!.version,
      };
    });
  }

  public async selectViewerBossCandidate(input: {
    streamerId: string;
    sourceBattleId: string;
    candidateId: string;
    selectedAt: string;
  }): Promise<ViewerBossCandidate> {
    return this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select({ id: streamers.id, enabled: streamers.viewerBossEnabled })
        .from(streamers)
        .where(eq(streamers.id, input.streamerId))
        .for('update');
      if (streamer === undefined || !streamer.enabled)
        throw new ViewerBossCandidateUnavailableError();
      const [candidate] = await transaction
        .select()
        .from(viewerBossCandidates)
        .innerJoin(battles, eq(battles.id, viewerBossCandidates.sourceBattleId))
        .where(
          and(
            eq(viewerBossCandidates.id, input.candidateId),
            eq(viewerBossCandidates.streamerId, input.streamerId),
            eq(viewerBossCandidates.sourceBattleId, input.sourceBattleId),
            eq(battles.streamerId, input.streamerId),
            eq(battles.status, 'defeated'),
          ),
        )
        .for('update');
      if (candidate === undefined)
        throw new ViewerBossCandidateUnavailableError();
      const row = candidate.viewer_boss_candidates;
      if (row.status === 'accepted' && row.expiresAt > input.selectedAt) {
        return mapViewerBossCandidate(row);
      }
      if (row.status !== 'proposed' || row.expiresAt <= input.selectedAt) {
        throw new ViewerBossCandidateUnavailableError();
      }
      await transaction
        .update(viewerBossCandidates)
        .set({ status: 'declined', updatedAt: input.selectedAt })
        .where(
          and(
            eq(viewerBossCandidates.streamerId, input.streamerId),
            eq(viewerBossCandidates.status, 'accepted'),
          ),
        );
      const [selected] = await transaction
        .update(viewerBossCandidates)
        .set({
          status: 'accepted',
          selectedAt: input.selectedAt,
          updatedAt: input.selectedAt,
        })
        .where(eq(viewerBossCandidates.id, row.id))
        .returning();
      if (selected === undefined)
        throw new ViewerBossCandidateUnavailableError();
      return mapViewerBossCandidate(selected);
    });
  }

  public async getStreamerLeaderboard(
    streamerId: string,
    limit = 10,
    since?: string,
  ): Promise<readonly LeaderboardEntry[]> {
    const effectiveDamage = sql<string>`sum(${hits.effectiveDamage})::bigint`;
    const attemptedDamage = sql<string>`sum(${hits.attemptedDamage})::bigint`;
    const largestHit = sql<string>`max(${hits.effectiveDamage})::bigint`;
    const firstHitAt = sql<string>`min(${hits.occurredAt})`;
    const rows = await this.db
      .select({
        twitchUserId: battleParticipants.twitchUserId,
        displayName: sql<string>`(array_agg(${battleParticipants.displayNameSnapshot} order by ${hits.occurredAt} desc))[1]`,
        avatarUrl: sql<
          string | null
        >`(array_agg(${battleParticipants.avatarUrlSnapshot} order by ${hits.occurredAt} desc))[1]`,
        effectiveDamage,
        attemptedDamage,
        hitCount: sql<number>`count(*)::int`,
        largestHit,
        firstHitAt,
        isKillingBlow: sql<boolean>`bool_or(${hits.hpAfter} = 0)`,
      })
      .from(hits)
      .innerJoin(battles, eq(battles.id, hits.battleId))
      .innerJoin(
        battleParticipants,
        eq(battleParticipants.id, hits.participantId),
      )
      .where(
        since === undefined
          ? eq(battles.streamerId, streamerId)
          : and(
              eq(battles.streamerId, streamerId),
              gte(hits.occurredAt, since),
            ),
      )
      .groupBy(battleParticipants.twitchUserId)
      .orderBy(
        desc(effectiveDamage),
        desc(largestHit),
        asc(firstHitAt),
        asc(battleParticipants.twitchUserId),
      )
      .limit(Math.min(Math.max(limit, 1), 100));

    return rows.map((row, index) => ({
      rank: index + 1,
      participantId: row.twitchUserId,
      twitchUserId: row.twitchUserId,
      displayName: row.displayName,
      ...(row.avatarUrl === null ? {} : { avatarUrl: row.avatarUrl }),
      effectiveDamage: BigInt(row.effectiveDamage),
      attemptedDamage: BigInt(row.attemptedDamage),
      hitCount: row.hitCount,
      largestHit: BigInt(row.largestHit),
      isKillingBlow: row.isKillingBlow,
    }));
  }

  public async listRecentDamageEvents(
    streamerId: string,
    limit = 25,
    beforeId?: string,
  ): Promise<readonly RecentDamageEvent[]> {
    const [cursor] =
      beforeId === undefined
        ? []
        : await this.db
            .select({ occurredAt: hits.occurredAt })
            .from(hits)
            .innerJoin(battles, eq(battles.id, hits.battleId))
            .where(
              and(eq(hits.id, beforeId), eq(battles.streamerId, streamerId)),
            )
            .limit(1);
    if (beforeId !== undefined && cursor === undefined) return [];
    const rows = await this.db
      .select({
        id: hits.id,
        battleId: hits.battleId,
        bossSnapshot: battles.bossSnapshot,
        displayName: battleParticipants.displayNameSnapshot,
        source: hits.source,
        effectiveDamage: hits.effectiveDamage,
        occurredAt: hits.occurredAt,
      })
      .from(hits)
      .innerJoin(battles, eq(battles.id, hits.battleId))
      .innerJoin(
        battleParticipants,
        eq(battleParticipants.id, hits.participantId),
      )
      .where(
        and(
          eq(battles.streamerId, streamerId),
          cursor === undefined
            ? undefined
            : or(
                lt(hits.occurredAt, cursor.occurredAt),
                and(
                  eq(hits.occurredAt, cursor.occurredAt),
                  lt(hits.id, beforeId!),
                ),
              ),
        ),
      )
      .orderBy(desc(hits.occurredAt), desc(hits.id))
      .limit(Math.min(Math.max(limit, 1), 101));

    return rows.map((row) => ({
      id: row.id,
      battleId: row.battleId,
      bossName: row.bossSnapshot.name,
      displayName: row.displayName,
      source: parseDamageSource(row.source),
      effectiveDamage: row.effectiveDamage,
      occurredAt: row.occurredAt,
    }));
  }

  public async stopBattle(input: {
    battleId: string;
    streamerId: string;
    stoppedAt: string;
    expectedVersion?: bigint;
  }): Promise<BattleState | undefined> {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .select()
        .from(battles)
        .where(
          and(
            eq(battles.id, input.battleId),
            eq(battles.streamerId, input.streamerId),
          ),
        )
        .for('update');
      if (row === undefined) return undefined;

      const battle = mapBattle(row);
      if (
        input.expectedVersion !== undefined &&
        input.expectedVersion !== battle.version
      ) {
        throw new BattleVersionConflictError(battle.version);
      }
      const stopped = stopBattle(battle, input.stoppedAt);
      if (stopped === battle) return battle;

      await transaction
        .update(battles)
        .set({
          status: stopped.status,
          stoppedAt: stopped.stoppedAt,
          version: stopped.version,
        })
        .where(eq(battles.id, stopped.id));
      await transaction.insert(outboxEvents).values({
        id: randomUUID(),
        streamerId: stopped.streamerId,
        aggregateType: 'battle',
        aggregateId: stopped.id,
        aggregateVersion: stopped.version,
        eventType: 'battle.stopped.v1',
        schemaVersion: 1,
        payload: serializeForJson({
          type: 'battle.stopped.v1',
          battleId: stopped.id,
          battleVersion: stopped.version,
          battleSequence: stopped.sequence,
          stoppedAt: stopped.stoppedAt,
        }),
      });
      return stopped;
    });
  }

  public async applyDamage(
    command: ApplyStoredDamageCommand,
  ): Promise<ApplyStoredDamageResult> {
    const storedResult = await this.db.transaction(
      async (transaction): Promise<ApplyStoredDamageResult> => {
        const inboundEventId = command.persistedEvent?.id ?? randomUUID();
        if (command.persistedEvent === undefined) {
          const [claimedEvent] = await transaction
            .insert(inboundEvents)
            .values({
              id: inboundEventId,
              provider: command.provider,
              providerEventId: command.providerEventId,
              providerEventType: command.providerEventType,
              occurredAt: command.occurredAt,
              rawPayload: command.rawPayload,
            })
            .onConflictDoNothing({
              target: [inboundEvents.provider, inboundEvents.providerEventId],
            })
            .returning({ id: inboundEvents.id });
          if (claimedEvent === undefined) return { kind: 'duplicate' };
        } else {
          const [claimedEvent] = await transaction
            .select({ id: inboundEvents.id })
            .from(inboundEvents)
            .where(
              and(
                eq(inboundEvents.id, command.persistedEvent.id),
                eq(inboundEvents.lockedBy, command.persistedEvent.workerId),
                eq(inboundEvents.processingStatus, 'pending'),
              ),
            )
            .for('update');
          if (claimedEvent === undefined) return { kind: 'duplicate' };
        }

        const [battleRow] = await transaction
          .select()
          .from(battles)
          .where(eq(battles.id, command.battleId))
          .for('update');

        if (battleRow === undefined) {
          throw new Error('Battle was not found.');
        }

        const battle = mapBattle(battleRow);

        if (
          (battle.status === 'preparing' || battle.status === 'defeated') &&
          command.persistedEvent !== undefined &&
          command.paymentTransactionId === undefined
        ) {
          const [nextBoss] = await transaction
            .select({ id: bossTemplates.id })
            .from(bossTemplates)
            .where(
              and(
                eq(bossTemplates.streamerId, battle.streamerId),
                eq(bossTemplates.status, 'enabled'),
              ),
            )
            .limit(1);
          const [activeBattle] = await transaction
            .select({ id: battles.id })
            .from(battles)
            .where(
              and(
                eq(battles.streamerId, battle.streamerId),
                eq(battles.status, 'active'),
              ),
            )
            .limit(1);
          if (nextBoss !== undefined || activeBattle !== undefined) {
            throw new BattleTransitionPendingError();
          }
        }

        let publicDonorMessage: string | undefined;
        let paymentAmount:
          { amountMinor: bigint; currency: string } | undefined;
        if (command.paymentTransactionId !== undefined) {
          const [payment] = await transaction
            .select({
              id: paymentTransactions.id,
              battleId: paymentTransactions.battleId,
              status: paymentTransactions.status,
              amountMinor: paymentTransactions.amountMinor,
              currency: paymentTransactions.currency,
              donorMessage: paymentTransactions.donorMessage,
              donorShowPublicly: paymentTransactions.donorShowPublicly,
            })
            .from(paymentTransactions)
            .where(eq(paymentTransactions.id, command.paymentTransactionId))
            .for('update');
          if (
            payment === undefined ||
            payment.battleId !== battle.id ||
            payment.status !== 'succeeded'
          ) {
            throw new Error(
              'Payment transaction cannot apply damage to this battle.',
            );
          }
          paymentAmount = {
            amountMinor: payment.amountMinor,
            currency: payment.currency,
          };
          if (payment.donorShowPublicly && payment.donorMessage) {
            const [hidden] = await transaction
              .select({ id: hiddenDonorMessages.transactionId })
              .from(hiddenDonorMessages)
              .where(eq(hiddenDonorMessages.transactionId, payment.id));
            const [moderation] = await transaction
              .select({ document: streamerModerationSettings.document })
              .from(streamerModerationSettings)
              .where(
                eq(streamerModerationSettings.streamerId, battle.streamerId),
              );
            publicDonorMessage = hidden
              ? undefined
              : filterPublicMessage(
                  payment.donorMessage,
                  moderation?.document ?? defaultModerationFilters(),
                );
          }
        }

        if (
          command.paymentTransactionId === undefined &&
          command.provider === 'donation_alerts' &&
          command.providerEventType === 'donation.received.v1' &&
          command.calculation === 'rules' &&
          command.ruleInput.source === 'donation' &&
          typeof command.externalDonorMessage === 'string' &&
          command.externalDonorMessage.trim()
        ) {
          const [moderation] = await transaction
            .select({ document: streamerModerationSettings.document })
            .from(streamerModerationSettings)
            .where(
              eq(streamerModerationSettings.streamerId, battle.streamerId),
            );
          publicDonorMessage = filterPublicMessage(
            command.externalDonorMessage.slice(0, 2000).trim(),
            moderation?.document ?? defaultModerationFilters(),
          );
        }

        if (battle.status !== 'active') {
          if (command.paymentTransactionId !== undefined) {
            await transaction
              .update(paymentTransactions)
              .set({ finalDamage: 0n, updatedAt: command.appliedAt })
              .where(eq(paymentTransactions.id, command.paymentTransactionId));
          }
          await transaction
            .update(inboundEvents)
            .set({
              streamerId: battle.streamerId,
              processingStatus: 'processed',
              processingOutcome: 'ignored_battle_ended',
              processedAt: command.appliedAt,
              lockedAt: null,
              lockedBy: null,
              lastError: null,
            })
            .where(eq(inboundEvents.id, inboundEventId));

          return { kind: 'ignored_battle_ended', battle };
        }

        let damageRulesSnapshot = battleRow.damageRulesSnapshot;
        if (
          command.calculation === 'rules' &&
          command.ruleInput.source === 'channel_points'
        ) {
          const rewards = await transaction
            .select()
            .from(managedChannelPointRewards)
            .where(
              and(
                eq(managedChannelPointRewards.streamerId, battle.streamerId),
                eq(managedChannelPointRewards.desiredBattleId, battle.id),
                eq(managedChannelPointRewards.desiredEnabled, true),
                eq(managedChannelPointRewards.syncStatus, 'synchronized'),
                isNotNull(managedChannelPointRewards.twitchRewardId),
              ),
            );
          const updated = withSynchronizedRewardIds(
            damageRulesSnapshot,
            rewards,
          );
          if (
            JSON.stringify(updated.channelPointRewards) !==
            JSON.stringify(damageRulesSnapshot.channelPointRewards)
          ) {
            damageRulesSnapshot = updated;
            await transaction
              .update(battles)
              .set({ damageRulesSnapshot: updated })
              .where(eq(battles.id, battle.id));
          }
        }

        const resolvedDamage =
          command.calculation === 'rules'
            ? calculateDamage(
                restoreBattleDamageRules(damageRulesSnapshot),
                command.ruleInput,
              )
            : {
                source: command.source,
                matched: true as const,
                attemptedDamage: command.attemptedDamage,
              };

        if (!resolvedDamage.matched) {
          const outcome =
            resolvedDamage.reason === 'unknown_reward'
              ? 'ignored_unknown_reward'
              : 'ignored_no_matching_rule';
          await transaction
            .update(inboundEvents)
            .set({
              streamerId: battle.streamerId,
              processingStatus: 'processed',
              processingOutcome: outcome,
              processedAt: command.appliedAt,
              lockedAt: null,
              lockedBy: null,
              lastError: null,
            })
            .where(eq(inboundEvents.id, inboundEventId));
          return { kind: outcome, battle };
        }

        const proposedParticipantId = randomUUID();
        const [participant] = await transaction
          .insert(battleParticipants)
          .values({
            id: proposedParticipantId,
            battleId: battle.id,
            twitchUserId: command.twitchUserId,
            displayNameSnapshot: command.displayName,
            avatarUrlSnapshot: command.avatarUrl,
          })
          .onConflictDoUpdate({
            target: [
              battleParticipants.battleId,
              battleParticipants.twitchUserId,
            ],
            set: {
              displayNameSnapshot: command.displayName,
              avatarUrlSnapshot: command.avatarUrl,
            },
          })
          .returning({ id: battleParticipants.id });

        if (participant === undefined) {
          throw new Error('Participant could not be created.');
        }

        if (resolvedDamage.source === 'follow') {
          const [previousFollow] = await transaction
            .select({ id: hits.id })
            .from(hits)
            .where(
              and(
                eq(hits.battleId, battle.id),
                eq(hits.participantId, participant.id),
                eq(hits.source, 'follow'),
              ),
            )
            .limit(1);
          if (previousFollow !== undefined) {
            await transaction
              .update(inboundEvents)
              .set({
                streamerId: battle.streamerId,
                processingStatus: 'processed',
                processingOutcome: 'ignored_duplicate_actor_source',
                processedAt: command.appliedAt,
                lockedAt: null,
                lockedBy: null,
                lastError: null,
              })
              .where(eq(inboundEvents.id, inboundEventId));
            return { kind: 'ignored_duplicate_actor_source', battle };
          }
        }

        const hitId = randomUUID();
        const result = applyDamage(battle, {
          hitId,
          sourceEventId: inboundEventId,
          participantId: participant.id,
          source: resolvedDamage.source,
          attemptedDamage: resolvedDamage.attemptedDamage,
          occurredAt: command.occurredAt,
          appliedAt: command.appliedAt,
        });

        if (result.kind !== 'applied') {
          throw new Error('Active battle unexpectedly rejected damage.');
        }

        const defeated = result.battle.status === 'defeated';
        await transaction
          .update(battles)
          .set({
            status: result.battle.status,
            currentHp: result.battle.currentHp,
            version: result.battle.version,
            realtimeSequence: result.battle.sequence,
            defeatedAt: result.battle.defeatedAt,
            killingParticipantId: defeated ? participant.id : null,
          })
          .where(eq(battles.id, result.battle.id));

        await transaction.insert(hits).values({
          id: result.hit.id,
          battleId: result.hit.battleId,
          sequence: result.hit.sequence,
          inboundEventId,
          paymentTransactionId: command.paymentTransactionId,
          participantId: result.hit.participantId,
          source: result.hit.source,
          attemptedDamage: result.hit.attemptedDamage,
          effectiveDamage: result.hit.effectiveDamage,
          overkillDamage: result.hit.overkillDamage,
          hpBefore: result.hit.hpBefore,
          hpAfter: result.hit.hpAfter,
          occurredAt: result.hit.occurredAt,
          appliedAt: result.hit.appliedAt,
        });

        if (command.paymentTransactionId !== undefined) {
          await transaction
            .update(paymentTransactions)
            .set({
              finalDamage: result.hit.effectiveDamage,
              updatedAt: command.appliedAt,
            })
            .where(eq(paymentTransactions.id, command.paymentTransactionId));
        }

        await transaction
          .update(battleParticipants)
          .set({
            effectiveDamage: sql`${battleParticipants.effectiveDamage} + ${result.hit.effectiveDamage}`,
            attemptedDamage: sql`${battleParticipants.attemptedDamage} + ${result.hit.attemptedDamage}`,
            hitCount: sql`${battleParticipants.hitCount} + 1`,
            largestHit: sql`greatest(${battleParticipants.largestHit}, ${result.hit.effectiveDamage})`,
            firstHitAt: sql`coalesce(${battleParticipants.firstHitAt}, ${result.hit.appliedAt})`,
            lastHitAt: result.hit.appliedAt,
            isKillingBlow: defeated,
            version: sql`${battleParticipants.version} + 1`,
          })
          .where(eq(battleParticipants.id, participant.id));

        if (result.battle.bossTemplateId !== null) {
          await transaction
            .update(bossProgress)
            .set({
              lifetimeDamageReceived: sql`${bossProgress.lifetimeDamageReceived} + ${result.hit.effectiveDamage}`,
              version: sql`${bossProgress.version} + 1`,
              updatedAt: result.hit.appliedAt,
            })
            .where(
              eq(bossProgress.bossTemplateId, result.battle.bossTemplateId),
            );
        }

        if (defeated) {
          await createViewerBossCandidates(transaction, {
            battleId: result.battle.id,
            streamerId: result.battle.streamerId,
            killingParticipantId: participant.id,
            defeatedAt: command.appliedAt,
          });
          if (result.battle.mode === 'custom_boss') {
            await this.advanceBoss(transaction, result.battle);
          }
        }

        await transaction.insert(outboxEvents).values(
          result.events.map((event) => ({
            id: randomUUID(),
            streamerId: result.battle.streamerId,
            aggregateType: 'battle',
            aggregateId: result.battle.id,
            aggregateVersion: result.battle.version,
            eventType: event.type,
            schemaVersion: 1,
            payload: serializeForJson(
              event.type === 'battle.hit.v1'
                ? {
                    ...event,
                    hit: {
                      ...event.hit,
                      ...(paymentAmount === undefined ? {} : paymentAmount),
                      ...(command.calculation === 'rules' &&
                      command.ruleInput.source === 'donation'
                        ? {
                            amountMinor: command.ruleInput.amountMinor,
                            currency: command.ruleInput.currency
                              .trim()
                              .toUpperCase(),
                          }
                        : {}),
                    },
                    ...(publicDonorMessage === undefined
                      ? {}
                      : { donorMessage: publicDonorMessage }),
                    actor: {
                      participantId: participant.id,
                      twitchUserId: command.twitchUserId,
                      displayName: command.displayName,
                      ...(command.avatarUrl === undefined
                        ? {}
                        : { avatarUrl: command.avatarUrl }),
                    },
                  }
                : event,
            ),
          })),
        );

        await transaction
          .update(inboundEvents)
          .set({
            streamerId: battle.streamerId,
            processingStatus: 'processed',
            processingOutcome: defeated ? 'applied_defeating_hit' : 'applied',
            relatedHitId: hitId,
            processedAt: command.appliedAt,
            lockedAt: null,
            lockedBy: null,
            lastError: null,
          })
          .where(eq(inboundEvents.id, inboundEventId));

        return {
          kind: 'applied',
          battle: result.battle,
          effectiveDamage: result.hit.effectiveDamage,
          defeated,
        };
      },
    );

    if (storedResult.kind === 'applied' && storedResult.defeated) {
      await this.startNextBossAfterDefeat(storedResult.battle).catch(
        () => undefined,
      );
    }
    return storedResult;
  }

  public async listUnadvancedDefeatedBattleIds(
    limit = 50,
    afterBattleId?: string,
  ): Promise<readonly string[]> {
    const rows = await this.db.execute(sql<{ id: string }>`
      select latest.id
      from (
        select
          ${battles.id} as id,
          ${battles.status} as status,
          row_number() over (
            partition by ${battles.streamerId}
            order by ${battles.createdAt} desc, ${battles.id} desc
          ) as position
        from ${battles}
      ) latest
      where latest.position = 1 and latest.status = 'defeated'
        ${afterBattleId === undefined ? sql`` : sql`and latest.id > ${afterBattleId}::uuid`}
      order by latest.id
      limit ${Math.min(Math.max(limit, 1), 100)}
    `);
    return rows.map((row) => {
      if (typeof row !== 'object' || row === null || !('id' in row)) {
        throw new Error('Defeated battle query returned an invalid row.');
      }
      const id = row.id;
      if (typeof id !== 'string') {
        throw new Error('Defeated battle query returned an invalid id.');
      }
      return id;
    });
  }

  public async recoverDefeatedBattle(battleId: string): Promise<boolean> {
    const [row] = await this.db
      .select()
      .from(battles)
      .where(eq(battles.id, battleId));
    if (row === undefined || row.status !== 'defeated') return false;
    const [latest] = await this.db
      .select({ id: battles.id })
      .from(battles)
      .where(eq(battles.streamerId, row.streamerId))
      .orderBy(desc(battles.createdAt), desc(battles.id))
      .limit(1);
    if (latest?.id !== battleId) return false;
    return this.startNextBossAfterDefeat(mapBattle(row));
  }

  public async recoverLatestDefeatedBattle(
    streamerId: string,
  ): Promise<boolean> {
    const [latest] = await this.db
      .select({ id: battles.id, status: battles.status })
      .from(battles)
      .where(eq(battles.streamerId, streamerId))
      .orderBy(desc(battles.createdAt), desc(battles.id))
      .limit(1);
    if (latest?.status !== 'defeated') return false;
    return this.recoverDefeatedBattle(latest.id);
  }

  private async startNextBossAfterDefeat(
    battle: BattleState,
  ): Promise<boolean> {
    if (await this.startAcceptedViewerBossAfterDefeat(battle)) return true;

    const [defeatedRow] =
      battle.mode === 'viewer_boss'
        ? await this.db
            .select({ bossSnapshot: battles.bossSnapshot })
            .from(battles)
            .where(eq(battles.id, battle.id))
        : [];
    const queueAfterBossTemplateId =
      battle.bossTemplateId ??
      defeatedRow?.bossSnapshot.queueAfterBossTemplateId;
    const library = await this.db
      .select({
        id: bossTemplates.id,
        appearance: bossTemplates.appearance,
        status: bossTemplates.status,
      })
      .from(bossTemplates)
      .where(
        and(
          eq(bossTemplates.streamerId, battle.streamerId),
          or(
            eq(bossTemplates.status, 'enabled'),
            queueAfterBossTemplateId === undefined
              ? undefined
              : eq(bossTemplates.id, queueAfterBossTemplateId),
          ),
        ),
      )
      .orderBy(
        asc(bossTemplates.displayOrder),
        asc(bossTemplates.createdAt),
        asc(bossTemplates.id),
      );
    if (library.length === 0) return false;

    const currentIndex = library.findIndex(
      (boss) => boss.id === queueAfterBossTemplateId,
    );
    const nextIndex =
      currentIndex < 0 ? 0 : (currentIndex + 1) % library.length;
    const [moderation] = await this.db
      .select({ document: streamerModerationSettings.document })
      .from(streamerModerationSettings)
      .where(eq(streamerModerationSettings.streamerId, battle.streamerId));
    const nextBoss = Array.from(
      { length: library.length },
      (_, offset) => library[(nextIndex + offset) % library.length],
    ).find(
      (boss) =>
        boss !== undefined &&
        boss.status === 'enabled' &&
        bossContentAllowed(
          boss.appearance.content,
          moderation?.document.contentPolicy,
        ),
    );
    if (nextBoss === undefined) return false;

    try {
      await this.startBattle({
        streamerId: battle.streamerId,
        bossTemplateId: nextBoss.id,
        startedAt: battle.defeatedAt ?? new Date().toISOString(),
      });
      return true;
    } catch (error) {
      if (!(error instanceof ActiveBattleExistsError)) throw error;
      return false;
    }
  }

  private async startAcceptedViewerBossAfterDefeat(
    defeatedBattle: BattleState,
  ): Promise<boolean> {
    try {
      return await this.db.transaction(async (transaction) => {
        const [streamer] = await transaction
          .select({
            id: streamers.id,
            enabled: streamers.viewerBossEnabled,
            maximumHp: streamers.viewerBossMaximumHp,
            appearanceTemplateId: streamers.viewerBossTemplateId,
          })
          .from(streamers)
          .where(eq(streamers.id, defeatedBattle.streamerId))
          .for('update');
        if (streamer === undefined || !streamer.enabled) return false;

        const [appearanceTemplate] =
          streamer.appearanceTemplateId === null
            ? []
            : await transaction
                .select()
                .from(bossTemplates)
                .where(
                  and(
                    eq(bossTemplates.id, streamer.appearanceTemplateId),
                    eq(bossTemplates.streamerId, streamer.id),
                    eq(bossTemplates.status, 'enabled'),
                  ),
                );
        if (streamer.appearanceTemplateId !== null && !appearanceTemplate)
          return false;
        if (appearanceTemplate) {
          const [moderation] = await transaction
            .select({ document: streamerModerationSettings.document })
            .from(streamerModerationSettings)
            .where(eq(streamerModerationSettings.streamerId, streamer.id));
          if (
            !bossContentAllowed(
              appearanceTemplate.appearance.content,
              moderation?.document.contentPolicy,
            )
          )
            return false;
        }
        const viewerBossBar = appearanceTemplate?.bossBarTemplateId
          ? await loadPublishedBossBar(
              transaction,
              streamer.id,
              appearanceTemplate.bossBarTemplateId,
            )
          : undefined;

        const now = new Date().toISOString();
        const [candidate] = await transaction
          .select()
          .from(viewerBossCandidates)
          .where(
            and(
              eq(viewerBossCandidates.streamerId, defeatedBattle.streamerId),
              eq(viewerBossCandidates.status, 'accepted'),
              gt(viewerBossCandidates.expiresAt, now),
            ),
          )
          .for('update');
        if (candidate === undefined) return false;

        const [defeatedRow] = await transaction
          .select({ bossSnapshot: battles.bossSnapshot })
          .from(battles)
          .where(eq(battles.id, defeatedBattle.id));
        if (defeatedRow === undefined) return false;
        const queueAfterBossTemplateId =
          defeatedBattle.bossTemplateId ??
          defeatedRow.bossSnapshot.queueAfterBossTemplateId;
        const battle = startViewerBattle({
          battleId: randomUUID(),
          streamerId: defeatedBattle.streamerId,
          viewerTwitchUserId: candidate.twitchUserId,
          maximumHp: streamer.maximumHp,
          startedAt: now,
        });
        const [legacyTemplate] =
          queueAfterBossTemplateId === undefined
            ? []
            : await transaction
                .select({ damageProfileId: bossTemplates.damageProfileId })
                .from(bossTemplates)
                .where(eq(bossTemplates.id, queueAfterBossTemplateId));
        const damageConfiguration = await loadChannelDamageConfiguration(
          transaction,
          battle.streamerId,
          legacyTemplate?.damageProfileId,
        );
        await transaction.insert(battles).values({
          id: battle.id,
          streamerId: battle.streamerId,
          bossTemplateId: null,
          mode: battle.mode,
          viewerTwitchUserId: candidate.twitchUserId,
          status: battle.status,
          level: battle.level,
          maximumHp: battle.maximumHp,
          currentHp: battle.currentHp,
          bossSnapshot: {
            bossTemplateId: null,
            viewerTwitchUserId: candidate.twitchUserId,
            ...(candidate.avatarUrlSnapshot === null
              ? {}
              : { viewerAvatarUrl: candidate.avatarUrlSnapshot }),
            ...(queueAfterBossTemplateId === undefined
              ? {}
              : { queueAfterBossTemplateId }),
            name: candidate.displayNameSnapshot,
            ...(appearanceTemplate
              ? { appearance: appearanceTemplate.appearance }
              : {}),
            ...(viewerBossBar ? { bossBar: viewerBossBar } : {}),
            description: null,
            level: battle.level,
            maximumHp: battle.maximumHp.toString(),
          },
          damageRulesSnapshot: storedDamageSnapshot(damageConfiguration),
          startedAt: battle.startedAt,
          version: battle.version,
          realtimeSequence: battle.sequence,
        });
        await prepareManagedRewards(transaction, {
          battleId: battle.id,
          streamerId: battle.streamerId,
          tiers: damageConfiguration.channelPointTiers,
          now,
        });
        await recordBattleStarted(transaction, battle);
        await transaction
          .update(viewerBossCandidates)
          .set({ status: 'used', updatedAt: now })
          .where(eq(viewerBossCandidates.id, candidate.id));
        return true;
      });
    } catch (error) {
      if (isPostgresConstraint(error, 'battles_one_open_per_streamer_unique')) {
        return false;
      }
      throw error;
    }
  }

  private async advanceBoss(
    transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
    battle: BattleState,
  ): Promise<void> {
    if (battle.mode !== 'custom_boss' || battle.bossTemplateId === null) {
      throw new TypeError('Only custom bosses have progression.');
    }
    const [progressRow] = await transaction
      .select()
      .from(bossProgress)
      .where(eq(bossProgress.bossTemplateId, battle.bossTemplateId))
      .for('update');

    if (progressRow === undefined) {
      throw new Error('Boss progress was not found.');
    }

    const result = advanceBossAfterDefeat(
      {
        bossTemplateId: progressRow.bossTemplateId,
        currentLevel: progressRow.currentLevel,
        defeatedCount: progressRow.defeatedCount,
        highestLevelReached: progressRow.highestLevelReached,
      },
      battle,
    );

    const [inserted] = await transaction
      .insert(bossLevelAdvancements)
      .values(result.advancement)
      .onConflictDoNothing({ target: bossLevelAdvancements.battleId })
      .returning({ battleId: bossLevelAdvancements.battleId });

    if (inserted === undefined) {
      return;
    }

    await transaction
      .update(bossProgress)
      .set({
        currentLevel: result.progress.currentLevel,
        defeatedCount: result.progress.defeatedCount,
        highestLevelReached: result.progress.highestLevelReached,
        version: sql`${bossProgress.version} + 1`,
        updatedAt: battle.defeatedAt,
      })
      .where(eq(bossProgress.bossTemplateId, battle.bossTemplateId));
  }
}

async function loadPublishedBossBar(
  transaction: Parameters<Parameters<Database['transaction']>[0]>[0],
  streamerId: string,
  templateId: string,
) {
  const [template] = await transaction
    .select({ publishedRevision: bossBarTemplates.publishedRevision })
    .from(bossBarTemplates)
    .where(
      and(
        eq(bossBarTemplates.id, templateId),
        eq(bossBarTemplates.streamerId, streamerId),
        eq(bossBarTemplates.status, 'active'),
      ),
    )
    .for('key share');
  if (template?.publishedRevision === null || template === undefined) {
    throw new Error('Boss bar template has no active published revision.');
  }
  const [revision] = await transaction
    .select({ document: bossBarTemplateRevisions.document })
    .from(bossBarTemplateRevisions)
    .where(
      and(
        eq(bossBarTemplateRevisions.templateId, templateId),
        eq(bossBarTemplateRevisions.revision, template.publishedRevision),
        eq(bossBarTemplateRevisions.state, 'published'),
      ),
    );
  if (revision === undefined) {
    throw new Error('Published boss bar revision is missing.');
  }
  return {
    templateId,
    revision: template.publishedRevision,
    document: revision.document,
  };
}

type DatabaseTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

type ChannelPointTierSnapshot = Readonly<{
  rewardSlot: number;
  cost: bigint;
  damage: bigint;
  managedTitle: string;
}>;

function storedDamageSnapshot(configuration: {
  rules: BattleDamageRules;
  channelPointTiers: readonly ChannelPointTierSnapshot[];
}): StoredBattleDamageRules {
  return withChannelPointTitles(
    storeBattleDamageRules({
      ...configuration.rules,
      channelPointRewards: configuration.channelPointTiers.map((tier) => ({
        twitchRewardId: `pending-${tier.rewardSlot}`,
        cost: tier.cost,
        damage: tier.damage,
      })),
    }),
    configuration.channelPointTiers,
  );
}

function withChannelPointTitles(
  snapshot: StoredBattleDamageRules,
  tiers: readonly ChannelPointTierSnapshot[],
): StoredBattleDamageRules {
  return {
    ...snapshot,
    channelPointRewards: snapshot.channelPointRewards.map((reward, index) => {
      const title = tiers[index]?.managedTitle;
      const rewardSlot = tiers[index]?.rewardSlot;
      return {
        ...reward,
        ...(title === undefined ? {} : { title }),
        ...(rewardSlot === undefined ? {} : { rewardSlot }),
      };
    }),
  };
}

function withSynchronizedRewardIds(
  snapshot: StoredBattleDamageRules,
  rewards: readonly (typeof managedChannelPointRewards.$inferSelect)[],
): StoredBattleDamageRules {
  const bySlot = new Map(rewards.map((reward) => [reward.rewardSlot, reward]));
  return {
    ...snapshot,
    channelPointRewards: snapshot.channelPointRewards.map((tier) => {
      const pendingSlot = /^pending-(\d+)$/.exec(tier.twitchRewardId);
      const rewardSlot =
        tier.rewardSlot ??
        (pendingSlot === null ? undefined : Number(pendingSlot[1]));
      const reward =
        rewardSlot === undefined ? undefined : bySlot.get(rewardSlot);
      return rewardSlot !== undefined &&
        reward?.twitchRewardId !== null &&
        reward !== undefined &&
        reward.desiredCost !== null &&
        reward.desiredCost.toString() === tier.cost
        ? { ...tier, rewardSlot, twitchRewardId: reward.twitchRewardId }
        : tier;
    }),
  };
}

async function loadChannelDamageConfiguration(
  transaction: DatabaseTransaction,
  streamerId: string,
  legacyDamageProfileId?: string,
) {
  const [binding] = await transaction
    .select({ damageProfileId: streamerDamageProfiles.damageProfileId })
    .from(streamerDamageProfiles)
    .where(eq(streamerDamageProfiles.streamerId, streamerId));
  if (binding === undefined) {
    if (legacyDamageProfileId === undefined) {
      throw new Error('Channel damage profile was not configured.');
    }
    return loadDamageConfiguration(transaction, legacyDamageProfileId);
  }
  return loadDamageConfiguration(transaction, binding.damageProfileId);
}

async function loadDamageConfiguration(
  transaction: DatabaseTransaction,
  damageProfileId: string,
): Promise<{
  rules: BattleDamageRules;
  channelPointTiers: readonly Readonly<{
    rewardSlot: number;
    cost: bigint;
    damage: bigint;
    managedTitle: string;
  }>[];
}> {
  const [profile] = await transaction
    .select()
    .from(damageProfiles)
    .where(eq(damageProfiles.id, damageProfileId));
  if (profile === undefined || profile.status !== 'enabled') {
    throw new Error('Enabled damage profile was not found.');
  }

  const [bands, rewards, subscriptionRules] = await Promise.all([
    transaction
      .select()
      .from(donationDamageBands)
      .where(eq(donationDamageBands.damageProfileId, damageProfileId))
      .orderBy(
        asc(donationDamageBands.currency),
        asc(donationDamageBands.minimumAmountMinor),
      ),
    transaction
      .select()
      .from(channelPointDamageRules)
      .where(eq(channelPointDamageRules.damageProfileId, damageProfileId))
      .orderBy(asc(channelPointDamageRules.displayOrder)),
    transaction
      .select()
      .from(subscriptionDamageRules)
      .where(eq(subscriptionDamageRules.damageProfileId, damageProfileId)),
  ]);

  const emptyTiers = () => ({ tier1: 0n, tier2: 0n, tier3: 0n });
  const bySource = {
    subscription: emptyTiers(),
    resubscription: emptyTiers(),
    gift_subscription: emptyTiers(),
  };
  for (const rule of subscriptionRules) {
    if (!isSubscriptionSource(rule.source) || !isSubscriptionTier(rule.tier)) {
      throw new Error('Stored subscription damage rule is invalid.');
    }
    bySource[rule.source][rule.tier] = rule.damage;
  }

  return {
    rules: {
      donationBands: bands.map((band) => ({
        currency: band.currency,
        minimumAmountMinor: band.minimumAmountMinor,
        ...(band.maximumAmountMinor === null
          ? {}
          : { maximumAmountMinor: band.maximumAmountMinor }),
        damage: band.damage,
      })),
      channelPointRewards: [],
      followDamage: profile.followDamage,
      subscriptionDamageByTier: bySource.subscription,
      resubscriptionDamageByTier: bySource.resubscription,
      giftSubscriptionDamageByTier: bySource.gift_subscription,
    },
    channelPointTiers: rewards.map((reward) => ({
      rewardSlot: reward.rewardSlot,
      cost: reward.cost,
      damage: reward.damage,
      managedTitle: reward.managedTitle,
    })),
  };
}

async function prepareManagedRewards(
  transaction: DatabaseTransaction,
  input: {
    battleId: string;
    streamerId: string;
    tiers: readonly Readonly<{
      rewardSlot: number;
      cost: bigint;
      damage: bigint;
      managedTitle: string;
    }>[];
    now: string;
  },
): Promise<void> {
  for (const tier of input.tiers) {
    await transaction
      .insert(managedChannelPointRewards)
      .values({
        id: randomUUID(),
        streamerId: input.streamerId,
        rewardSlot: tier.rewardSlot,
        desiredBattleId: input.battleId,
        desiredTitle: tier.managedTitle,
        desiredPrompt: `Deal ${tier.damage.toString()} damage.`,
        desiredCost: tier.cost,
        desiredEnabled: true,
        syncStatus: 'pending_create',
        availableAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: [
          managedChannelPointRewards.streamerId,
          managedChannelPointRewards.rewardSlot,
        ],
        set: {
          desiredBattleId: input.battleId,
          desiredTitle: tier.managedTitle,
          desiredPrompt: `Deal ${tier.damage.toString()} damage.`,
          desiredCost: tier.cost,
          desiredEnabled: true,
          syncStatus: sql`case when ${managedChannelPointRewards.twitchRewardId} is null then 'pending_create' else 'pending_update' end`,
          availableAt: input.now,
          lastError: null,
          updatedAt: input.now,
        },
      });
  }

  const slots = input.tiers.map((tier) => tier.rewardSlot);
  await transaction
    .update(managedChannelPointRewards)
    .set({
      desiredBattleId: input.battleId,
      desiredEnabled: false,
      syncStatus: 'pending_update',
      availableAt: input.now,
      lastError: null,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(managedChannelPointRewards.streamerId, input.streamerId),
        notInArray(managedChannelPointRewards.rewardSlot, slots),
      ),
    );
}

async function recordBattleStarted(
  transaction: DatabaseTransaction,
  battle: BattleState,
): Promise<void> {
  await transaction.insert(outboxEvents).values({
    id: randomUUID(),
    streamerId: battle.streamerId,
    aggregateType: 'battle',
    aggregateId: battle.id,
    aggregateVersion: battle.version,
    eventType: 'battle.started.v1',
    schemaVersion: 1,
    payload: serializeForJson({ type: 'battle.started.v1', battle }),
  });
  if (battle.bossTemplateId === null) return;
  await transaction
    .update(bossProgress)
    .set({
      battleCount: sql`${bossProgress.battleCount} + 1`,
      lastBattleId: battle.id,
      lastBattleAt: battle.startedAt,
      version: sql`${bossProgress.version} + 1`,
      updatedAt: battle.startedAt,
    })
    .where(eq(bossProgress.bossTemplateId, battle.bossTemplateId));
}

async function createViewerBossCandidates(
  transaction: DatabaseTransaction,
  input: {
    battleId: string;
    streamerId: string;
    killingParticipantId: string;
    defeatedAt: string;
  },
): Promise<void> {
  const [streamer] = await transaction
    .select({
      twitchBroadcasterId: streamers.twitchBroadcasterId,
      enabled: streamers.viewerBossEnabled,
    })
    .from(streamers)
    .where(eq(streamers.id, input.streamerId));
  if (streamer === undefined || !streamer.enabled) return;
  const eligible = and(
    eq(battleParticipants.battleId, input.battleId),
    gt(battleParticipants.effectiveDamage, 0n),
    sql`${battleParticipants.twitchUserId} ~ '^[0-9]{1,30}$'`,
    streamer?.twitchBroadcasterId === null ||
      streamer?.twitchBroadcasterId === undefined
      ? undefined
      : ne(battleParticipants.twitchUserId, streamer.twitchBroadcasterId),
  );
  const [top] = await transaction
    .select()
    .from(battleParticipants)
    .where(eligible)
    .orderBy(
      desc(battleParticipants.effectiveDamage),
      desc(battleParticipants.largestHit),
      asc(battleParticipants.firstHitAt),
      asc(battleParticipants.id),
    )
    .limit(1);
  const [killing] = await transaction
    .select()
    .from(battleParticipants)
    .where(and(eligible, eq(battleParticipants.id, input.killingParticipantId)))
    .limit(1);
  const [random] = await transaction
    .select()
    .from(battleParticipants)
    .where(eligible)
    .orderBy(sql`random()`)
    .limit(1);
  const candidates = [
    { rule: 'top_damage', participant: top },
    { rule: 'killing_blow', participant: killing },
    { rule: 'random_participant', participant: random },
  ] as const;
  const expiresAt = new Date(
    Date.parse(input.defeatedAt) + 7 * 24 * 60 * 60 * 1_000,
  ).toISOString();
  for (const candidate of candidates) {
    const participant = candidate.participant;
    if (participant === undefined) continue;
    await transaction
      .insert(viewerBossCandidates)
      .values({
        id: randomUUID(),
        streamerId: input.streamerId,
        sourceBattleId: input.battleId,
        participantId: participant.id,
        twitchUserId: participant.twitchUserId,
        displayNameSnapshot: participant.displayNameSnapshot,
        avatarUrlSnapshot: participant.avatarUrlSnapshot,
        selectionRule: candidate.rule,
        score: participant.effectiveDamage,
        status: 'proposed',
        expiresAt,
        createdAt: input.defeatedAt,
        updatedAt: input.defeatedAt,
      })
      .onConflictDoNothing();
  }
}

function mapViewerBossCandidate(
  row: typeof viewerBossCandidates.$inferSelect,
): ViewerBossCandidate {
  if (
    row.selectionRule !== 'top_damage' &&
    row.selectionRule !== 'killing_blow' &&
    row.selectionRule !== 'random_participant' &&
    row.selectionRule !== 'random_active_chatter' &&
    row.selectionRule !== 'manual'
  ) {
    throw new Error('Stored viewer boss candidate rule is invalid.');
  }
  if (
    row.status !== 'proposed' &&
    row.status !== 'accepted' &&
    row.status !== 'declined' &&
    row.status !== 'expired' &&
    row.status !== 'used'
  ) {
    throw new Error('Stored viewer boss candidate status is invalid.');
  }
  return {
    id: row.id,
    sourceBattleId: row.sourceBattleId,
    twitchUserId: row.twitchUserId,
    displayName: row.displayNameSnapshot,
    ...(row.avatarUrlSnapshot === null
      ? {}
      : { avatarUrl: row.avatarUrlSnapshot }),
    selectionRule: row.selectionRule,
    score: row.score,
    status:
      (row.status === 'proposed' || row.status === 'accepted') &&
      row.expiresAt <= new Date().toISOString()
        ? 'expired'
        : row.status,
    expiresAt: row.expiresAt,
    ...(row.selectedAt === null ? {} : { selectedAt: row.selectedAt }),
  };
}

type BattleRow = typeof battles.$inferSelect;

function mapBattle(row: BattleRow): BattleState {
  return {
    id: row.id,
    streamerId: row.streamerId,
    mode: parseBattleMode(row.mode),
    bossTemplateId: row.bossTemplateId,
    ...(row.viewerTwitchUserId === null
      ? {}
      : { viewerTwitchUserId: row.viewerTwitchUserId }),
    level: row.level,
    status: parseBattleStatus(row.status),
    maximumHp: row.maximumHp,
    currentHp: row.currentHp,
    version: row.version,
    sequence: row.realtimeSequence,
    startedAt: row.startedAt,
    ...(row.defeatedAt === null ? {} : { defeatedAt: row.defeatedAt }),
    ...(row.stoppedAt === null ? {} : { stoppedAt: row.stoppedAt }),
  };
}

function isSubscriptionSource(
  value: string,
): value is 'subscription' | 'resubscription' | 'gift_subscription' {
  return (
    value === 'subscription' ||
    value === 'resubscription' ||
    value === 'gift_subscription'
  );
}

function isSubscriptionTier(
  value: string,
): value is 'tier1' | 'tier2' | 'tier3' {
  return value === 'tier1' || value === 'tier2' || value === 'tier3';
}

function parseBattleMode(value: string): BattleState['mode'] {
  if (value === 'custom_boss' || value === 'viewer_boss') return value;
  throw new Error(`Unsupported battle mode: ${value}.`);
}

function parseBattleStatus(value: string): BattleState['status'] {
  if (
    value === 'preparing' ||
    value === 'active' ||
    value === 'defeated' ||
    value === 'stopped'
  ) {
    return value;
  }
  throw new Error(`Stored battle status is invalid: ${value}`);
}

function parseDamageSource(value: string): DamageSource {
  switch (value) {
    case 'channel_points':
    case 'donation':
    case 'follow':
    case 'subscription':
    case 'resubscription':
    case 'gift_subscription':
      return value;
    default:
      throw new TypeError(`Unsupported damage source: ${value}`);
  }
}

function serializeForJson(event: unknown): unknown {
  return JSON.parse(
    JSON.stringify(event, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    ),
  ) as unknown;
}

function isPostgresConstraint(error: unknown, constraint: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as {
    code?: unknown;
    constraint_name?: unknown;
    cause?: unknown;
  };
  if (candidate.code === '23505' && candidate.constraint_name === constraint) {
    return true;
  }
  return isPostgresConstraint(candidate.cause, constraint);
}
