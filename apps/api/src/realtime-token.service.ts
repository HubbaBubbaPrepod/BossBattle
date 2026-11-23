import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { OverlayKind } from '@boss-battle/database';
import {
  isLeaderboardPeriod,
  type LeaderboardOverlayOptions,
} from './overlay-options.js';

const tokenLifetimeSeconds = 120;
const localDevelopmentSecret = 'boss-battle-local-realtime-secret-change-me';

export type RealtimeTokenClaims = Readonly<{
  version: 1;
  purpose: 'overlay-realtime';
  streamerId: string;
  kind: OverlayKind;
  leaderboard?: LeaderboardOverlayOptions;
  leaderboardWidgetId?: string;
  alertGroupId?: string;
  overlayKeyId?: string;
  expiresAt: number;
  tokenId: string;
}>;

@Injectable()
export class RealtimeTokenService implements OnModuleInit {
  private readonly secret =
    process.env.REALTIME_TOKEN_SECRET ??
    (process.env.NODE_ENV === 'production'
      ? undefined
      : localDevelopmentSecret);

  public onModuleInit(): void {
    if (this.secret === undefined) {
      throw new Error('REALTIME_TOKEN_SECRET is required in production.');
    }
  }

  public issue(
    streamerId: string,
    kind: OverlayKind,
    leaderboard?: LeaderboardOverlayOptions,
    leaderboardWidgetId?: string,
    overlayKeyId?: string,
    alertGroupId?: string,
  ): {
    token: string;
    expiresAt: string;
  } {
    const nowSeconds = Math.floor(Date.now() / 1_000);
    const claims: RealtimeTokenClaims = {
      version: 1,
      purpose: 'overlay-realtime',
      streamerId,
      kind,
      overlayKeyId,
      ...(kind === 'alerts' && alertGroupId !== undefined
        ? { alertGroupId }
        : {}),
      ...(kind === 'leaderboard' && leaderboardWidgetId !== undefined
        ? { leaderboardWidgetId }
        : {}),
      ...(kind === 'leaderboard' && leaderboard !== undefined
        ? { leaderboard }
        : {}),
      expiresAt: nowSeconds + tokenLifetimeSeconds,
      tokenId: randomUUID(),
    };
    return {
      token: signRealtimeToken(claims, this.requireSecret()),
      expiresAt: new Date(claims.expiresAt * 1_000).toISOString(),
    };
  }

  public verify(token: string): RealtimeTokenClaims {
    return verifyRealtimeToken(
      token,
      this.requireSecret(),
      Math.floor(Date.now() / 1_000),
    );
  }

  private requireSecret(): string {
    if (this.secret === undefined) {
      throw new Error('REALTIME_TOKEN_SECRET is required in production.');
    }
    return this.secret;
  }
}

export function signRealtimeToken(
  claims: RealtimeTokenClaims,
  secret: string,
): string {
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString(
    'base64url',
  );
  return `${payload}.${signature(payload, secret)}`;
}

export function verifyRealtimeToken(
  token: string,
  secret: string,
  nowSeconds: number,
): RealtimeTokenClaims {
  const [payload, providedSignature, extra] = token.split('.');
  if (
    payload === undefined ||
    providedSignature === undefined ||
    extra !== undefined
  ) {
    throw new Error('Malformed realtime token.');
  }
  const expectedSignature = signature(payload, secret);
  const provided = Buffer.from(providedSignature, 'utf8');
  const expected = Buffer.from(expectedSignature, 'utf8');
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  ) {
    throw new Error('Invalid realtime token signature.');
  }

  const parsed: unknown = JSON.parse(
    Buffer.from(payload, 'base64url').toString('utf8'),
  );
  if (!isRealtimeTokenClaims(parsed) || parsed.expiresAt <= nowSeconds) {
    throw new Error('Invalid or expired realtime token.');
  }
  return parsed;
}

export function realtimeTokenLifetimeMs(
  expiresAtSeconds: number,
  nowMilliseconds = Date.now(),
): number {
  return Math.max(expiresAtSeconds * 1_000 - nowMilliseconds, 0);
}

function signature(payload: string, secret: string): string {
  return createHmac('sha256', secret)
    .update(payload, 'utf8')
    .digest('base64url');
}

function isRealtimeTokenClaims(value: unknown): value is RealtimeTokenClaims {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<RealtimeTokenClaims>;
  return (
    candidate.version === 1 &&
    candidate.purpose === 'overlay-realtime' &&
    typeof candidate.streamerId === 'string' &&
    (candidate.kind === 'boss-bar' ||
      candidate.kind === 'leaderboard' ||
      candidate.kind === 'alerts') &&
    validLeaderboardClaims(candidate) &&
    Number.isSafeInteger(candidate.expiresAt) &&
    typeof candidate.tokenId === 'string'
  );
}

function validLeaderboardClaims(
  candidate: Partial<RealtimeTokenClaims>,
): boolean {
  if (
    candidate.alertGroupId !== undefined &&
    (candidate.kind !== 'alerts' ||
      typeof candidate.alertGroupId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(candidate.alertGroupId))
  )
    return false;
  if (
    candidate.leaderboardWidgetId !== undefined &&
    (candidate.kind !== 'leaderboard' ||
      typeof candidate.leaderboardWidgetId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(candidate.leaderboardWidgetId))
  )
    return false;
  if (candidate.leaderboard === undefined) return true;
  return (
    candidate.kind === 'leaderboard' &&
    isLeaderboardPeriod(candidate.leaderboard.period) &&
    Number.isSafeInteger(candidate.leaderboard.limit) &&
    candidate.leaderboard.limit >= 1 &&
    candidate.leaderboard.limit <= 25
  );
}
