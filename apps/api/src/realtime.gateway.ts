import { Logger } from '@nestjs/common';
import type { OverlayKind } from '@boss-battle/database';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { OverlayService } from './overlay.service.js';
import {
  RealtimeTokenService,
  realtimeTokenLifetimeMs,
} from './realtime-token.service.js';
import { OverlayPresenceService } from './overlay-presence.service.js';

@WebSocketGateway({
  namespace: '/realtime',
  transports: ['websocket'],
  cors: {
    origin: process.env.REALTIME_ALLOWED_ORIGINS?.split(',') ?? [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ],
  },
})
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  private server?: Server;

  public constructor(
    private readonly tokens: RealtimeTokenService,
    private readonly overlays: OverlayService,
    private readonly presence: OverlayPresenceService,
  ) {}

  public async handleConnection(client: Socket): Promise<void> {
    try {
      const token = client.handshake.auth.token;
      if (typeof token !== 'string') throw new Error('Token is required.');
      const claims = this.tokens.verify(token);
      if (!claims.overlayKeyId) throw new Error('Missing overlay key.');
      // Join the revocation room before checking access to avoid missing a concurrent rotation.
      await client.join(keyRoom(claims.streamerId, claims.overlayKeyId));
      if (
        !(await this.overlays.isKeyActive(
          claims.streamerId,
          claims.kind,
          claims.overlayKeyId,
        )) ||
        !client.connected
      )
        throw new Error('Inactive overlay key.');
      client.data.streamerId = claims.streamerId;
      client.data.overlayKind = claims.kind;
      await client.join(streamerRoom(claims.streamerId));
      await client.join(overlayRoom(claims.streamerId, claims.kind));
      if (
        claims.kind === 'leaderboard' &&
        claims.leaderboardWidgetId !== undefined
      )
        await client.join(
          `${overlayRoom(claims.streamerId, claims.kind)}:widget:${claims.leaderboardWidgetId}`,
        );
      if (claims.kind === 'alerts' && claims.alertGroupId !== undefined)
        await client.join(
          `${overlayRoom(claims.streamerId, 'alerts')}:group:${claims.alertGroupId}`,
        );
      const expirationTimer = setTimeout(
        () => client.disconnect(true),
        realtimeTokenLifetimeMs(claims.expiresAt),
      );
      await this.presence.markConnected(
        claims.streamerId,
        claims.kind,
        client.id,
      );
      client.on('overlay.heartbeat.v1', () => {
        void this.presence.heartbeat(claims.streamerId, claims.kind, client.id);
      });
      client.once('disconnect', () => {
        clearTimeout(expirationTimer);
        void this.presence.markDisconnected(
          claims.streamerId,
          claims.kind,
          client.id,
        );
      });
      client.emit(
        'battle.snapshot.v1',
        await this.overlays.buildSnapshot(
          claims.streamerId,
          claims.kind,
          claims.leaderboard,
        ),
      );
    } catch {
      this.logger.warn(`Rejected realtime connection ${client.id}`);
      client.emit('connection.error.v1', {
        code: 'invalid_realtime_token',
        message: 'Realtime access token is invalid or expired.',
      });
      client.disconnect(true);
    }
  }

  public broadcast(envelope: RealtimeEnvelope): void {
    if (envelope.type === 'overlay.key.invalidated.v1') {
      this.server
        ?.in(keyRoom(envelope.streamerId, envelope.aggregateId))
        .disconnectSockets(true);
      return;
    }
    if (!overlayBroadcastEventTypes.has(envelope.type)) return;
    const room =
      envelope.type === 'overlay.settings.updated.v1' &&
      envelope.aggregateType === 'alert-widget'
        ? overlayRoom(envelope.streamerId, 'alerts')
        : streamerRoom(envelope.streamerId);
    this.server?.to(room).emit(envelope.type, envelope);
  }

  public async broadcastToOverlay(
    streamerId: string,
    kind: OverlayKind,
    envelope: RealtimeEnvelope,
    scopeId?: string,
  ): Promise<number> {
    if (this.server === undefined) return 0;
    const room =
      overlayRoom(streamerId, kind) +
      (kind === 'leaderboard' && scopeId !== undefined
        ? `:widget:${scopeId}`
        : kind === 'alerts' && scopeId !== undefined
          ? `:group:${scopeId}`
          : '');
    const clients = await this.server.in(room).fetchSockets();
    this.server.to(room).emit(envelope.type, envelope);
    return clients.length;
  }

  public requestResync(reason: RealtimeResyncReason): void {
    this.server?.emit('realtime.resync_required.v1', {
      reason,
      requestedAt: new Date().toISOString(),
    } satisfies RealtimeResyncRequest);
  }
}

const overlayBroadcastEventTypes = new Set([
  'battle.started.v1',
  'battle.hit.v1',
  'battle.stopped.v1',
  'battle.defeated.v1',
  'leaderboard.updated.v1',
  'overlay.alert.hidden.v1',
  'overlay.settings.updated.v1',
]);

export type RealtimeResyncReason = 'redis_subscriber_connected';

export type RealtimeResyncRequest = Readonly<{
  reason: RealtimeResyncReason;
  requestedAt: string;
}>;

export type RealtimeEnvelope = Readonly<{
  eventId: string;
  streamerId: string;
  type: string;
  schemaVersion: number;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: string;
  sequence: string;
  occurredAt: string;
  payload: unknown;
}>;

function streamerRoom(streamerId: string): string {
  return `streamer:${streamerId}`;
}

function keyRoom(streamerId: string, keyId: string): string {
  return `${streamerRoom(streamerId)}:key:${keyId}`;
}

function overlayRoom(streamerId: string, kind: OverlayKind): string {
  return `${streamerRoom(streamerId)}:overlay:${kind}`;
}
