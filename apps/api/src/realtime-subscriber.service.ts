import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { RealtimeGateway, type RealtimeEnvelope } from './realtime.gateway.js';

const channelPattern = 'boss-battle:streamer:*';

@Injectable()
export class RealtimeSubscriberService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(RealtimeSubscriberService.name);
  private running = false;
  private client?: RedisClientType;
  private loop?: Promise<void>;
  private lastRedisWarningAt = 0;

  public constructor(private readonly gateway: RealtimeGateway) {}

  public onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.running = true;
    this.loop = this.runLoop();
  }

  public async onApplicationShutdown(): Promise<void> {
    this.running = false;
    destroyRedisClient(this.client);
    await this.loop;
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      const client: RedisClientType = createClient({
        url: process.env.REDIS_URL ?? 'redis://localhost:6379',
        socket: { connectTimeout: 2_000, reconnectStrategy: false },
      });
      this.client = client;
      client.on('error', (error) => {
        this.warnRedisUnavailable(error.message);
      });
      try {
        await client.connect();
        await client.pSubscribe(channelPattern, (message) => {
          const envelope = parseRealtimeEnvelope(message);
          if (envelope !== undefined) this.gateway.broadcast(envelope);
        });
        this.logger.log('Redis realtime subscriber connected');
        this.gateway.requestResync('redis_subscriber_connected');
        await waitForRedisDisconnect(client);
      } catch {
        this.warnRedisUnavailable();
      } finally {
        destroyRedisClient(client);
        if (this.client === client) this.client = undefined;
      }
      if (this.running) await delay(1_000);
    }
  }

  private warnRedisUnavailable(detail?: string): void {
    const now = Date.now();
    if (now - this.lastRedisWarningAt < 5_000) return;
    this.lastRedisWarningAt = now;
    this.logger.warn(
      `Redis realtime subscriber unavailable${detail ? `: ${detail}` : ''}`,
    );
  }
}

function destroyRedisClient(client: RedisClientType | undefined): void {
  if (client === undefined || !client.isOpen) return;
  try {
    client.destroy();
  } catch {
    // A concurrent Redis error may close the socket between isOpen and destroy.
  }
}

export function parseRealtimeEnvelope(
  serialized: string,
): RealtimeEnvelope | undefined {
  try {
    const value: unknown = JSON.parse(serialized);
    if (typeof value !== 'object' || value === null) return undefined;
    const envelope = value as Partial<RealtimeEnvelope>;
    if (
      typeof envelope.eventId !== 'string' ||
      typeof envelope.streamerId !== 'string' ||
      typeof envelope.type !== 'string' ||
      typeof envelope.schemaVersion !== 'number' ||
      typeof envelope.aggregateId !== 'string' ||
      typeof envelope.aggregateVersion !== 'string' ||
      typeof envelope.sequence !== 'string'
    ) {
      return undefined;
    }
    return value as RealtimeEnvelope;
  } catch {
    return undefined;
  }
}

type RedisDisconnectEventSource = Readonly<{
  once(event: 'end' | 'error', listener: () => void): unknown;
  off(event: 'end' | 'error', listener: () => void): unknown;
}>;

export function waitForRedisDisconnect(
  client: RedisDisconnectEventSource,
): Promise<void> {
  return new Promise((resolve) => {
    const disconnected = () => {
      client.off('end', disconnected);
      client.off('error', disconnected);
      resolve();
    };
    client.once('end', disconnected);
    client.once('error', disconnected);
  });
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
