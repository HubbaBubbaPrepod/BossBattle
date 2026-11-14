import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import {
  BattleStore,
  createDatabase,
  InboundEventStore,
  type ClaimedInboundEvent,
} from '@boss-battle/database';
import { normalizeTwitchEventSub } from '@boss-battle/twitch';

const idleDelayMs = 250;
const leaseDurationMs = 30_000;

@Injectable()
export class InboundEventProcessorService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(InboundEventProcessorService.name);
  private readonly workerId = `${hostname()}:${process.pid}:inbox:${randomUUID()}`;
  private readonly database = createDatabase(
    process.env.DATABASE_URL ??
      'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle',
  );
  private readonly inbox = new InboundEventStore(this.database.db);
  private readonly battles = new BattleStore(this.database.db);
  private running = false;
  private loopPromise?: Promise<void>;

  public onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.running = true;
    this.loopPromise = this.runLoop();
    this.logger.log(`Inbound event processor started as ${this.workerId}`);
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
        if (processed === 0) await delay(idleDelayMs);
      } catch (error) {
        this.logger.error('Inbound event polling failed', error);
        await delay(1_000);
      }
    }
  }

  private async processBatch(): Promise<number> {
    const now = new Date();
    const events = await this.inbox.claimBatch({
      workerId: this.workerId,
      now: now.toISOString(),
      staleBefore: new Date(now.getTime() - leaseDurationMs).toISOString(),
      limit: 50,
    });
    for (const event of events) await this.processOne(event);
    return events.length;
  }

  private async processOne(event: ClaimedInboundEvent): Promise<void> {
    const now = new Date();
    try {
      const normalized = normalizeClaimedEvent(event);
      if (normalized.kind === 'ignored') {
        await this.inbox.markProcessed({
          eventId: event.id,
          workerId: this.workerId,
          outcome: normalized.outcome,
          processedAt: now.toISOString(),
        });
        return;
      }
      if (normalized.kind === 'payment_damage') {
        await this.battles.applyDamage({
          battleId: normalized.battleId,
          provider: event.provider,
          providerEventId: event.providerEventId,
          providerEventType: event.providerEventType,
          rawPayload: event.rawPayload,
          paymentTransactionId: normalized.transactionId,
          twitchUserId: normalized.twitchUserId,
          displayName: normalized.displayName,
          calculation: 'trusted_simulation',
          source: 'donation',
          attemptedDamage: normalized.attemptedDamage,
          occurredAt: normalized.occurredAt,
          appliedAt: now.toISOString(),
          persistedEvent: { id: event.id, workerId: this.workerId },
        });
        return;
      }
      let battle = await this.battles.getActiveBattle(event.streamerId);
      if (battle === undefined) {
        await this.battles.recoverLatestDefeatedBattle(event.streamerId);
        battle = await this.battles.getActiveBattle(event.streamerId);
      }
      if (battle === undefined) {
        await this.inbox.markProcessed({
          eventId: event.id,
          workerId: this.workerId,
          outcome: 'ignored_no_active_battle',
          processedAt: now.toISOString(),
        });
        return;
      }
      await this.battles.applyDamage({
        battleId: battle.id,
        provider: event.provider,
        providerEventId: event.providerEventId,
        providerEventType: event.providerEventType,
        rawPayload: event.rawPayload,
        twitchUserId: normalized.twitchUserId,
        displayName: normalized.displayName,
        calculation: 'rules',
        ruleInput: normalized.ruleInput,
        occurredAt: normalized.occurredAt,
        appliedAt: now.toISOString(),
        persistedEvent: { id: event.id, workerId: this.workerId },
      });
    } catch (error) {
      await this.inbox.releaseWithBackoff({
        eventId: event.id,
        workerId: this.workerId,
        availableAt: new Date(
          now.getTime() + retryDelayMs(event.attemptCount),
        ).toISOString(),
        error: errorMessage(error),
      });
      this.logger.warn(
        `Failed to process inbound event ${event.id}: ${errorMessage(error)}`,
      );
    }
  }
}

export function normalizeClaimedEvent(event: ClaimedInboundEvent) {
  if (event.provider === 'donation_alerts') {
    return {
      kind: 'ignored',
      outcome: 'ignored_donation_alerts_disabled',
    } as const;
  }
  if (event.provider === 'boss_battle_payment') {
    return normalizePaymentDamage(event);
  }
  if (event.provider !== 'twitch_eventsub') {
    return { kind: 'ignored', outcome: 'unsupported_provider' } as const;
  }
  return normalizeTwitchEventSub({
    messageId: event.providerEventId,
    subscriptionType: event.providerEventType,
    payload: event.rawPayload,
    fallbackOccurredAt: event.occurredAt ?? event.receivedAt,
  });
}

function normalizePaymentDamage(event: ClaimedInboundEvent) {
  if (
    event.providerEventType !== 'payment.succeeded.v1' ||
    typeof event.rawPayload !== 'object' ||
    event.rawPayload === null ||
    Array.isArray(event.rawPayload)
  ) {
    return { kind: 'ignored', outcome: 'invalid_payment_event' } as const;
  }
  const payload = event.rawPayload as Record<string, unknown>;
  if (
    typeof payload.transactionId !== 'string' ||
    payload.transactionId.length === 0 ||
    typeof payload.battleId !== 'string' ||
    payload.battleId.length === 0 ||
    typeof payload.attemptedDamage !== 'string' ||
    !/^\d+$/.test(payload.attemptedDamage) ||
    typeof payload.twitchUserId !== 'string' ||
    payload.twitchUserId.length === 0 ||
    typeof payload.displayName !== 'string' ||
    payload.displayName.length === 0
  ) {
    return { kind: 'ignored', outcome: 'invalid_payment_event' } as const;
  }
  return {
    kind: 'payment_damage',
    transactionId: payload.transactionId,
    battleId: payload.battleId,
    attemptedDamage: BigInt(payload.attemptedDamage),
    twitchUserId: payload.twitchUserId,
    displayName: payload.displayName,
    occurredAt: event.occurredAt ?? event.receivedAt,
  } as const;
}

export function retryDelayMs(attemptCount: number): number {
  return Math.min(
    1_000 * 2 ** Math.min(Math.max(attemptCount - 1, 0), 6),
    60_000,
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
