import { describe, expect, it, vi } from 'vitest';
import { RealtimeGateway } from './realtime.gateway.js';

describe('RealtimeGateway', () => {
  it('rejects replay after rotation before joining any broadcast room', async () => {
    const claims = {
      streamerId: 'owner',
      kind: 'leaderboard',
      overlayKeyId: 'old-key',
    };
    const isKeyActive = vi.fn().mockResolvedValue(false);
    const gateway = new RealtimeGateway(
      { verify: () => claims } as never,
      { isKeyActive } as never,
      {} as never,
    );
    const socket = {
      handshake: { auth: { token: 'still-within-lifetime' } },
      data: {},
      join: vi.fn(),
      disconnect: vi.fn(),
      emit: vi.fn(),
    };
    await gateway.handleConnection(socket as never);
    expect(isKeyActive).toHaveBeenCalledWith('owner', 'leaderboard', 'old-key');
    expect(socket.join.mock.calls).toEqual([['streamer:owner:key:old-key']]);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });
  it('addresses leaderboard tests only to the signed widget room and counts its sources', async () => {
    const emit = vi.fn();
    const fetchSockets = vi.fn().mockResolvedValue([{}, {}]);
    const room = vi.fn().mockReturnValue({ fetchSockets, emit });
    const gateway = new RealtimeGateway({} as never, {} as never, {} as never);
    Reflect.set(gateway, 'server', { in: room, to: room });
    const event = {
      streamerId: 'owner',
      type: 'overlay.leaderboard.test.v1',
    } as never;
    expect(
      await gateway.broadcastToOverlay('owner', 'leaderboard', event, 'weekly'),
    ).toBe(2);
    expect(room).toHaveBeenCalledWith(
      'streamer:owner:overlay:leaderboard:widget:weekly',
    );
    expect(emit).toHaveBeenCalledWith('overlay.leaderboard.test.v1', event);
  });
  it('never broadcasts private payment events to OBS connections', () => {
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const gateway = new RealtimeGateway({} as never, {} as never, {} as never);
    Reflect.set(gateway, 'server', { to });
    const event = {
      eventId: 'event-1',
      streamerId: 'streamer-1',
      type: 'payment.succeeded.v1',
      schemaVersion: 1,
      aggregateType: 'payment_transaction',
      aggregateId: 'payment-1',
      aggregateVersion: '1',
      sequence: '1',
      occurredAt: '2026-10-01T00:00:00.000Z',
      payload: { donorDisplayName: 'Private viewer' },
    };
    gateway.broadcast(event);
    expect(to).not.toHaveBeenCalled();
    gateway.broadcast({ ...event, type: 'battle.hit.v1' });
    expect(to).toHaveBeenCalledWith('streamer:streamer-1');
    expect(emit).toHaveBeenCalledWith('battle.hit.v1', expect.any(Object));
    gateway.broadcast({
      ...event,
      type: 'overlay.alert.hidden.v1',
      payload: { eventIds: ['event-1'] },
    });
    expect(emit).toHaveBeenCalledWith(
      'overlay.alert.hidden.v1',
      expect.objectContaining({ payload: { eventIds: ['event-1'] } }),
    );
    gateway.broadcast({
      ...event,
      type: 'overlay.settings.updated.v1',
      payload: { kind: 'boss-bar' },
    });
    expect(emit).toHaveBeenCalledWith(
      'overlay.settings.updated.v1',
      expect.objectContaining({ payload: { kind: 'boss-bar' } }),
    );
  });

  it('asks every client on this instance to refresh after Redis reconnects', () => {
    const emit = vi.fn();
    const gateway = new RealtimeGateway({} as never, {} as never, {} as never);
    Reflect.set(gateway, 'server', { emit });

    gateway.requestResync('redis_subscriber_connected');

    expect(emit).toHaveBeenCalledOnce();
    expect(emit).toHaveBeenCalledWith(
      'realtime.resync_required.v1',
      expect.objectContaining({
        reason: 'redis_subscriber_connected',
        requestedAt: expect.any(String),
      }),
    );
  });
});
