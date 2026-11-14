import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  BossNotFoundError,
  BossQueueStateError,
  BossVersionConflictError,
  bossContentAllowed,
  type BossQueueAction,
  type DashboardSession,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import { BattlesService } from './battles.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';
import { parseBossInput } from './boss-input.js';

@Controller('api/v1/bosses')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class BossesController {
  public constructor(
    private readonly database: DatabaseService,
    private readonly battles: BattlesService,
  ) {}

  @Get()
  public async list(@CurrentSession() session: DashboardSession) {
    const bosses = await this.database.bossStore.listBosses(session.streamerId);
    return {
      items: bosses.map(serializeBoss),
      page: { nextCursor: null, hasMore: false },
    };
  }

  @Get(':bossId')
  public async get(
    @CurrentSession() session: DashboardSession,
    @Param('bossId') bossId: string,
  ) {
    const boss = await this.database.bossStore.getBoss(
      session.streamerId,
      bossId,
    );
    if (boss === undefined) {
      throw new NotFoundException({
        statusCode: 404,
        code: 'boss_not_found',
        message: 'Boss was not found.',
      });
    }
    return serializeBoss(boss);
  }

  @Patch(':bossId')
  public async update(
    @CurrentSession() session: DashboardSession,
    @Param('bossId') bossId: string,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    const parsed = parseBossInput(input);
    const expectedVersion = decimal(input.expectedVersion, 'expectedVersion');
    try {
      return serializeBoss(
        await this.database.bossStore.updateBoss({
          streamerId: session.streamerId,
          bossTemplateId: bossId,
          expectedVersion,
          name: parsed.name,
          description: parsed.description ?? '',
          baseMaximumHp: parsed.baseMaximumHp,
          progressionPolicy: parsed.progressionPolicy,
          appearance: parsed.appearance,
          updatedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      if (error instanceof BossNotFoundError) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'boss_not_found',
          message: error.message,
        });
      }
      if (error instanceof BossVersionConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'boss_version_conflict',
          message: error.message,
          currentVersion: error.currentVersion.toString(),
        });
      }
      throw error;
    }
  }

  @Post()
  public async create(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const parsed = parseBossInput(body);
    const moderation = await this.database.moderationStore.getOrCreate(
      session.streamerId,
      new Date().toISOString(),
    );
    if (
      !bossContentAllowed(
        parsed.appearance?.content,
        moderation.document.contentPolicy,
      )
    )
      throw new BadRequestException({
        code: 'boss_content_blocked',
        message:
          'Босс запрещён настройками модерации: проверь рейтинг, темы и метки безопасности.',
      });
    const damageProfile =
      (await this.database.channelDamageProfileStore.get(session.streamerId)) ??
      (await this.database.channelDamageProfileStore.save({
        streamerId: session.streamerId,
        expectedVersion: null,
        now: new Date().toISOString(),
        profile: defaultDamageProfile(),
      }));
    const boss = await this.database.bossStore.createBoss({
      streamerId: session.streamerId,
      damageProfileId: damageProfile.id,
      ...parsed,
    });
    const current = await this.database.battleStore.getActiveBattleView(
      session.streamerId,
    );
    if (current === undefined) {
      await this.battles.startBattle(session.streamerId, boss.id);
    }
    return serializeBoss(boss);
  }

  @Patch(':bossId/boss-bar-template')
  public async assignBossBarTemplate(
    @CurrentSession() session: DashboardSession,
    @Param('bossId') bossId: string,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    const rawTemplateId = input.bossBarTemplateId;
    if (
      rawTemplateId !== null &&
      (typeof rawTemplateId !== 'string' || rawTemplateId.trim().length === 0)
    ) {
      throw invalid('bossBarTemplateId must be a non-empty string or null.');
    }
    const expectedVersion = decimal(input.expectedVersion, 'expectedVersion');
    try {
      return serializeBoss(
        await this.database.bossStore.assignBossBarTemplate({
          streamerId: session.streamerId,
          bossTemplateId: bossId,
          bossBarTemplateId:
            rawTemplateId === null ? null : rawTemplateId.trim(),
          expectedVersion,
          updatedAt: new Date().toISOString(),
        }),
      );
    } catch (error) {
      if (error instanceof BossNotFoundError) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'boss_not_found',
          message: error.message,
        });
      }
      if (error instanceof BossVersionConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'boss_version_conflict',
          message: error.message,
          currentVersion: error.currentVersion.toString(),
        });
      }
      throw error;
    }
  }

  @Patch(':bossId/queue')
  public async updateQueue(
    @CurrentSession() session: DashboardSession,
    @Param('bossId') bossId: string,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    const action = queueAction(input.action);
    const expectedVersion = decimal(input.expectedVersion, 'expectedVersion');
    try {
      const bosses = await this.database.bossStore.updateQueue({
        streamerId: session.streamerId,
        bossTemplateId: bossId,
        expectedVersion,
        action,
        updatedAt: new Date().toISOString(),
      });
      if (action === 'enable') {
        const current = await this.database.battleStore.getActiveBattleView(
          session.streamerId,
        );
        if (current === undefined) {
          try {
            await this.battles.startBattle(session.streamerId, bossId);
          } catch (error) {
            if (!(error instanceof ConflictException)) throw error;
          }
        }
      }
      return { items: bosses.map(serializeBoss) };
    } catch (error) {
      if (error instanceof BossNotFoundError) {
        throw new NotFoundException({
          statusCode: 404,
          code: 'boss_not_found',
          message: error.message,
        });
      }
      if (error instanceof BossVersionConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'boss_version_conflict',
          message: error.message,
          currentVersion: error.currentVersion.toString(),
        });
      }
      if (error instanceof BossQueueStateError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'boss_queue_state_conflict',
          message: error.message,
        });
      }
      throw error;
    }
  }
}

function defaultDamageProfile() {
  const subscriptions = { tier1: 500n, tier2: 1_000n, tier3: 2_500n };
  return {
    name: 'Основной профиль канала',
    defaultCurrency: 'RUB',
    followDamage: 100n,
    donationBands: [
      {
        currency: 'RUB',
        minimumAmountMinor: 10_000n,
        maximumAmountMinor: 49_999n,
        damage: 500n,
      },
      { currency: 'RUB', minimumAmountMinor: 50_000n, damage: 3_000n },
    ],
    channelPointTiers: [
      { cost: 500n, damage: 100n, managedTitle: 'Удар по боссу' },
    ],
    subscriptionDamageByTier: subscriptions,
    resubscriptionDamageByTier: subscriptions,
    giftSubscriptionDamageByTier: subscriptions,
  };
}

function serializeBoss<T extends { baseMaximumHp: bigint; version: bigint }>(
  boss: T,
) {
  return {
    ...boss,
    baseMaximumHp: boss.baseMaximumHp.toString(),
    version: boss.version.toString(),
  };
}

function requireObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid('Request body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

function decimal(value: unknown, name: string): bigint {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw invalid(`${name} must be a non-negative decimal string.`);
  }
  return BigInt(value);
}

function queueAction(value: unknown): BossQueueAction {
  if (
    value === 'move_up' ||
    value === 'move_down' ||
    value === 'enable' ||
    value === 'disable'
  ) {
    return value;
  }
  throw invalid('action must be move_up, move_down, enable, or disable.');
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message,
  });
}
