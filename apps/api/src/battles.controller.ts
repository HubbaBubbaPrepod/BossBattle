import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { DamageSource } from '@boss-battle/domain';
import type { DashboardSession } from '@boss-battle/database';
import { BattlesService } from './battles.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

const damageSources = new Set<DamageSource>([
  'channel_points',
  'donation',
  'follow',
  'subscription',
  'resubscription',
  'gift_subscription',
]);

@Controller('api/v1/battles')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class BattlesController {
  public constructor(private readonly battles: BattlesService) {}

  @Get('active')
  public getActiveBattle(@CurrentSession() session: DashboardSession) {
    return this.battles.getActiveBattle(session.streamerId);
  }

  @Get('viewer-boss/settings')
  public getViewerBossSettings(@CurrentSession() session: DashboardSession) {
    return this.battles.getViewerBossSettings(session.streamerId);
  }

  @Get('viewer-boss/candidates')
  public getAvailableViewerBossCandidates(
    @CurrentSession() session: DashboardSession,
  ) {
    return this.battles.getAvailableViewerBossCandidates(session.streamerId);
  }

  @Put('viewer-boss/settings')
  public updateViewerBossSettings(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    if (typeof input.enabled !== 'boolean')
      throw invalidRequest('enabled must be a boolean.');
    const maximumHp = requireDecimal(input, 'maximumHp');
    if (maximumHp < 1n || maximumHp > 1_000_000_000_000n)
      throw invalidRequest('maximumHp must be from 1 to 1000000000000.');
    if (
      input.appearanceTemplateId !== undefined &&
      input.appearanceTemplateId !== null &&
      (typeof input.appearanceTemplateId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input.appearanceTemplateId,
        ))
    )
      throw invalidRequest('appearanceTemplateId must be a UUID or null.');
    return this.battles.updateViewerBossSettings(session.streamerId, {
      enabled: input.enabled,
      maximumHp,
      ...(input.appearanceTemplateId === undefined
        ? {}
        : {
            appearanceTemplateId: input.appearanceTemplateId as string | null,
          }),
      expectedVersion: requireDecimal(input, 'expectedVersion'),
    });
  }

  @Get('events')
  public getRecentDamageEvents(
    @CurrentSession() session: DashboardSession,
    @Query('limit') rawLimit?: string,
    @Query('before') beforeId?: string,
  ) {
    const limit = rawLimit === undefined ? 25 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw invalidRequest('limit must be an integer from 1 to 100.');
    }
    if (
      beforeId !== undefined &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        beforeId,
      )
    ) {
      throw invalidRequest('before must be a valid event ID.');
    }
    return this.battles.listRecentDamageEvents(
      session.streamerId,
      limit,
      beforeId,
    );
  }

  @Post()
  public startBattle(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    if (requireString(input, 'mode') !== 'custom_boss') {
      throw invalidRequest(
        'Only custom_boss mode is implemented in this stage.',
      );
    }
    return this.battles.startBattle(
      session.streamerId,
      requireString(input, 'bossTemplateId'),
    );
  }

  @Get(':battleId')
  public getBattle(
    @CurrentSession() session: DashboardSession,
    @Param('battleId') battleId: string,
  ) {
    return this.battles.getBattle(session.streamerId, battleId);
  }

  @Post(':battleId/stop')
  public stopBattle(
    @CurrentSession() session: DashboardSession,
    @Param('battleId') battleId: string,
    @Body() body: unknown,
  ) {
    const input = requireObject(body);
    const expectedVersion =
      input.expectedVersion === undefined
        ? undefined
        : requireDecimal(input, 'expectedVersion');
    return this.battles.stopBattle(
      session.streamerId,
      battleId,
      expectedVersion,
    );
  }

  @Get(':battleId/leaderboard')
  public getLeaderboard(
    @CurrentSession() session: DashboardSession,
    @Param('battleId') battleId: string,
    @Query('limit') rawLimit?: string,
  ) {
    const limit = rawLimit === undefined ? 10 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw invalidRequest('limit must be an integer from 1 to 100.');
    }
    return this.battles.getLeaderboard(session.streamerId, battleId, limit);
  }

  @Get(':battleId/viewer-boss-candidates')
  public getViewerBossCandidates(
    @CurrentSession() session: DashboardSession,
    @Param('battleId') battleId: string,
  ) {
    requireUuid(battleId, 'battleId');
    return this.battles.getViewerBossCandidates(session.streamerId, battleId);
  }

  @Post(':battleId/viewer-boss-candidates/:candidateId/select')
  public selectViewerBossCandidate(
    @CurrentSession() session: DashboardSession,
    @Param('battleId') battleId: string,
    @Param('candidateId') candidateId: string,
  ) {
    requireUuid(battleId, 'battleId');
    requireUuid(candidateId, 'candidateId');
    return this.battles.selectViewerBossCandidate(
      session.streamerId,
      battleId,
      candidateId,
    );
  }
}

@Controller('api/v1/dev/battles')
export class DevelopmentBattlesController {
  public constructor(private readonly battles: BattlesService) {}

  @Post(':battleId/hits')
  public simulateDamage(
    @Param('battleId') battleId: string,
    @Body() body: unknown,
  ) {
    if (process.env.NODE_ENV === 'production') {
      throw new NotFoundException();
    }

    const input = requireObject(body);
    const providerEventId = requireString(input, 'providerEventId');
    const twitchUserId = requireString(input, 'twitchUserId');
    const displayName = requireString(input, 'displayName');
    const source = requireString(input, 'source');
    const attemptedDamage = requireDecimal(input, 'attemptedDamage');
    const occurredAt = requireIsoTimestamp(input, 'occurredAt');
    const avatarUrl = optionalString(input, 'avatarUrl');

    if (!damageSources.has(source as DamageSource)) {
      throw invalidRequest('source is not supported.');
    }

    return this.battles.simulateDamage(battleId, {
      providerEventId,
      twitchUserId,
      displayName,
      ...(avatarUrl === undefined ? {} : { avatarUrl }),
      source: source as DamageSource,
      attemptedDamage,
      occurredAt,
    });
  }
}

function requireObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalidRequest('Request body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidRequest(`${key} must be a non-empty string.`);
  }
  return value;
}

function requireUuid(value: string, name: string): void {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw invalidRequest(`${name} must be a UUID.`);
  }
}

function optionalString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidRequest(`${key} must be a non-empty string when provided.`);
  }
  return value;
}

function requireDecimal(input: Record<string, unknown>, key: string): bigint {
  const value = requireString(input, key);
  if (!/^\d+$/.test(value)) {
    throw invalidRequest(`${key} must be a non-negative decimal string.`);
  }
  return BigInt(value);
}

function requireIsoTimestamp(
  input: Record<string, unknown>,
  key: string,
): string {
  const value = requireString(input, key);
  if (!value.endsWith('Z') || Number.isNaN(Date.parse(value))) {
    throw invalidRequest(`${key} must be an ISO 8601 UTC timestamp.`);
  }
  return value;
}

function invalidRequest(detail: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message: detail,
  });
}
