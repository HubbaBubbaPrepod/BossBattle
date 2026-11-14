import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ServiceCommunityBossAccessError,
  type DashboardSession,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  RequireServiceStaffPermission,
  ServiceStaffGuard,
} from './session-auth.js';

@Controller('api/v1/admin/community-bosses')
@UseGuards(DashboardSessionGuard, ServiceStaffGuard)
export class ServiceCommunityBossesController {
  public constructor(private readonly database: DatabaseService) {}

  @Get(':id/history')
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('content:moderate')
  public async history(
    @CurrentSession() session: DashboardSession,
    @Param('id', new ParseUUIDPipe({ version: '4' })) bossId: string,
    @Query('cursor') cursor: unknown,
  ) {
    if (
      cursor !== undefined &&
      (typeof cursor !== 'string' ||
        !/^[1-9]\d{0,18}$/.test(cursor) ||
        BigInt(cursor) > 9223372036854775807n)
    )
      throw new BadRequestException('cursor is invalid.');
    try {
      const result =
        await this.database.communityBossStore.listServiceDecisionHistory({
          actorAccountId: session.streamerId,
          bossId,
          ...(cursor === undefined
            ? {}
            : { beforeVersion: BigInt(cursor as string) }),
        });
      return {
        items: result.items.map((item) => ({
          ...item,
          previousVersion: item.previousVersion.toString(),
          nextVersion: item.nextVersion.toString(),
          createdAt: new Date(item.createdAt).toISOString(),
        })),
        nextCursor: result.nextCursor?.toString() ?? null,
      };
    } catch (error) {
      if (error instanceof ServiceCommunityBossAccessError)
        throw new ForbiddenException({
          code: 'service_content_access_required',
          message: error.message,
        });
      throw error;
    }
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @RequireServiceStaffPermission('content:moderate')
  public async list(
    @CurrentSession() session: DashboardSession,
    @Query('cursor') rawCursor: unknown,
  ) {
    const before = parseCursor(rawCursor);
    try {
      const result = await this.database.communityBossStore.listServicePending({
        actorAccountId: session.streamerId,
        ...(before ? { before } : {}),
      });
      return {
        items: result.items.map((item) => ({
          id: item.id,
          authorStreamerId: item.authorStreamerId,
          authorDisplayName: item.authorDisplayName,
          name: item.name,
          description: item.description,
          baseMaximumHp: item.baseMaximumHp.toString(),
          version: item.version.toString(),
          submittedAt: item.submittedAt
            ? new Date(item.submittedAt).toISOString()
            : null,
        })),
        nextCursor: result.nextCursor
          ? Buffer.from(JSON.stringify(result.nextCursor)).toString('base64url')
          : null,
      };
    } catch (error) {
      if (error instanceof ServiceCommunityBossAccessError)
        throw new ForbiddenException({
          code: 'service_content_access_required',
          message: 'Content access is no longer available.',
        });
      throw error;
    }
  }
}

function parseCursor(
  value: unknown,
): { submittedAt: string; id: string } | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(value))
    throw new BadRequestException('cursor is invalid.');
  try {
    const decoded = Buffer.from(value, 'base64url');
    if (decoded.toString('base64url') !== value) throw new Error();
    const parsed: unknown = JSON.parse(decoded.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      throw new Error();
    const cursor = parsed as Record<string, unknown>;
    if (
      Object.keys(cursor).length !== 2 ||
      typeof cursor.submittedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::\d{2})?)$/.test(
        cursor.submittedAt,
      ) ||
      !Number.isFinite(Date.parse(cursor.submittedAt)) ||
      typeof cursor.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        cursor.id,
      )
    )
      throw new Error();
    const day = cursor.submittedAt.slice(0, 10);
    if (
      new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day ||
      Number(cursor.submittedAt.slice(11, 13)) > 23 ||
      Number(cursor.submittedAt.slice(14, 16)) > 59 ||
      Number(cursor.submittedAt.slice(17, 19)) > 59
    )
      throw new Error();
    return { submittedAt: cursor.submittedAt, id: cursor.id };
  } catch {
    throw new BadRequestException('cursor is invalid.');
  }
}
