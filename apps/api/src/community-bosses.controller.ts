import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CommunityBossNotFoundError,
  CommunityBossStateError,
  CommunityBossVersionConflictError,
  ServiceCommunityBossAccessError,
  type CommunityBoss,
  type DashboardSession,
} from '@boss-battle/database';
import {
  hasServiceStaffPermission,
  type ProgressionPolicy,
} from '@boss-battle/domain';
import { DatabaseService } from './database.service.js';
import {
  parseCommunityBossInput,
  parseExpectedVersion,
  parseModerationInput,
} from './community-boss-input.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  RequireServiceStaffPermission,
  ServiceStaffGuard,
} from './session-auth.js';

@Controller('api/v1/community-bosses')
@UseGuards(DashboardSessionGuard)
export class CommunityBossesController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async list(
    @Query('search') search?: string,
    @Query('limit') rawLimit?: string,
    @Query('cursor') rawCursor?: string,
  ) {
    const page = await this.database.communityBossStore.listCatalog({
      ...(search?.trim() ? { search } : {}),
      limit: parseLimit(rawLimit),
      ...(rawCursor ? { before: parseCursor(rawCursor) } : {}),
    });
    return {
      items: page.items.map(serializeCommunityBoss),
      page: {
        hasMore: page.nextCursor !== null,
        nextCursor:
          page.nextCursor === null ? null : encodeCursor(page.nextCursor),
      },
    };
  }

  @Get('mine')
  public async mine(@CurrentSession() session: DashboardSession) {
    const items = await this.database.communityBossStore.listOwned(
      session.streamerId,
    );
    return { items: items.map(serializeCommunityBoss) };
  }

  @Get(':id')
  public async get(
    @CurrentSession() session: DashboardSession,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    try {
      const staffRole =
        await this.database.accountAccessStore.getServiceStaffRole(
          session.streamerId,
        );
      const canModerate =
        staffRole !== undefined &&
        hasServiceStaffPermission(staffRole, 'content:moderate');
      const boss = await this.database.communityBossStore.getVisible({
        id,
        requesterStreamerId: session.streamerId,
        canModerate,
      });
      return {
        ...serializeCommunityBoss(boss),
        permissions: {
          canEdit:
            boss.authorStreamerId === session.streamerId &&
            (boss.status === 'draft' || boss.status === 'rejected'),
          canModerate: canModerate && boss.status === 'pending',
          canImport:
            boss.status === 'approved' && session.accessRole !== 'member',
        },
      };
    } catch (error) {
      throw mapCommunityBossError(error);
    }
  }

  @Post()
  public async create(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    try {
      return serializeCommunityBoss(
        await this.database.communityBossStore.createDraft({
          authorStreamerId: session.streamerId,
          ...parseCommunityBossInput(body),
          now: new Date().toISOString(),
        }),
      );
    } catch (error) {
      throw mapCommunityBossError(error);
    }
  }

  @Patch(':id')
  public async update(
    @CurrentSession() session: DashboardSession,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    const parsed = parseCommunityBossInput(body);
    const expectedVersion = readExpectedVersion(body);
    try {
      return serializeCommunityBoss(
        await this.database.communityBossStore.updateDraft({
          id,
          authorStreamerId: session.streamerId,
          ...parsed,
          expectedVersion,
          now: new Date().toISOString(),
        }),
      );
    } catch (error) {
      throw mapCommunityBossError(error);
    }
  }

  @Post(':id/submit')
  public async submit(
    @CurrentSession() session: DashboardSession,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    try {
      return serializeCommunityBoss(
        await this.database.communityBossStore.submit({
          id,
          authorStreamerId: session.streamerId,
          expectedVersion: parseExpectedVersion(body),
          now: new Date().toISOString(),
        }),
      );
    } catch (error) {
      throw mapCommunityBossError(error);
    }
  }
}

