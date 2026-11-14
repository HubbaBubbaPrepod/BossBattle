import { randomUUID } from 'node:crypto';
import {
  Injectable,
  OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';

const ttlMs = 30_000;
const readinessTtlMs = 15_000;
const renewScript = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  if ARGV[3] ~= '' then
    redis.call('SET', KEYS[2], ARGV[3], 'PX', ARGV[4])
  end
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
`;
const releaseScript = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('DEL', KEYS[2])
  return redis.call('DEL', KEYS[1])
end
return 0
`;
const markReadyScript = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[2], ARGV[2], 'PX', ARGV[3])
return 1
`;
const readReadyScript = `
local holder = redis.call('GET', KEYS[1])
if not holder then return 0 end
if redis.call('GET', KEYS[2]) == holder .. ':' .. ARGV[1] then return 1 end
return 0
`;
type Client = Pick<RedisClientType, 'set' | 'eval'>;

/** Owner-token lease; inbox deduplication remains necessary across lease failover. */
export class DonationAlertsLease {
  private expiresAt: number;
  private renewal?: Promise<boolean>;
  private timer?: ReturnType<typeof setTimeout>;
  private expiry?: ReturnType<typeof setTimeout>;
  private closed = false;
  private readiness = '';

  public constructor(
    private readonly client: Client,
    private readonly key: string,
    private readonly token: string,
    startedAt: number,
    private readonly lost: () => void,
  ) {
    this.expiresAt = startedAt + ttlMs;
    this.schedule();
  }

  public get active() {
    return !this.closed && performance.now() < this.expiresAt;
  }

  /** Serialize heartbeat/publication checks and fail closed on uncertainty. */
  public confirm(): Promise<boolean> {
    if (!this.active) {
      this.close(true);
      return Promise.resolve(false);
    }
    this.renewal ??= this.renew().finally(() => {
      this.renewal = undefined;
    });
    return this.renewal;
  }

  public async release() {
    if (this.closed) return;
    this.close(false);
    try {
      // Compare-and-delete cannot remove a successor's lease.
      await bounded(
        this.client.eval(releaseScript, {
          keys: [this.key, `${this.key}:ready`],
          arguments: [this.token],
        }),
      );
    } catch {
      /* TTL handles unavailable Redis; never expose client details. */
    }
  }

  /** Publish readiness only after the authenticated subscription acknowledgement. */
  public async markReady(accountId: string, version: bigint) {
    if (!this.active) return false;
    try {
      const context = readyContext(accountId, version);
      const value = `${this.token}:${context}`;
      const result = await bounded(
        this.client.eval(markReadyScript, {
          keys: [this.key, `${this.key}:ready`],
          arguments: [this.token, value, String(readinessTtlMs)],
        }),
      );
      if (result !== 1 || !this.active)
        throw new Error('Readiness ownership lost.');
      this.readiness = value;
      return true;
    } catch {
      this.close(true);
      return false;
    }
  }

  private async renew() {
    const startedAt = performance.now();
    try {
      const result = await bounded(
        this.client.eval(renewScript, {
          keys: [this.key, `${this.key}:ready`],
          arguments: [
            this.token,
            String(ttlMs),
            this.readiness,
            String(readinessTtlMs),
          ],
        }),
      );
      // A delayed response must never resurrect a locally expired/released lease.
      if (result !== 1 || !this.active) throw new Error('Lease lost.');
      this.expiresAt = startedAt + ttlMs;
      this.schedule();
      return true;
    } catch {
      this.close(true);
      return false;
    }
  }

  private schedule() {
    clearTimeout(this.timer);
    clearTimeout(this.expiry);
    this.timer = setTimeout(() => {
      void this.confirm();
    }, 10_000);
    this.expiry = setTimeout(
      () => this.close(true),
      Math.max(0, this.expiresAt - performance.now()),
    );
    this.timer.unref?.();
    this.expiry.unref?.();
  }

  private close(notify: boolean) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    clearTimeout(this.expiry);
    if (notify) this.lost();
  }
}

export async function acquireDonationAlertsLease(
  client: Client,
  streamerId: string,
  lost: () => void,
) {
  const key = leaseKey(streamerId);
  const token = randomUUID();
  const startedAt = performance.now();
  const result = await bounded(client.set(key, token, { NX: true, PX: ttlMs }));
  if (result === null) return undefined;
  if (result !== 'OK' || performance.now() >= startedAt + ttlMs)
    throw new Error('Invalid lease result.');
  return new DonationAlertsLease(client, key, token, startedAt, lost);
}

/** Atomic observer check: only the current holder's matching generation counts. */
export async function readDonationAlertsReadiness(
  client: Pick<RedisClientType, 'eval'>,
  streamerId: string,
  accountId: string,
  version: bigint,
) {
  const key = leaseKey(streamerId);
  return (
    (await bounded(
      client.eval(readReadyScript, {
        keys: [key, `${key}:ready`],
        arguments: [readyContext(accountId, version)],
      }),
    )) === 1
  );
}

function leaseKey(streamerId: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      streamerId,
    )
  )
    throw new Error('Invalid streamer ID.');
  return `boss-battle:da-transport-lease:v1:${streamerId.toLowerCase()}`;
}
function readyContext(accountId: string, version: bigint) {
  if (!/^[1-9]\d{0,19}$/.test(accountId) || version < 1n)
    throw new Error('Invalid readiness context.');
  return `${accountId}:${version}`;
}

@Injectable()
export class DonationAlertsLeaseService implements OnApplicationShutdown {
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
  public async acquire(streamerId: string, lost: () => void) {
    try {
      await this.ensureReady();
      return await acquireDonationAlertsLease(this.client, streamerId, lost);
    } catch {
      throw new ServiceUnavailableException({
        code: 'donation_alerts_lease_unavailable',
        message: 'DonationAlerts transport ownership is unavailable.',
      });
    }
  }
  public async receiving(
    streamerId: string,
    accountId: string,
    version: bigint,
  ) {
    try {
      await this.ensureReady();
      return await readDonationAlertsReadiness(
        this.client,
        streamerId,
        accountId,
        version,
      );
    } catch {
      return false;
    }
  }
  private async ensureReady() {
    if (this.stopped) throw new Error('Stopped.');
    if (this.client.isReady) return;
    this.connecting ??= this.client.connect().then(() => {});
    const connecting = this.connecting;
    try {
      await bounded(connecting);
    } finally {
      if (this.connecting === connecting) this.connecting = undefined;
    }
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
        timer = setTimeout(() => reject(new Error('Lease timeout.')), 2_500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
