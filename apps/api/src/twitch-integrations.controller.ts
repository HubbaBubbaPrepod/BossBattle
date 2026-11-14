import { Controller, Get, UseGuards } from '@nestjs/common';
import type {
  DashboardSession,
  TwitchIntegrationSnapshot,
} from '@boss-battle/database';
import { bossBattleTwitchScopes } from '@boss-battle/twitch';
import { DatabaseService } from './database.service.js';
import {
  CurrentSession,
  DashboardSessionGuard,
  StreamerAccessGuard,
} from './session-auth.js';

@Controller('api/v1/integrations/twitch')
@UseGuards(DashboardSessionGuard, StreamerAccessGuard)
export class TwitchIntegrationsController {
  public constructor(private readonly database: DatabaseService) {}

  @Get()
  public async get(@CurrentSession() session: DashboardSession) {
    const snapshot = await this.database.twitchIntegrationStore.getForStreamer(
      session.streamerId,
    );
    return serializeIntegration(snapshot);
  }
}

export function serializeIntegration(snapshot: TwitchIntegrationSnapshot) {
  const grantedScopes = snapshot.connection?.scopes ?? [];
  const missingScopes = bossBattleTwitchScopes.filter(
    (scope) => !grantedScopes.includes(scope),
  );
  const desiredSubscriptions = snapshot.subscriptions.filter(
    (subscription) => subscription.desired,
  );
  const subscriptionsHealthy =
    desiredSubscriptions.length > 0 &&
    desiredSubscriptions.every(
      (subscription) => subscription.status === 'enabled',
    );
  const rewardsHealthy = snapshot.rewards.every(
    (reward) => reward.status === 'synchronized',
  );
  const connectionHealthy =
    snapshot.connection?.status === 'connected' && missingScopes.length === 0;

  return {
    healthy: connectionHealthy && subscriptionsHealthy && rewardsHealthy,
    requiredScopes: [...bossBattleTwitchScopes],
    grantedScopes,
    missingScopes,
    connection:
      snapshot.connection === undefined
        ? null
        : {
            status: snapshot.connection.status,
            accessTokenExpiresAt: snapshot.connection.accessTokenExpiresAt,
            grantedAt: snapshot.connection.grantedAt,
            lastValidatedAt: snapshot.connection.lastValidatedAt,
            lastError: snapshot.connection.lastError,
            updatedAt: snapshot.connection.updatedAt,
          },
    eventSub: {
      healthy: subscriptionsHealthy,
      items: snapshot.subscriptions.map((subscription) => ({
        type: subscription.type,
        version: subscription.version,
        desired: subscription.desired,
        status: subscription.status,
        remoteStatus: subscription.remoteStatus,
        lastError: subscription.lastError,
        lastReconciledAt: subscription.lastReconciledAt,
      })),
    },
    channelPoints: {
      healthy: rewardsHealthy,
      items: snapshot.rewards.map((reward) => ({
        slot: reward.slot,
        twitchRewardId: reward.twitchRewardId,
        title: reward.title,
        cost: reward.cost?.toString() ?? null,
        enabled: reward.enabled,
        status: reward.status,
        lastError: reward.lastError,
        lastSynchronizedAt: reward.lastSynchronizedAt,
      })),
    },
  };
}
