import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  StreamableFile,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type {
  DashboardSession,
  OverlayKind,
  StoredBossAppearance,
} from '@boss-battle/database';
import { OverlayService } from './overlay.service.js';
import { AlertReplayService } from './alert-replay.service.js';
import { AlertSpeechService } from './alert-speech.service.js';
import { RealtimeTokenService } from './realtime-token.service.js';
import { OverlayPresenceService } from './overlay-presence.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';
import { parseLeaderboardOverlayOptions } from './overlay-options.js';
import { RealtimeGateway, type RealtimeEnvelope } from './realtime.gateway.js';
import { parseBossAppearance } from './boss-appearance-input.js';

const alertTestSources = [
  'donation',
  'channel_points',
  'follow',
  'subscription',
  'resubscription',
  'gift_subscription',
] as const;
type AlertTestSource = (typeof alertTestSources)[number];

@Controller('api/v1/overlay')
export class OverlayController {
  public constructor(
    private readonly overlays: OverlayService,
    private readonly alertReplay: AlertReplayService,
    private readonly alertSpeech: AlertSpeechService,
    private readonly realtimeTokens: RealtimeTokenService,
  ) {}

  @Get(':token/alerts/replay')
  @Header('Cache-Control', 'no-store')
  public replay(@Param('token') token: string, @Query('after') after?: string) {
    return this.alertReplay.read(token, after);
  }

  @Post('alerts/speech')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  public async synthesizeAlertSpeech(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const token = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    let claims;
    try {
      if (token !== undefined) claims = this.realtimeTokens.verify(token);
    } catch {
      throw new UnauthorizedException();
    }
    if (
      claims?.kind !== 'alerts' ||
      claims.overlayKeyId === undefined ||
      !(await this.overlays.isKeyActive(
        claims.streamerId,
        claims.kind,
        claims.overlayKeyId,
      ))
    )
      throw new UnauthorizedException();
    return new StreamableFile(await this.alertSpeech.synthesize(body), {
      type: 'audio/wav',
    });
  }

  @Get(':token/:kind')
  public async bootstrap(
    @Param('token') token: string,
    @Param('kind') rawKind: string,
    @Query('period') period?: string,
    @Query('limit') limit?: string,
    @Query('widgetId') rawWidgetId?: string,
    @Query('group') rawGroupId?: string,
    @Query('pendingAlerts') pendingAlerts?: string,
  ) {
    const kind = parseOverlayKind(rawKind);
    const bootstrap = await this.overlays.bootstrap(
      token,
      kind,
      kind === 'leaderboard'
        ? parseLeaderboardOverlayOptions(period, limit)
        : undefined,
      kind === 'leaderboard'
        ? parseLeaderboardWidgetId(rawWidgetId)
        : undefined,
      kind === 'alerts' ? parseOptionalIdentifier(rawGroupId) : undefined,
      kind === 'alerts' ? parsePendingAlertIds(pendingAlerts) : undefined,
    );
    return kind === 'alerts' && this.alertSpeech.available
      ? { ...bootstrap, speechAudioAvailable: true }
      : bootstrap;
  }
}

function parsePendingAlertIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value === 'string' && value.length <= 50 * 37) {
    const ids = value.split(',');
    if (
      ids.length <= 50 &&
      ids.every((id) =>
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
      )
    )
      return ids;
  }
  throw new BadRequestException('Invalid pending alert IDs.');
}

function parseLeaderboardWidgetId(
  value: string | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(value)) {
    throw new BadRequestException({
      statusCode: 400,
      code: 'invalid_leaderboard_widget',
      message: 'widgetId must contain 1 to 64 URL-safe characters.',
    });
  }
  return value;
}

@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
@Controller('api/v1/overlay-keys')
export class OverlayKeysController {
  public constructor(
    private readonly overlays: OverlayService,
    private readonly presence: OverlayPresenceService,
    private readonly realtime: RealtimeGateway,
  ) {}

  @Get('presence')
  public async getPresence(@CurrentSession() session: DashboardSession) {
    return { items: await this.presence.getStatuses(session.streamerId) };
  }

  @Post(':kind/rotate')
  public rotate(
    @CurrentSession() session: DashboardSession,
    @Param('kind') rawKind: string,
  ) {
    return this.overlays.rotateKey(
      session.streamerId,
      parseOverlayKind(rawKind),
    );
  }

  @Post(':kind/revoke')
  public revoke(
    @CurrentSession() session: DashboardSession,
    @Param('kind') rawKind: string,
  ) {
    return this.overlays.revokeKey(
      session.streamerId,
      parseOverlayKind(rawKind),
    );
  }

  @Post('alerts/test')
  public async testAlert(
    @CurrentSession() session: DashboardSession,
    @Body()
    body: { source?: unknown; groupId?: unknown; variationId?: unknown },
  ) {
    const source = parseAlertTestSource(body?.source);
    const groupId = parseOptionalIdentifier(body?.groupId);
    const variationId = parseOptionalIdentifier(body?.variationId);
    await this.overlays.validateAlertTestTarget(
      session.streamerId,
      source,
      groupId,
      variationId,
    );
    const envelope = buildAlertTestEnvelope(
      session.streamerId,
      source,
      new Date().toISOString(),
      { groupId, variationId },
    );
    const delivered = await this.realtime.broadcastToOverlay(
      session.streamerId,
      'alerts',
      envelope,
      groupId,
    );
    return { delivered, eventId: envelope.eventId, source };
  }

