import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { alertReplayStreamKey } from '@boss-battle/database';
import { createClient, type RedisClientType } from 'redis';
import { DatabaseService } from './database.service.js';
import { parseRealtimeEnvelope } from './realtime-subscriber.service.js';

const replayPageSize = 64;
const maxStreamIdPart = 18_446_744_073_709_551_615n;

@Injectable()
export class AlertReplayService implements OnApplicationShutdown {
  private readonly redis: RedisClientType = createClient({
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
    socket: { connectTimeout: 2_000, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  private connecting?: Promise<unknown>;

  public constructor(private readonly database: DatabaseService) {
    this.redis.on('error', () => {
      // Request failures are reported as a retryable 503.
    });
  }

  public onApplicationShutdown(): void {
    if (this.redis.isOpen) this.redis.destroy();
  }

  public async read(token: string, after: unknown) {
    const access = await this.database.overlayKeyStore.resolve({
      token,
      kind: 'alerts',
      now: new Date().toISOString(),
    });
    if (access === undefined) throw new NotFoundException();
    const cursor = parseCursor(after);
    const key = alertReplayStreamKey(access.streamerId);
    try {
      if (!this.redis.isReady) {
        this.connecting ??= this.redis.connect().finally(() => {
          this.connecting = undefined;
        });
        await this.connecting;
      }
      if (cursor === undefined) {
        const [latest] = await this.redis.xRevRange(key, '+', '-', {
          COUNT: 1,
        });
        return {
          cursor: latest?.id ?? '0-0',
          events: [],
          hasMore: false,
        };
      }
      const entries = await this.redis.xRange(key, `(${cursor}`, '+', {
        COUNT: replayPageSize + 1,
      });
      const page = entries.slice(0, replayPageSize);
      const events = page
        .map(({ message }) => parseRealtimeEnvelope(message.payload))
        .filter(
          (event) =>
            event?.streamerId === access.streamerId &&
            (event.type === 'battle.hit.v1' ||
              event.type === 'overlay.alert.hidden.v1'),
        );
      return {
        cursor: page.at(-1)?.id ?? cursor,
        events,
        hasMore: entries.length > replayPageSize,
      };
    } catch {
      throw new ServiceUnavailableException('Alert replay unavailable.');
    }
  }
}

function parseCursor(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value === 'string' &&
    /^\d{1,20}-\d{1,20}$/.test(value) &&
    value.split('-').every((part) => BigInt(part) <= maxStreamIdPart)
  )
    return value;
  throw new BadRequestException('Invalid alert replay cursor.');
}
