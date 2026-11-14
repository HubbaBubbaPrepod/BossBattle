import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ModerationConflictError,
  parseModerationFilters,
  type DashboardSession,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/moderation/filters')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class ModerationController {
  public constructor(private readonly database: DatabaseService) {}
  @Get()
  public async get(@CurrentSession() session: DashboardSession) {
    const row = await this.database.moderationStore.getOrCreate(
      session.streamerId,
      new Date().toISOString(),
    );
    return { ...row, version: row.version.toString() };
  }
  @Put()
  public async update(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const input = body as Record<string, unknown> | null;
    if (
      !input ||
      typeof input.version !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(input.version)
    )
      throw new BadRequestException('Invalid version.');
    if (BigInt(input.version) > 9_223_372_036_854_775_807n)
      throw new BadRequestException('Invalid version.');
    let document;
    try {
      document = parseModerationFilters(input.document);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Invalid filters.',
      );
    }
    try {
      const row = await this.database.moderationStore.update({
        streamerId: session.streamerId,
        version: BigInt(input.version),
        document,
        now: new Date().toISOString(),
      });
      return { ...row, version: row.version.toString() };
    } catch (error) {
      if (error instanceof ModerationConflictError)
        throw new ConflictException({
          code: 'moderation_conflict',
          message: error.message,
          currentVersion: error.currentVersion.toString(),
        });
      throw error;
    }
  }
}
