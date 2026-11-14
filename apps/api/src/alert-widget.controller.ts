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
  AlertWidgetConflictError,
  validateAlertWidgetDocument,
  type DashboardSession,
  type StoredAlertWidgetDocument,
} from '@boss-battle/database';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from './database.service.js';
import { RealtimeGateway } from './realtime.gateway.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/alert-widget')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class AlertWidgetController {
  public constructor(
    private readonly database: DatabaseService,
    private readonly realtime: RealtimeGateway,
  ) {}

  @Get()
  public async get(@CurrentSession() session: DashboardSession) {
    return serialize(
      await this.database.alertWidgetStore.getOrCreate(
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
      const updated = await this.database.alertWidgetStore.update({
        streamerId: session.streamerId,
        expectedVersion: input.version,
        document: input.document,
        updatedAt: new Date().toISOString(),
      });
      await this.realtime.broadcastToOverlay(session.streamerId, 'alerts', {
        eventId: randomUUID(),
        streamerId: session.streamerId,
        type: 'overlay.settings.updated.v1',
        schemaVersion: 1,
        aggregateType: 'alert-widget',
        aggregateId: session.streamerId,
        aggregateVersion: updated.version.toString(),
        sequence: updated.version.toString(),
        occurredAt: updated.updatedAt,
        payload: {
          kind: 'alerts',
          document: updated.document,
          version: updated.version.toString(),
        },
      });
      return serialize(updated);
    } catch (error) {
      if (error instanceof AlertWidgetConflictError) {
        throw new ConflictException({
          statusCode: 409,
          code: 'alert_widget_conflict',
          message: error.message,
          currentVersion: error.currentVersion.toString(),
        });
      }
      if (
        error instanceof Error &&
        error.name === 'AlertWidgetValidationError'
      ) {
        throw invalid(error.message);
      }
      throw error;
    }
  }
}

function parseInput(body: unknown): {
  version: bigint;
  document: StoredAlertWidgetDocument;
} {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw invalid('Body must be an object.');
  }
  const input = body as Record<string, unknown>;
  if (typeof input.version !== 'string' || !/^[1-9]\d*$/.test(input.version)) {
    throw invalid('version must be a positive decimal string.');
  }
  try {
    validateAlertWidgetDocument(input.document);
  } catch (error) {
    throw invalid(error instanceof Error ? error.message : 'Invalid document.');
  }
  return { version: BigInt(input.version), document: input.document };
}

function serialize(settings: {
  streamerId: string;
  document: StoredAlertWidgetDocument;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}) {
  return { ...settings, version: settings.version.toString() };
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_alert_widget',
    message,
  });
}
