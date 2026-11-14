import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import {
  createDatabase,
  TwitchEventSubStore,
  type ClaimedEventSubSubscription,
} from '@boss-battle/database';
import {
  buildDesiredEventSubPlan,
  subscriptionKey,
  TwitchApiError,
  TwitchEventSubClient,
  type ObservedEventSubSubscription,
  type TwitchAppAccessToken,
} from '@boss-battle/twitch';

const leaseDurationMs = 60_000;
const desiredSyncIntervalMs = 60_000;
const enabledAuditIntervalMs = 24 * 60 * 60 * 1_000;
const pendingAuditIntervalMs = 5 * 60 * 1_000;

type ReconciliationAction =
  | Readonly<{ kind: 'create' }>
  | Readonly<{ kind: 'discard' }>
  | Readonly<{ kind: 'remove'; remoteIds: readonly string[] }>
  | Readonly<{
      kind: 'retain';
      observed: ObservedEventSubSubscription;
      duplicateIds: readonly string[];
    }>
  | Readonly<{ kind: 'replace'; remoteIds: readonly string[] }>;

@Injectable()
export class TwitchEventSubReconcilerService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(TwitchEventSubReconcilerService.name);
  private readonly workerId = `${hostname()}:${process.pid}:eventsub:${randomUUID()}`;
  private readonly database = createDatabase(
    process.env.DATABASE_URL ??
      'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle',
  );
  private readonly store = new TwitchEventSubStore(this.database.db);
  private readonly config = eventSubConfig();
  private readonly client =
    this.config === undefined
      ? undefined
      : new TwitchEventSubClient(this.config);
  private running = false;
  private loopPromise?: Promise<void>;
  private nextDesiredSyncAt = 0;
  private appToken?: Readonly<{
    value: TwitchAppAccessToken;
    refreshAt: number;
  }>;

  public onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    if (this.client === undefined) {
      this.logger.warn(
        'Twitch EventSub reconciliation is disabled because its environment is incomplete.',
      );
      return;
    }
    this.running = true;
    this.loopPromise = this.runLoop();
    this.logger.log(`Twitch EventSub reconciler started as ${this.workerId}`);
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
        if (processed === 0) await delay(1_000);
      } catch (error) {
        this.logger.error('Twitch EventSub reconciliation failed', error);
        await delay(2_000);
      }
    }
  }

  private async processBatch(): Promise<number> {
    if (this.client === undefined || this.config === undefined) return 0;
    const now = new Date();
    if (now.getTime() >= this.nextDesiredSyncAt) {
      await this.syncDesired(now);
      this.nextDesiredSyncAt = now.getTime() + desiredSyncIntervalMs;
    }
    const claimed = await this.store.claimBatch({
      workerId: this.workerId,
      now: now.toISOString(),
      staleBefore: new Date(now.getTime() - leaseDurationMs).toISOString(),
      limit: 50,
    });
    if (claimed.length === 0) return 0;

    const token = await this.getAppToken(now);
    const observed = await this.client.listSubscriptions(token);
    for (const subscription of claimed) {
      await this.processOne(subscription, observed, token, now);
    }
    return claimed.length;
  }

  private async syncDesired(now: Date): Promise<void> {
    const connections = await this.store.listConnections();
    for (const connection of connections) {
      const plan = buildDesiredEventSubPlan({
        broadcasterId: connection.broadcasterId,
        grantedScopes: connection.grantedScopes,
      });
      await this.store.syncDesired({
        streamerId: connection.streamerId,
        subscriptions: plan.subscriptions,
        now: now.toISOString(),
      });
      await this.store.setConnectionScopeHealth({
        streamerId: connection.streamerId,
        scopeMissing: plan.unavailable.length > 0,
        now: now.toISOString(),
      });
    }
  }

  private async processOne(
    subscription: ClaimedEventSubSubscription,
    observed: readonly ObservedEventSubSubscription[],
    appToken: string,
    now: Date,
  ): Promise<void> {
    if (this.client === undefined || this.config === undefined) return;
    try {
      const action = decideReconciliationAction({
        subscription,
        observed,
        callbackUrl: this.config.callbackUrl,
      });
      if (action.kind === 'discard') {
        await this.store.deleteObsolete({
          id: subscription.id,
          workerId: this.workerId,
        });
        return;
      }
      if (action.kind === 'remove') {
        for (const remoteId of action.remoteIds) {
          await this.client.deleteSubscription(appToken, remoteId);
        }
        await this.store.deleteObsolete({
          id: subscription.id,
          workerId: this.workerId,
        });
        return;
      }
      if (action.kind === 'replace') {
        for (const remoteId of action.remoteIds) {
          await this.client.deleteSubscription(appToken, remoteId);
        }
      }
      if (action.kind === 'retain') {
        for (const duplicateId of action.duplicateIds) {
          await this.client.deleteSubscription(appToken, duplicateId);
        }
        await this.completeFromObserved(subscription, action.observed, now);
        return;
      }
      const created = await this.client.createSubscription(appToken, {
        type: subscription.type,
        version: subscription.version,
        condition: subscription.condition,
      });
      await this.completeFromObserved(subscription, created, now);
    } catch (error) {
      if (error instanceof TwitchApiError && error.status === 403) {
        await this.store.complete({
          id: subscription.id,
          workerId: this.workerId,
          status: 'authorization_required',
          nextCheckAt: new Date(now.getTime() + 60 * 60 * 1_000).toISOString(),
          now: now.toISOString(),
        });
        return;
      }
      if (error instanceof TwitchApiError && error.status === 401) {
        this.appToken = undefined;
      }
      await this.store.releaseWithBackoff({
        id: subscription.id,
        workerId: this.workerId,
        availableAt: new Date(
          now.getTime() + retryDelayMs(subscription.attemptCount),
        ).toISOString(),
        error: errorMessage(error),
      });
      this.logger.warn(
        `Failed to reconcile EventSub subscription ${subscription.id}: ${errorMessage(error)}`,
      );
    }
  }

  private async completeFromObserved(
    claimed: ClaimedEventSubSubscription,
    observed: ObservedEventSubSubscription,
    now: Date,
  ): Promise<void> {
    const enabled = observed.status === 'enabled';
    await this.store.complete({
      id: claimed.id,
      workerId: this.workerId,
      status: enabled ? 'enabled' : 'verification_pending',
      twitchSubscriptionId: observed.id,
      remoteStatus: observed.status,
      nextCheckAt: new Date(
        now.getTime() +
          (enabled ? enabledAuditIntervalMs : pendingAuditIntervalMs),
      ).toISOString(),
      now: now.toISOString(),
    });
  }

  private async getAppToken(now: Date): Promise<string> {
    if (this.client === undefined)
      throw new Error('EventSub is not configured.');
    if (
      this.appToken !== undefined &&
      now.getTime() < this.appToken.refreshAt
    ) {
      return this.appToken.value.accessToken;
    }
    const value = await this.client.createAppAccessToken();
    this.appToken = {
      value,
      refreshAt:
        now.getTime() + Math.max(value.expiresInSeconds - 300, 30) * 1_000,
    };
    return value.accessToken;
  }
}

