import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { OverlayKind } from '@boss-battle/database';
import { BattlesService } from './battles.service.js';
import { DatabaseService } from './database.service.js';
import { RealtimeTokenService } from './realtime-token.service.js';
import {
  defaultLeaderboardOptions,
  type LeaderboardOverlayOptions,
} from './overlay-options.js';

@Injectable()
export class OverlayService {
  public constructor(
    private readonly database: DatabaseService,
    private readonly battles: BattlesService,
    private readonly realtimeTokens: RealtimeTokenService,
  ) {}

  public async rotateKey(streamerId: string, kind: OverlayKind) {
    const token = randomBytes(32).toString('base64url');
    const now = new Date().toISOString();
    await this.database.overlayKeyStore.rotate({
      streamerId,
      kind,
      token,
      now,
    });
    return {
      kind,
      token,
      path: `/overlay/${token}/${kind}`,
      createdAt: now,
    };
  }

  public async revokeKey(streamerId: string, kind: OverlayKind) {
    const revoked = await this.database.overlayKeyStore.revoke({
      streamerId,
      kind,
      now: new Date().toISOString(),
    });
    return { kind, revoked };
  }

  public async validateAlertTestTarget(
    streamerId: string,
    source: string,
    groupId: string | undefined,
    variationId: string | undefined,
  ): Promise<void> {
    if (groupId === undefined) {
      if (variationId !== undefined)
        throw new BadRequestException('Укажите группу тестовой вариации.');
      return;
    }
    const { document } = await this.database.alertWidgetStore.getOrCreate(
      streamerId,
      new Date().toISOString(),
    );
    const group = document.groups?.find((item) => item.id === groupId);
    if (!group && (document.groups?.length || groupId !== 'main')) {
      throw new NotFoundException(
        'Группа не найдена. Сохраните настройки и повторите тест.',
      );
    }
    if (variationId === undefined) return;
    const variation = group?.variations.find(
      (item) => item.id === variationId && item.source === source,
    );
    if (!variation) {
      throw new NotFoundException(
        'Вариация не найдена. Сохраните настройки и повторите тест.',
      );
    }
    if (!variation.enabled) {
      throw new ConflictException('Включите вариацию перед тестом в OBS.');
    }
  }

  public async bootstrap(
    token: string,
    kind: OverlayKind,
    leaderboardOptions?: LeaderboardOverlayOptions,
    leaderboardWidgetId?: string,
    alertGroupId?: string,
    pendingAlertIds: string[] = [],
  ) {
    const access = await this.database.overlayKeyStore.resolve({
      token,
      kind,
      now: new Date().toISOString(),
    });
    if (access === undefined) throw overlayNotFound();

    const leaderboardWidgetSettings =
      kind === 'leaderboard' && leaderboardWidgetId !== undefined
        ? await this.database.leaderboardWidgetStore.getOrCreate(
            access.streamerId,
            new Date().toISOString(),
          )
        : undefined;
    const leaderboardWidget = leaderboardWidgetSettings?.document.widgets.find(
      (widget) => widget.id === leaderboardWidgetId,
    );
    if (leaderboardWidgetId !== undefined && leaderboardWidget === undefined) {
      throw overlayNotFound();
    }
    const leaderboard =
      kind === 'leaderboard'
        ? leaderboardWidget === undefined
          ? (leaderboardOptions ?? defaultLeaderboardOptions)
          : { period: leaderboardWidget.period, limit: leaderboardWidget.limit }
        : undefined;
    const alertWidget =
      kind === 'alerts'
        ? await this.database.alertWidgetStore.getOrCreate(
            access.streamerId,
            new Date().toISOString(),
          )
        : undefined;
    const groups = alertWidget?.document.groups;
    const defaultAlertGroupId = groups?.[0]?.id ?? 'main';
    if (
      alertGroupId !== undefined &&
      !(groups?.length
        ? groups.some((group) => group.id === alertGroupId)
        : alertGroupId === defaultAlertGroupId)
    ) {
      throw overlayNotFound();
    }
    const realtime = this.realtimeTokens.issue(
      access.streamerId,
      kind,
      leaderboard,
      leaderboardWidget?.id,
      access.keyId,
      ...(kind === 'alerts' ? [alertGroupId ?? defaultAlertGroupId] : []),
    );
    return {
      schemaVersion: 1,
      overlayKind: kind,
      streamer: {
        publicSlug: access.publicSlug,
        displayName: access.twitchDisplayName,
      },
      theme: { schemaVersion: 1, preset: 'default' },
      snapshot: await this.buildSnapshot(access.streamerId, kind, leaderboard),
      ...(alertWidget === undefined
        ? {}
        : {
            alertWidget: {
              document: alertWidget.document,
              version: alertWidget.version.toString(),
            },
          }),
      ...(kind === 'alerts' && pendingAlertIds.length > 0
        ? {
            hiddenAlertIds:
              await this.database.moderatorAccessStore.findHiddenAlertIds(
                access.streamerId,
                pendingAlertIds,
              ),
          }
        : {}),
      ...(leaderboardWidget === undefined
        ? {}
        : {
            leaderboardWidget: {
              id: leaderboardWidget.id,
              name: leaderboardWidget.name,
              period: leaderboardWidget.period,
              limit: leaderboardWidget.limit,
              style: leaderboardWidget.style,
              ...(leaderboardWidget.display === undefined
                ? {}
                : { display: leaderboardWidget.display }),
              layers: leaderboardWidget.layers ?? [],
              version: leaderboardWidgetSettings?.version.toString(),
            },
          }),
      realtime: {
        namespace: '/realtime',
        ...realtime,
      },
    };
  }

  public isKeyActive(streamerId: string, kind: OverlayKind, keyId: string) {
    return this.database.overlayKeyStore.isActive(streamerId, kind, keyId);
  }

  public async buildSnapshot(
    streamerId: string,
    kind: OverlayKind,
    leaderboardOptions?: LeaderboardOverlayOptions,
  ) {
    const battle = await this.battles.getActiveBattle(streamerId);
    const leaderboard =
      kind === 'leaderboard'
        ? await this.buildLeaderboard(
            streamerId,
            battle,
            leaderboardOptions ?? defaultLeaderboardOptions,
          )
        : null;
    return {
      type: 'battle.snapshot.v1',
      schemaVersion: 1,
      overlayKind: kind,
      battle,
      leaderboard,
      latestSequence: battle?.sequence ?? '0',
      generatedAt: new Date().toISOString(),
    };
  }

  private async buildLeaderboard(
    streamerId: string,
    battle: Awaited<ReturnType<BattlesService['getActiveBattle']>>,
    options: LeaderboardOverlayOptions,
  ) {
    if (options.period === 'current-boss') {
      return battle === null
        ? null
        : this.battles.getLeaderboard(streamerId, battle.id, options.limit);
    }
    const since =
      options.period === '7-days'
        ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1_000).toISOString()
        : undefined;
    return this.battles.getStreamerLeaderboard(
      streamerId,
      options.period,
      options.limit,
      since,
    );
  }
}

function overlayNotFound(): NotFoundException {
  return new NotFoundException({
    statusCode: 404,
    code: 'overlay_not_found',
    message: 'Overlay was not found.',
  });
}
