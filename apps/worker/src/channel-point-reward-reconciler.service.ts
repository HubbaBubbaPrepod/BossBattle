import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import {
  AuthStore,
  BattleStore,
  ChannelPointRewardStore,
  createDatabase,
  type ClaimedChannelPointReward,
} from '@boss-battle/database';
import {
  rewardMatchesDesired,
  TokenCipher,
  TwitchApiError,
  TwitchAuthClient,
  TwitchChannelPointsClient,
  type DesiredTwitchCustomReward,
  type TwitchCustomReward,
} from '@boss-battle/twitch';
import {
  TwitchAuthorizationUnavailableError,
  TwitchTokenRefreshBusyError,
  TwitchUserTokenManager,
} from './twitch-user-token-manager.js';

const leaseDurationMs = 60_000;
const auditIntervalMs = 6 * 60 * 60 * 1_000;

@Injectable()
export class ChannelPointRewardReconcilerService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(
    ChannelPointRewardReconcilerService.name,
  );
  private readonly workerId = `${hostname()}:${process.pid}:rewards:${randomUUID()}`;
  private readonly database = createDatabase(
    process.env.DATABASE_URL ??
      'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle',
  );
  private readonly rewards = new ChannelPointRewardStore(this.database.db);
  private readonly battles = new BattleStore(this.database.db);
  private readonly auth = new AuthStore(this.database.db);
  private readonly integration = createIntegration(this.auth, this.workerId);
  private running = false;
  private loopPromise?: Promise<void>;

  public onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    if (this.integration === undefined) {
      this.logger.warn(
        'Channel Points reconciliation is disabled because its environment is incomplete.',
      );
    }
    this.running = true;
    this.loopPromise = this.runLoop();
    this.logger.log(`Channel Points reconciler started as ${this.workerId}`);
  }

  public async onApplicationShutdown(): Promise<void> {
    this.running = false;
    await this.loopPromise;
    await this.database.client.end();
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      try {
        const processed = await this.processBatch();
        const activated = await this.activateReadyBattles();
        if (processed === 0 && activated === 0) await delay(500);
      } catch (error) {
        this.logger.error('Channel Points reconciliation failed', error);
        await delay(2_000);
      }
    }
  }

  private async processBatch(): Promise<number> {
    if (this.integration === undefined) return 0;
    const now = new Date();
    const claimed = await this.rewards.claimBatch({
      workerId: this.workerId,
      now: now.toISOString(),
      staleBefore: new Date(now.getTime() - leaseDurationMs).toISOString(),
      limit: 50,
    });
    const groups = groupByStreamer(claimed);
    for (const group of groups) await this.processStreamer(group, now);
    return claimed.length;
  }

  private async processStreamer(
    group: readonly ClaimedChannelPointReward[],
    now: Date,
  ): Promise<void> {
    if (this.integration === undefined || group.length === 0) return;
    const first = group[0];
    if (first === undefined) return;
    try {
      let accessToken = await this.integration.tokens.getAccessToken(
        first.streamerId,
        now,
      );
      let observed: readonly TwitchCustomReward[];
      try {
        observed = await this.integration.client.listManageableRewards({
          broadcasterId: first.broadcasterId,
          userAccessToken: accessToken,
        });
      } catch (error) {
        if (!(error instanceof TwitchApiError) || error.status !== 401) {
          throw error;
        }
        accessToken = await this.integration.tokens.getAccessToken(
          first.streamerId,
          now,
          true,
        );
        observed = await this.integration.client.listManageableRewards({
          broadcasterId: first.broadcasterId,
          userAccessToken: accessToken,
        });
      }
      for (const task of group) {
        await this.processReward(task, observed, accessToken, now);
      }
    } catch (error) {
      const ids = group.map((task) => task.id);
      if (error instanceof TwitchAuthorizationUnavailableError) {
        await this.rewards.markUnavailable({
          ids,
          workerId: this.workerId,
          status: 'authorization_required',
          error: error.message,
          nextCheckAt: new Date(now.getTime() + 60 * 60 * 1_000).toISOString(),
        });
        return;
      }
      if (error instanceof TwitchApiError && error.status === 403) {
        await this.rewards.markUnavailable({
          ids,
          workerId: this.workerId,
          status: 'unsupported_channel',
          error: error.message,
          nextCheckAt: new Date(
            now.getTime() + 24 * 60 * 60 * 1_000,
          ).toISOString(),
        });
        return;
      }
      const attemptCount = Math.max(...group.map((task) => task.attemptCount));
      await this.rewards.releaseWithBackoff({
        ids,
        workerId: this.workerId,
        availableAt: new Date(
          now.getTime() + retryDelayMs(attemptCount),
        ).toISOString(),
        error: errorMessage(error),
      });
      if (!(error instanceof TwitchTokenRefreshBusyError)) {
        this.logger.warn(
          `Failed to reconcile Channel Points rewards for ${first.streamerId}: ${errorMessage(error)}`,
        );
      }
    }
  }

  private async processReward(
    task: ClaimedChannelPointReward,
    observed: readonly TwitchCustomReward[],
    accessToken: string,
    now: Date,
  ): Promise<void> {
    if (this.integration === undefined) return;
    const desired = desiredReward(task);
    let remote =
      (task.twitchRewardId === null
        ? undefined
        : observed.find((candidate) => candidate.id === task.twitchRewardId)) ??
      observed.find((candidate) => rewardMatchesDesired(candidate, desired));

    if (!task.desiredEnabled && remote === undefined) {
      await this.complete(task, undefined, now);
      return;
    }
    if (remote === undefined) {
      remote = await this.integration.client.createReward({
        broadcasterId: task.broadcasterId,
        userAccessToken: accessToken,
        reward: desired,
      });
    } else if (!rewardMatchesDesired(remote, desired)) {
      remote = await this.integration.client.updateReward({
        broadcasterId: task.broadcasterId,
        rewardId: remote.id,
        userAccessToken: accessToken,
        reward: desired,
      });
    }
    await this.complete(task, remote, now);
  }

  private async complete(
    task: ClaimedChannelPointReward,
    remote: TwitchCustomReward | undefined,
    now: Date,
  ): Promise<void> {
    const completed = await this.rewards.complete({
      id: task.id,
      workerId: this.workerId,
      twitchRewardId: remote?.id ?? null,
      observedTitle: remote?.title ?? null,
      observedPrompt: remote?.prompt ?? null,
      observedCost: remote?.cost ?? null,
      observedEnabled: remote?.enabled ?? null,
      synchronizedAt: now.toISOString(),
      nextCheckAt: new Date(now.getTime() + auditIntervalMs).toISOString(),
    });
    if (completed && task.desiredBattleId !== null) {
      await this.battles.refreshActiveChannelPointRewards(task.desiredBattleId);
    }
  }

  private async activateReadyBattles(): Promise<number> {
    const battleIds = await this.battles.listPreparingBattleIds(50);
    let activated = 0;
    for (const battleId of battleIds) {
      try {
        const battle = await this.battles.activatePreparedBattle({
          battleId,
          activatedAt: new Date().toISOString(),
        });
        if (battle?.status === 'active') activated += 1;
      } catch (error) {
        this.logger.error(`Failed to activate battle ${battleId}`, error);
      }
    }
    return activated;
  }
}

