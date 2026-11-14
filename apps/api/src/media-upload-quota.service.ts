import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';

const dailyByteLimit = 128 * 1024 * 1024;
const dailyUploadLimit = 100;

const reserveScript = `
local bytes = tonumber(redis.call('HGET', KEYS[1], 'bytes') or '0')
local uploads = tonumber(redis.call('HGET', KEYS[1], 'uploads') or '0')
if bytes + tonumber(ARGV[1]) > tonumber(ARGV[2]) or uploads + 1 > tonumber(ARGV[3]) then
  return 0
end
redis.call('HINCRBY', KEYS[1], 'bytes', ARGV[1])
redis.call('HINCRBY', KEYS[1], 'uploads', 1)
redis.call('EXPIRE', KEYS[1], ARGV[4], 'NX')
return 1
`;

const releaseScript = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('HINCRBY', KEYS[1], 'bytes', -tonumber(ARGV[1]))
redis.call('HINCRBY', KEYS[1], 'uploads', -1)
return 1
`;

type QuotaClient = Pick<RedisClientType, 'eval'>;

@Injectable()
export class MediaUploadQuotaService implements OnApplicationShutdown {
  private readonly logger = new Logger(MediaUploadQuotaService.name);
  private readonly client: RedisClientType = createClient({
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
    socket: { connectTimeout: 2_000, reconnectStrategy: false },
  });
  private connecting?: Promise<void>;

  public constructor() {
    this.client.on('error', (error) =>
      this.logger.warn(`Media upload quota Redis error: ${error.message}`),
    );
  }

  public async reserve(streamerId: string, bytes: number): Promise<string> {
    await this.ensureReady();
    try {
      return await reserveMediaUpload(this.client, streamerId, bytes);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Media upload quota is unavailable.',
      );
    }
  }

  public async release(key: string, bytes: number): Promise<void> {
    try {
      if (!this.client.isReady) return;
      await this.client.eval(releaseScript, {
        keys: [key],
        arguments: [String(bytes)],
      });
    } catch (error) {
      this.logger.warn(
        `Could not release failed media reservation: ${String(error)}`,
      );
    }
  }

  public async onApplicationShutdown(): Promise<void> {
    if (this.client.isOpen) this.client.destroy();
  }

  private async ensureReady(): Promise<void> {
    if (this.client.isReady) return;
    this.connecting ??= (async () => {
      if (!this.client.isOpen) await this.client.connect();
      if (!this.client.isReady)
        throw new Error('Redis connection is not ready.');
    })();
    try {
      await this.connecting;
    } catch {
      throw new ServiceUnavailableException(
        'Media upload quota is unavailable.',
      );
    } finally {
      this.connecting = undefined;
    }
  }
}

export async function reserveMediaUpload(
  client: QuotaClient,
  streamerId: string,
  bytes: number,
  now = new Date(),
): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  const key = `boss-battle:media-upload-quota:v1:${streamerId}:${day}`;
  const nextDay = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
  const ttlSeconds = Math.max(1, Math.ceil((nextDay - now.getTime()) / 1_000));
  const result = await client.eval(reserveScript, {
    keys: [key],
    arguments: [
      String(bytes),
      String(dailyByteLimit),
      String(dailyUploadLimit),
      String(ttlSeconds),
    ],
  });
  if (result === 0) {
    throw new HttpException(
      {
        statusCode: 429,
        code: 'media_upload_quota_exceeded',
        message: 'Daily media upload limit reached. Try again tomorrow (UTC).',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  if (result !== 1) {
    throw new ServiceUnavailableException('Media upload quota is unavailable.');
  }
  return key;
}