@Controller('api/v1/operator/community-bosses')
@UseGuards(DashboardSessionGuard, ServiceStaffGuard)
@RequireServiceStaffPermission('content:moderate')
export class CommunityBossModerationController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async list(
    @Query('limit') rawLimit?: string,
    @Query('cursor') rawCursor?: string,
  ) {
    const page = await this.database.communityBossStore.listPending({
      limit: parseLimit(rawLimit),
      ...(rawCursor ? { before: parseModerationCursor(rawCursor) } : {}),
    });
    return {
      items: page.items.map(serializeCommunityBoss),
      page: {
        hasMore: page.nextCursor !== null,
        nextCursor:
          page.nextCursor === null
            ? null
            : encodeModerationCursor(page.nextCursor),
      },
    };
  }

  @Post(':id/moderate')
  public async moderate(
    @CurrentSession() session: DashboardSession,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() body: unknown,
  ) {
    const input = parseModerationInput(body);
    try {
      return serializeCommunityBoss(
        await this.database.communityBossStore.moderate({
          id,
          reviewerStreamerId: session.streamerId,
          ...input,
          now: new Date().toISOString(),
        }),
      );
    } catch (error) {
      throw mapCommunityBossError(error);
    }
  }
}

function serializeCommunityBoss(boss: CommunityBoss) {
  return {
    ...boss,
    baseMaximumHp: boss.baseMaximumHp.toString(),
    progressionPolicy: serializeProgression(boss.progressionPolicy),
    version: boss.version.toString(),
  };
}

function serializeProgression(policy: ProgressionPolicy) {
  const common = {
    ...(policy.roundingStep === undefined
      ? {}
      : { roundingStep: policy.roundingStep.toString() }),
    ...(policy.maximumHp === undefined
      ? {}
      : { maximumHp: policy.maximumHp.toString() }),
  };
  if (policy.kind === 'manual_table') {
    return {
      ...common,
      kind: policy.kind,
      maximumHpByLevel: policy.maximumHpByLevel.map(String),
    };
  }
  return {
    ...common,
    kind: policy.kind,
    growthBasisPoints: policy.growthBasisPoints,
  };
}

function parseLimit(value: string | undefined): number {
  if (value === undefined) return 24;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 50) {
    throw invalid('limit must be an integer between 1 and 50.');
  }
  return parsed;
}

function encodeCursor(cursor: { publishedAt: string; id: string }): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function parseCursor(value: string): { publishedAt: string; id: string } {
  try {
    const decoded = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as unknown;
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      !('publishedAt' in decoded) ||
      !('id' in decoded) ||
      typeof decoded.publishedAt !== 'string' ||
      Number.isNaN(Date.parse(decoded.publishedAt)) ||
      typeof decoded.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        decoded.id,
      )
    ) {
      throw new Error('invalid cursor');
    }
    return { publishedAt: decoded.publishedAt, id: decoded.id };
  } catch {
    throw invalid('cursor is invalid.');
  }
}

function encodeModerationCursor(cursor: {
  submittedAt: string;
  id: string;
}): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function parseModerationCursor(value: string): {
  submittedAt: string;
  id: string;
} {
  try {
    const decoded = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as unknown;
    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      !('submittedAt' in decoded) ||
      !('id' in decoded) ||
      typeof decoded.submittedAt !== 'string' ||
      Number.isNaN(Date.parse(decoded.submittedAt)) ||
      typeof decoded.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        decoded.id,
      )
    ) {
      throw new Error('invalid cursor');
    }
    return { submittedAt: decoded.submittedAt, id: decoded.id };
  } catch {
    throw invalid('cursor is invalid.');
  }
}

function readExpectedVersion(body: unknown): bigint {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('Request body must be a JSON object.');
  }
  return parseExpectedVersion(body);
}

function mapCommunityBossError(error: unknown): Error {
  if (error instanceof ServiceCommunityBossAccessError) {
    return new ForbiddenException({
      statusCode: 403,
      code: 'service_content_access_required',
      message: error.message,
    });
  }
  if (error instanceof CommunityBossNotFoundError) {
    return new NotFoundException({
      statusCode: 404,
      code: 'community_boss_not_found',
      message: error.message,
    });
  }
  if (error instanceof CommunityBossVersionConflictError) {
    return new ConflictException({
      statusCode: 409,
      code: 'community_boss_version_conflict',
      message: error.message,
      currentVersion: error.currentVersion.toString(),
    });
  }
  if (error instanceof CommunityBossStateError) {
    return new ConflictException({
      statusCode: 409,
      code: 'community_boss_state_conflict',
      message: error.message,
      currentStatus: error.status,
    });
  }
  if (error instanceof RangeError || error instanceof TypeError) {
    return invalid(error.message);
  }
  return error instanceof Error ? error : new Error(String(error));
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_request',
    message,
  });
}
