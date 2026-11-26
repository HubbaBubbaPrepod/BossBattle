import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import {
  alertReplayStreamKey,
  createDatabase,
  OutboxStore,
  type ClaimedOutboxEvent,
} from '@boss-battle/database';
import { createClient, type RedisClientType } from 'redis';

const streamName = 'boss-battle:events';
const idleDelayMs = 250;
const leaseDurationMs = 30_000;
const alertReplayMaxEvents = 512;
const alertReplayIdleSeconds = 15 * 60;

@Injectable()
export class OutboxPublisherService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(OutboxPublisherService.name);
  private readonly workerId = `${hostname()}:${process.pid}:${randomUUID()}`;
  private readonly database = createDatabase(
    process.env.DATABASE_URL ??
      'postgresql://boss_battle:boss_battle_dev@localhost:55432/boss_battle',
  );
  private readonly outbox = new OutboxStore(this.database.db);
  private readonly redis: RedisClientType = createClient({
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
  });
  private running = false;
  private loopPromise?: Promise<void>;
  private lastRedisErrorLogAt = 0;

  public async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    this.redis.on('error', (error) => {
      const now = Date.now();
      if (now - this.lastRedisErrorLogAt >= 5_000) {
        this.lastRedisErrorLogAt = now;
        this.logger.warn(`Redis unavailable: ${errorMessage(error)}`);
      }
    });
    await this.redis.connect();
    this.running = true;
    this.loopPromise = this.runLoop();
    this.logger.log(`Outbox publisher started as ${this.workerId}`);
  }

  public async onApplicationShutdown(): Promise<void> {
    this.running = false;
    await this.loopPromise;
    if (this.redis.isOpen) await this.redis.close();
    await this.database.client.end();
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      try {
        const processed = await this.processBatch();
        if (processed === 0) await delay(idleDelayMs);
      } catch (error) {
        this.logger.error('Outbox polling failed', error);
        await delay(1_000);
      }
    }
  }

  private async processBatch(): Promise<number> {
    const now = new Date();
    const events = await this.outbox.claimBatch({
      workerId: this.workerId,
      now: now.toISOString(),
      staleBefore: new Date(now.getTime() - leaseDurationMs).toISOString(),
      limit: 50,
    });
    for (const event of events) {
      await this.publishOne(event);
    }
    return events.length;
  }

  private async publishOne(event: ClaimedOutboxEvent): Promise<void> {
    const envelope = createRealtimeEnvelope(event);
    const serialized = JSON.stringify(envelope);
    try {
      const publication = this.redis.multi().xAdd(streamName, '*', {
        eventId: event.id,
        streamerId: event.streamerId,
        aggregateId: event.aggregateId,
        eventType: event.eventType,
        payload: serialized,
      });
      if (
        event.eventType === 'battle.hit.v1' ||
        event.eventType === 'overlay.alert.hidden.v1'
      ) {
        const key = alertReplayStreamKey(event.streamerId);
        publication
          .xAdd(
            key,
            '*',
            { payload: serialized },
            {
              TRIM: { strategy: 'MAXLEN', threshold: alertReplayMaxEvents },
            },
          )
          .expire(key, alertReplayIdleSeconds);
      }
      await publication
        .publish(`boss-battle:streamer:${event.streamerId}`, serialized)
        .exec();
      const marked = await this.outbox.markPublished({
        eventId: event.id,
        workerId: this.workerId,
        publishedAt: new Date().toISOString(),
      });
      if (!marked) {
        this.logger.warn(`Lost outbox lease after publishing ${event.id}`);
      }
    } catch (error) {
      await this.outbox.releaseWithBackoff({
        eventId: event.id,
        workerId: this.workerId,
        availableAt: new Date(
          Date.now() + retryDelayMs(event.attemptCount),
        ).toISOString(),
        error: errorMessage(error),
      });
      this.logger.warn(`Failed to publish ${event.id}: ${errorMessage(error)}`);
    }
  }
}

export function createRealtimeEnvelope(event: ClaimedOutboxEvent) {
  return {
    eventId: event.id,
    streamerId: event.streamerId,
    type: event.eventType,
    schemaVersion: event.schemaVersion,
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    aggregateVersion: event.aggregateVersion.toString(),
    sequence: realtimeSequence(event),
    occurredAt: event.createdAt,
    payload: event.payload,
  };
}

function realtimeSequence(event: ClaimedOutboxEvent): string {
  if (typeof event.payload === 'object' && event.payload !== null) {
    const payload = event.payload as Record<string, unknown>;
    if (typeof payload.battleSequence === 'string') {
      return payload.battleSequence;
    }
    if (typeof payload.battleSequence === 'number') {
      return payload.battleSequence.toString();
    }
    for (const key of ['battle', 'hit']) {
      const nested = payload[key];
      if (typeof nested !== 'object' || nested === null) continue;
      const sequence = (nested as Record<string, unknown>).sequence;
      if (typeof sequence === 'string') return sequence;
      if (typeof sequence === 'number') return sequence.toString();
    }
  }
  return event.aggregateVersion.toString();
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