export function desiredReward(
  task: ClaimedChannelPointReward,
): DesiredTwitchCustomReward {
  return {
    title: task.desiredTitle,
    prompt: task.desiredPrompt,
    cost: task.desiredCost,
    enabled: task.desiredEnabled,
    skipRequestQueue: true,
  };
}

export function retryDelayMs(attemptCount: number): number {
  return Math.min(
    1_000 * 2 ** Math.min(Math.max(attemptCount - 1, 0), 9),
    5 * 60_000,
  );
}

function groupByStreamer(
  tasks: readonly ClaimedChannelPointReward[],
): readonly (readonly ClaimedChannelPointReward[])[] {
  const groups = new Map<string, ClaimedChannelPointReward[]>();
  for (const task of tasks) {
    const group = groups.get(task.streamerId) ?? [];
    group.push(task);
    groups.set(task.streamerId, group);
  }
  return [...groups.values()];
}

function createIntegration(authStore: AuthStore, workerId: string) {
  const clientId = process.env.TWITCH_CLIENT_ID;
  const clientSecret = process.env.TWITCH_CLIENT_SECRET;
  const redirectUri = process.env.TWITCH_REDIRECT_URI;
  const keyId = process.env.TOKEN_ENCRYPTION_KEY_ID ?? 'primary';
  const encodedKey = process.env.TOKEN_ENCRYPTION_KEY;
  if (
    clientId === undefined ||
    clientSecret === undefined ||
    redirectUri === undefined ||
    encodedKey === undefined
  ) {
    return undefined;
  }
  const cipher = TokenCipher.fromBase64(keyId, encodedKey);
  const authClient = new TwitchAuthClient({
    clientId,
    clientSecret,
    redirectUri,
  });
  return {
    client: new TwitchChannelPointsClient({ clientId }),
    tokens: new TwitchUserTokenManager(authStore, authClient, cipher, workerId),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
