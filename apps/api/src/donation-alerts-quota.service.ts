import {
  Injectable,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { setTimeout as delay } from 'node:timers/promises';

const spacingMs = 1050; // Conservative spacing under DA's shared 60/minute cap.
const reserveScript = `
if redis.call('SET', KEYS[1], '1', 'PX', ARGV[1], 'NX') then return 0 end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then return -1 end
return math.max(1, ttl)
`;

export async function reserveDonationAlertsRequest(
  client: Pick<RedisClientType, 'eval'>,
  applicationId: string,
) {
  if (!/^[1-9]\d*$/.test(applicationId))
    throw new Error('Invalid application ID.');
  const result = await client.eval(reserveScript, {
    keys: [`boss-battle:da-http-quota:v1:${applicationId}`],
    arguments: [String(spacingMs)],
  });
  if (
    typeof result !== 'number' ||
    !Number.isInteger(result) ||
    result < 0 ||
    result > spacingMs
  )
    throw new Error('Invalid quota result.');
  return result;
}

@Injectable()
export class DonationAlertsQuotaService implements OnApplicationShutdown {
  private readonly client: RedisClientType = createClient({
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
    socket: { connectTimeout: 2_000, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  private connecting?: Promise<void>;
  private stopped = false;
  public constructor() {
    this.client.on('error', () => {});
  }

  public async acquire() {
    try {
      if (this.stopped) throw new Error('Stopped.');
      if (!this.client.isReady) {
        this.connecting ??= this.client.connect().then(() => {});
        const connecting = this.connecting;
        try {
          await bounded(connecting);
        } finally {
          if (this.connecting === connecting) this.connecting = undefined;
        }
      }
      const deadline = Date.now() + 5_000;
      while (!this.stopped) {
        const retryMs = await bounded(
          reserveDonationAlertsRequest(
            this.client,
            process.env.DONATION_ALERTS_CLIENT_ID ?? '',
          ),
        );
        if (retryMs === 0) return;
        if (Date.now() + retryMs >= deadline) break;
        await delay(Math.max(1, retryMs));
      }
    } catch {
      /* Fail closed and never copy Redis URLs or exception details. */
    }
    throw new ServiceUnavailableException({
      code: 'donation_alerts_quota_unavailable',
      message:
        'DonationAlerts request capacity is unavailable. Try again shortly.',
    });
  }

  public onApplicationShutdown() {
    this.stopped = true;
    if (this.client.isOpen) this.client.destroy();
  }
}

async function bounded<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Quota timeout.')), 2_500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