export function decideReconciliationAction(input: {
  subscription: ClaimedEventSubSubscription;
  observed: readonly ObservedEventSubSubscription[];
  callbackUrl: string;
}): ReconciliationAction {
  const remoteId = input.subscription.twitchSubscriptionId;
  const matches = input.observed.filter(
    (candidate) =>
      subscriptionKey(candidate) === subscriptionKey(input.subscription) &&
      candidate.transport.method === 'webhook' &&
      candidate.transport.callback === input.callbackUrl,
  );
  if (!input.subscription.desired) {
    const remoteIds = uniqueStrings([
      ...matches.map((candidate) => candidate.id),
      ...(remoteId !== null &&
      matches.some((candidate) => candidate.id === remoteId)
        ? [remoteId]
        : []),
    ]);
    return remoteIds.length === 0
      ? { kind: 'discard' }
      : { kind: 'remove', remoteIds };
  }
  const healthy = matches.filter((candidate) =>
    ['enabled', 'webhook_callback_verification_pending'].includes(
      candidate.status,
    ),
  );
  const keeper =
    healthy.find((candidate) => candidate.id === remoteId) ??
    healthy.find((candidate) => candidate.status === 'enabled') ??
    healthy[0];
  if (keeper !== undefined) {
    return {
      kind: 'retain',
      observed: keeper,
      duplicateIds: matches
        .filter((candidate) => candidate.id !== keeper.id)
        .map((candidate) => candidate.id),
    };
  }
  return matches.length === 0
    ? { kind: 'create' }
    : { kind: 'replace', remoteIds: matches.map((candidate) => candidate.id) };
}

export function retryDelayMs(attemptCount: number): number {
  return Math.min(
    1_000 * 2 ** Math.min(Math.max(attemptCount - 1, 0), 9),
    5 * 60_000,
  );
}

function eventSubConfig() {
  const clientId = process.env.TWITCH_CLIENT_ID;
  const clientSecret = process.env.TWITCH_CLIENT_SECRET;
  const callbackUrl = process.env.TWITCH_EVENTSUB_CALLBACK_URL;
  const webhookSecret = process.env.TWITCH_EVENTSUB_SECRET;
  if (
    clientId === undefined ||
    clientSecret === undefined ||
    callbackUrl === undefined ||
    webhookSecret === undefined
  ) {
    return undefined;
  }
  return { clientId, clientSecret, callbackUrl, webhookSecret };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function uniqueStrings(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