  @Post('boss-bar/test')
  public async testBoss(
    @CurrentSession() session: DashboardSession,
    @Body()
    body: {
      kind?: unknown;
      name?: unknown;
      appearance?: unknown;
      preview?: unknown;
    },
  ) {
    const kind = parseBossTestKind(body?.kind);
    const name = parseBossTestName(body?.name);
    const preview = parseBossTestPreview(body?.preview);
    const appearance = parseBossAppearance(body?.appearance);
    if (appearance === undefined) {
      throw new BadRequestException('Boss appearance is required for a test.');
    }
    const envelope = buildBossTestEnvelope(
      session.streamerId,
      kind,
      name,
      appearance,
      undefined,
      preview,
    );
    const delivered = await this.realtime.broadcastToOverlay(
      session.streamerId,
      'boss-bar',
      envelope,
    );
    return { delivered, eventId: envelope.eventId, kind };
  }
}

export function parseBossTestKind(value: unknown): 'hit' | 'death' {
  if (value === 'hit' || value === 'death') return value;
  throw new BadRequestException('Boss test kind must be hit or death.');
}

function parseBossTestName(value: unknown): string {
  if (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= 100
  )
    return value.trim();
  throw new BadRequestException('Boss test name must be 1-100 characters.');
}

function parseBossTestPreview(
  value: unknown,
): { maximumHp: string; level: number } | undefined {
  if (value === undefined) return undefined;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const row = value as Record<string, unknown>;
    if (
      typeof row.maximumHp === 'string' &&
      /^[1-9]\d{0,18}$/.test(row.maximumHp) &&
      BigInt(row.maximumHp) <= 9223372036854775807n &&
      typeof row.level === 'number' &&
      Number.isInteger(row.level) &&
      row.level >= 1 &&
      row.level <= 1000
    )
      return { maximumHp: row.maximumHp, level: row.level };
  }
  throw new BadRequestException(
    'Boss test preview requires positive maximumHp and level between 1 and 1000.',
  );
}

export function buildBossTestEnvelope(
  streamerId: string,
  kind: 'hit' | 'death',
  name: string,
  appearance: StoredBossAppearance,
  now = new Date().toISOString(),
  preview?: { maximumHp: string; level: number },
): RealtimeEnvelope {
  return {
    eventId: randomUUID(),
    streamerId,
    type: 'overlay.boss.test.v1',
    schemaVersion: 1,
    aggregateType: 'overlay',
    aggregateId: streamerId,
    aggregateVersion: '0',
    sequence: '0',
    occurredAt: now,
    payload: { kind, name, appearance, ...(preview ? { preview } : {}) },
  };
}

export function parseOverlayKind(value: string): OverlayKind {
  if (value === 'boss-bar' || value === 'leaderboard' || value === 'alerts') {
    return value;
  }
  throw new BadRequestException({
    statusCode: 400,
    code: 'invalid_overlay_kind',
    message: 'Overlay kind must be boss-bar, leaderboard or alerts.',
  });
}

export function parseAlertTestSource(value: unknown): AlertTestSource {
  if (
    typeof value === 'string' &&
    alertTestSources.includes(value as AlertTestSource)
  ) {
    return value as AlertTestSource;
  }
  throw new BadRequestException({
    statusCode: 400,
    code: 'invalid_alert_test_source',
    message: 'Alert test source is not supported.',
  });
}

export function buildAlertTestEnvelope(
  streamerId: string,
  source: AlertTestSource,
  now = new Date().toISOString(),
  target?: { groupId?: string; variationId?: string },
): RealtimeEnvelope {
  return {
    eventId: randomUUID(),
    streamerId,
    type: 'overlay.alert.test.v1',
    schemaVersion: 1,
    aggregateType: 'overlay',
    aggregateId: streamerId,
    aggregateVersion: '0',
    sequence: '0',
    occurredAt: now,
    payload: {
      hit: {
        source,
        effectiveDamage: testDamage(source),
        ...(source === 'donation' ? { amountMinor: '5000' } : {}),
        ...(target?.groupId ? { groupId: target.groupId } : {}),
        ...(target?.variationId ? { variationId: target.variationId } : {}),
        occurredAt: now,
      },
      actor: { displayName: 'TEST_RAIDER' },
    },
  };
}

function parseOptionalIdentifier(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value))
    return value;
  throw new BadRequestException({
    statusCode: 400,
    code: 'invalid_alert_target',
    message: 'Alert group or variation id is invalid.',
  });
}

function testDamage(source: AlertTestSource): string {
  if (source === 'donation') return '5000';
  if (source === 'channel_points') return '2500';
  if (source === 'follow') return '100';
  return '1000';
}
