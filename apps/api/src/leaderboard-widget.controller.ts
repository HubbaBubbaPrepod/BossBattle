import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  LeaderboardWidgetConflictError,
  LeaderboardWidgetValidationError,
  validateLeaderboardWidgetDocument,
  type DashboardSession,
  type StoredLeaderboardWidgetDocument,
} from '@boss-battle/database';
import { DatabaseService } from './database.service.js';
import { RealtimeGateway } from './realtime.gateway.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/leaderboard-widget')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class LeaderboardWidgetController {
  public constructor(
    private readonly database: DatabaseService,
    private readonly realtime: RealtimeGateway,
  ) {}

  @Get()
  public async get(@CurrentSession() session: DashboardSession) {
    return serialize(
      await this.database.leaderboardWidgetStore.getOrCreate(
        session.streamerId,
        new Date().toISOString(),
      ),
    );
  }

  @Put()
  public async update(
    @CurrentSession() session: DashboardSession,
    @Body() body: unknown,
  ) {
    const input = parseInput(body);
    try {
      const updated = await this.database.leaderboardWidgetStore.update({
        streamerId: session.streamerId,
        expectedVersion: input.version,
        document: input.document,
        updatedAt: new Date().toISOString(),
      });
      await this.realtime.broadcastToOverlay(
        session.streamerId,
        'leaderboard',
        {
          eventId: randomUUID(),
          streamerId: session.streamerId,
          type: 'overlay.settings.updated.v1',
          schemaVersion: 1,
          aggregateType: 'leaderboard-widget',
          aggregateId: session.streamerId,
          aggregateVersion: updated.version.toString(),
          sequence: updated.version.toString(),
          occurredAt: updated.updatedAt,
          payload: { kind: 'leaderboard', version: updated.version.toString() },
        },
      );
      return serialize(updated);
    } catch (error) {
      if (error instanceof LeaderboardWidgetConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'leaderboard_widget_conflict',
          message: error.message,
          currentVersion: error.currentVersion.toString(),
        });
      }
      if (error instanceof LeaderboardWidgetValidationError) {
        throw invalid(error.message);
      }
      throw error;
    }
  }

  @Post(':widgetId/test')
  public async test(
    @CurrentSession() session: DashboardSession,
    @Param('widgetId') widgetId: string,
    @Body() body: { version?: unknown } | undefined,
  ) {
    if (
      typeof widgetId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(widgetId) ||
      typeof body?.version !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(body.version)
    )
      throw invalid('A valid widgetId and positive version are required.');
    const settings = await this.database.leaderboardWidgetStore.getOrCreate(
      session.streamerId,
      new Date().toISOString(),
    );
    const widget = settings.document.widgets.find(
      (item) => item.id === widgetId,
    );
    if (!widget)
      throw new NotFoundException('Leaderboard widget was not found.');
    if (settings.version !== BigInt(body.version))
      throw new ConflictException({
        statusCode: 409,
        code: 'leaderboard_widget_conflict',
        message: 'Reload the saved leaderboard settings before testing.',
      });
    const eventId = randomUUID();
    const delivered = await this.realtime.broadcastToOverlay(
      session.streamerId,
      'leaderboard',
      {
        eventId,
        streamerId: session.streamerId,
        type: 'overlay.leaderboard.test.v1',
        schemaVersion: 1,
        aggregateType: 'leaderboard-widget',
        aggregateId: widgetId,
        aggregateVersion: settings.version.toString(),
        sequence: '0',
        occurredAt: new Date().toISOString(),
        payload: {
          widgetId,
          durationMs: 10000,
          entries: Array.from({ length: widget.limit }, (_, index) => ({
            participantId: `test-${index + 1}`,
            rank: index + 1,
            displayName: `TEST_RAIDER_${index + 1}`,
            effectiveDamage: String(25000 - index * 900),
          })),
        },
      },
      widgetId,
    );
    return { delivered, eventId, widgetId, durationMs: 10000 };
  }
}

function parseInput(body: unknown): {
  version: bigint;
  document: StoredLeaderboardWidgetDocument;
} {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('Body must be an object.');
  }
  const input = body as Record<string, unknown>;
  if (typeof input.version !== 'string' || !/^[1-9]\d*$/.test(input.version)) {
    throw invalid('version must be a positive decimal string.');
  }
  try {
    validateLeaderboardWidgetDocument(input.document);
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : 'Invalid document.');
  }
  return { version: BigInt(input.version), document: input.document };
}

function serialize(settings: {
  streamerId: string;
  document: StoredLeaderboardWidgetDocument;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}) {
  return { ...settings, version: settings.version.toString() };
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_leaderboard_widget',
    message,
  });
}
