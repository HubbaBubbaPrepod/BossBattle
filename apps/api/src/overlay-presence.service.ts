import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import type { OverlayKind } from '@boss-battle/database';
import { createClient, type RedisClientType } from 'redis';

const presenceLifetimeMs = 45_000;
const redisKeyLifetimeSeconds = 120;
const overlayKinds = ['boss-bar', 'leaderboard', 'alerts'] as const;

export type OverlayPresenceStatus = Readonly<{
  kind: OverlayKind;
  status: 'online' | 'offline' | 'unknown';
  connections: number | null;
  lastSeenAt: string | null;
}>;

@Injectable()
export class OverlayPresenceService
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(OverlayPresenceService.name);
  private readonly client: RedisClientType = createClient({
    url: process.env.REDIS_URL ?? 'redis://localhost:6379',
    socket: { connectTimeout: 2_000, reconnectStrategy: false },
  });
  private connecting?: Promise<boolean>;
  private lastWarningAt = 0;

  public constructor() {
    this.client.on('error', (error) => this.warnUnavailable(error.message));
  }

  public onModuleInit(): void {
    if (process.env.NODE_ENV !== 'test') void this.ensureReady();
  }

  public async onApplicationShutdown(): Promise<void> {
    if (!this.client.isOpen) return;
    try {
      this.client.destroy();
    } catch {
      // Redis may close between the isOpen check and destroy().
    }
  }

  public async markConnected(
    streamerId: string,
    kind: OverlayKind,
    socketId: string,
  ): Promise<void> {
    await this.touch(streamerId, kind, socketId);
  }

  public async heartbeat(
    streamerId: string,
    kind: OverlayKind,
    socketId: string,
  ): Promise<void> {
    await this.touch(streamerId, kind, socketId);
  }

  public async markDisconnected(
    streamerId: string,
    kind: OverlayKind,
    socketId: string,
  ): Promise<void> {
    if (!(await this.ensureReady())) return;
    try {
      await this.client.zRem(presenceKey(streamerId, kind), socketId);
    } catch (error) {
      this.warnUnavailable(errorMessage(error));
    }
  }

  public async getStatuses(
    streamerId: string,
  ): Promise<readonly OverlayPresenceStatus[]> {
    if (!(await this.ensureReady())) {
      return overlayKinds.map((kind) => unknownStatus(kind));
    }

    try {
      return await Promise.all(
        overlayKinds.map((kind) => this.readStatus(streamerId, kind)),
      );
    } catch (error) {
      this.warnUnavailable(errorMessage(error));
      return overlayKinds.map((kind) => unknownStatus(kind));
    }
  }

  private async touch(
    streamerId: string,
    kind: OverlayKind,
    socketId: string,
  ): Promise<void> {
    if (!(await this.ensureReady())) return;
    const key = presenceKey(streamerId, kind);
    try {
      await this.client
        .multi()
        .zAdd(key, { score: Date.now(), value: socketId })
        .expire(key, redisKeyLifetimeSeconds)
        .exec();
    } catch (error) {
      this.warnUnavailable(errorMessage(error));
    }
  }

  private async readStatus(
    streamerId: string,
    kind: OverlayKind,
  ): Promise<OverlayPresenceStatus> {
    const key = presenceKey(streamerId, kind);
    await this.client.zRemRangeByScore(key, 0, Date.now() - presenceLifetimeMs);
    const [connections, latest] = await Promise.all([
      this.client.zCard(key),
      this.client.zRangeWithScores(key, -1, -1),
    ]);
    const lastSeen = latest.at(0)?.score;
    return {
      kind,
      status: connections > 0 ? 'online' : 'offline',
      connections,
      lastSeenAt:
        lastSeen === undefined ? null : new Date(lastSeen).toISOString(),
    };
  }

  private async ensureReady(): Promise<boolean> {
    if (this.client.isReady) return true;
    if (process.env.NODE_ENV === 'test') return false;
    if (this.connecting !== undefined) return this.connecting;
    this.connecting = this.connect().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private async connect(): Promise<boolean> {
    try {
      if (!this.client.isOpen) await this.client.connect();
      return this.client.isReady;
    } catch (error) {
      this.warnUnavailable(errorMessage(error));
      return false;
    }
  }

  private warnUnavailable(detail?: string): void {
    const now = Date.now();
    if (now - this.lastWarningAt < 5_000) return;
    this.lastWarningAt = now;
    this.logger.warn(
      `Redis overlay presence unavailable${detail ? `: ${detail}` : ''}`,
    );
  }
}

function presenceKey(streamerId: string, kind: OverlayKind): string {
  return `boss-battle:overlay-presence:${streamerId}:${kind}`;
}

function unknownStatus(kind: OverlayKind): OverlayPresenceStatus {
  return { kind, status: 'unknown', connections: null, lastSeenAt: null };
}

function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}
