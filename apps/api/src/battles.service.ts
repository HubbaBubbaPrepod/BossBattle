import {
  ConflictException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { DamageSource } from '@boss-battle/domain';
import {
  ActiveBattleExistsError,
  BossContentBlockedError,
  BattleVersionConflictError,
  ViewerBossCandidateUnavailableError,
  type StoredBossAppearance,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';

export type SimulateDamageInput = Readonly<{
  providerEventId: string;
  twitchUserId: string;
  displayName: string;
  avatarUrl?: string;
  source: DamageSource;
  attemptedDamage: bigint;
  occurredAt: string;
}>;

@Injectable()
export class BattlesService {
  public constructor(private readonly database: DatabaseService) {}

  public async getViewerBossSettings(streamerId: string) {
    const settings =
      await this.database.battleStore.getViewerBossSettings(streamerId);
    if (settings === undefined) throw new NotFoundException();
    return {
      ...settings,
      maximumHp: settings.maximumHp.toString(),
      version: settings.version.toString(),
    };
  }

  public async updateViewerBossSettings(
    streamerId: string,
    input: {
      enabled: boolean;
      maximumHp: bigint;
      appearanceTemplateId?: string | null;
      expectedVersion: bigint;
    },
  ) {
    try {
      const settings = await this.database.battleStore.updateViewerBossSettings(
        { ...input, streamerId, now: new Date().toISOString() },
      );
      return {
        ...settings,
        maximumHp: settings.maximumHp.toString(),
        version: settings.version.toString(),
      };
    } catch (error) {
      if (
        error instanceof RangeError ||
        error instanceof BossContentBlockedError
      )
        throw new BadRequestException({
          code: 'viewer_boss_appearance_unavailable',
          message:
            'Choose an available appearance template allowed by your moderation settings.',
        });
      if (error instanceof BattleVersionConflictError)
        throw new ConflictException({
          code: 'viewer_boss_settings_conflict',
          message: 'Settings changed. Reload before saving.',
        });
      throw error;
    }
  }

  public async getBattle(streamerId: string, battleId: string) {
    const battle = await this.database.battleStore.getBattleForStreamer(
      battleId,
      streamerId,
    );
    if (battle === undefined) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'battle_not_found',
        message: 'Battle was not found.',
      });
    }

    return serializeBattle(battle);
  }

  public async getActiveBattle(streamerId: string) {
    const battle =
      await this.database.battleStore.getActiveBattleView(streamerId);
    return battle === undefined ? null : serializeBattle(battle);
  }

  public async listRecentDamageEvents(
    streamerId: string,
    limit: number,
    beforeId?: string,
  ) {
    const events = await this.database.battleStore.listRecentDamageEvents(
      streamerId,
      limit + 1,
      beforeId,
    );
    const page = events.slice(0, limit);
    return {
      items: page.map((event) => ({
        ...event,
        effectiveDamage: event.effectiveDamage.toString(),
      })),
      nextCursor: events.length > limit ? page.at(-1)!.id : null,
    };
  }

  public async startBattle(streamerId: string, bossTemplateId: string) {
    try {
      const battle = await this.database.battleStore.startBattle({
        streamerId,
        bossTemplateId,
        startedAt: new Date().toISOString(),
      });
      return serializeBattle(battle);
    } catch (error) {
      if (error instanceof BossContentBlockedError)
        throw new BadRequestException({
          code: 'boss_content_blocked',
          message: error.message,
        });
      if (error instanceof ActiveBattleExistsError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'active_battle_exists',
          message: error.message,
        });
      }
      throw error;
    }
  }

  public async stopBattle(
    streamerId: string,
    battleId: string,
    expectedVersion?: bigint,
  ) {
    try {
      const battle = await this.database.battleStore.stopBattle({
        streamerId,
        battleId,
        stoppedAt: new Date().toISOString(),
        ...(expectedVersion === undefined ? {} : { expectedVersion }),
      });
      if (battle === undefined) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'battle_not_found',
          message: 'Battle was not found.',
        });
      }
      return serializeBattle(battle);
    } catch (error) {
      if (error instanceof BattleVersionConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'battle_version_conflict',
          message: error.message,
          currentVersion: error.currentVersion.toString(),
        });
      }
      throw error;
    }
  }

  public async getLeaderboard(
    streamerId: string,
    battleId: string,
    limit: number,
  ) {
    const battle = await this.database.battleStore.getBattleForStreamer(
      battleId,
      streamerId,
    );
    if (battle === undefined) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'battle_not_found',
        message: 'Battle was not found.',
      });
    }

    const entries = await this.database.battleStore.getLeaderboard(
      battleId,
      limit,
    );
    return {
      battleId,
      battleVersion: battle.version.toString(),
      entries: entries.map((entry) => ({
        ...entry,
        effectiveDamage: entry.effectiveDamage.toString(),
        attemptedDamage: entry.attemptedDamage.toString(),
        largestHit: entry.largestHit.toString(),
      })),
    };
  }

  public async getViewerBossCandidates(streamerId: string, battleId: string) {
    const battle = await this.database.battleStore.getBattleForStreamer(
      battleId,
      streamerId,
    );
    if (battle === undefined) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'battle_not_found',
        message: 'Battle was not found.',
      });
    }
    if (battle.status !== 'defeated') return { items: [] };
    const candidates = await this.database.battleStore.listViewerBossCandidates(
      streamerId,
      battleId,
    );
    return {
      items: candidates.map((candidate) => ({
        ...candidate,
        score: candidate.score.toString(),
      })),
    };
  }

  public async getAvailableViewerBossCandidates(streamerId: string) {
    const candidates =
      await this.database.battleStore.listAvailableViewerBossCandidates(
        streamerId,
        new Date().toISOString(),
      );
    return {
      items: candidates.map((candidate) => ({
        ...candidate,
        score: candidate.score.toString(),
      })),
    };
  }

  public async selectViewerBossCandidate(
    streamerId: string,
    battleId: string,
    candidateId: string,
  ) {
    try {
      const candidate =
        await this.database.battleStore.selectViewerBossCandidate({
          streamerId,
          sourceBattleId: battleId,
          candidateId,
          selectedAt: new Date().toISOString(),
        });
      return { ...candidate, score: candidate.score.toString() };
    } catch (error) {
      if (error instanceof ViewerBossCandidateUnavailableError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'viewer_boss_candidate_unavailable',
          message: error.message,
        });
      }
      throw error;
    }
  }

  public async getStreamerLeaderboard(
    streamerId: string,
    scope: '7-days' | 'all-time',
    limit: number,
    since?: string,
  ) {
    const entries = await this.database.battleStore.getStreamerLeaderboard(
      streamerId,
      limit,
      since,
    );
    return {
      battleId: scope,
      entries: entries.map((entry) => ({
        ...entry,
        effectiveDamage: entry.effectiveDamage.toString(),
        attemptedDamage: entry.attemptedDamage.toString(),
        largestHit: entry.largestHit.toString(),
      })),
    };
  }

  public async simulateDamage(battleId: string, input: SimulateDamageInput) {
    const result = await this.database.battleStore.applyDamage({
      battleId,
      provider: 'development_simulator',
      providerEventId: input.providerEventId,
      providerEventType: 'development.damage.simulated',
      rawPayload: { simulated: true },
      twitchUserId: input.twitchUserId,
      displayName: input.displayName,
      ...(input.avatarUrl === undefined ? {} : { avatarUrl: input.avatarUrl }),
      calculation: 'trusted_simulation',
      source: input.source,
      attemptedDamage: input.attemptedDamage,
      occurredAt: input.occurredAt,
      appliedAt: new Date().toISOString(),
    });

    if (result.kind === 'duplicate') {
      return result;
    }

    return {
      ...result,
      battle: serializeBattle(result.battle),
      ...(result.kind === 'applied'
        ? { effectiveDamage: result.effectiveDamage.toString() }
        : {}),
    };
  }
}

export function serializeBattle(battle: {
  id: string;
  streamerId: string;
  mode?: 'custom_boss' | 'viewer_boss';
  bossTemplateId: string | null;
  viewerTwitchUserId?: string;
  level: number;
  status: string;
  maximumHp: bigint;
  currentHp: bigint;
  version: bigint;
  sequence: bigint;
  startedAt: string;
  defeatedAt?: string;
  stoppedAt?: string;
  boss?: {
    bossTemplateId: string | null;
    viewerTwitchUserId?: string;
    viewerAvatarUrl?: string;
    name: string;
    description: string | null;
    level: number;
    maximumHp: string;
    appearance?: StoredBossAppearance;
  };
}) {
  return {
    ...battle,
    maximumHp: battle.maximumHp.toString(),
    currentHp: battle.currentHp.toString(),
    version: battle.version.toString(),
    sequence: battle.sequence.toString(),
  };
}
