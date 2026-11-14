import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DonationAlertsSocket } from './donation-alerts-socket.js';
class FakeSocket extends EventTarget {
  send = vi.fn();
  close = vi.fn();
  reply(value: unknown) {
    this.dispatchEvent(
      new MessageEvent('message', { data: JSON.stringify(value) }),
    );
  }
}
const channel = '$alerts:donation_3';
const client = 'd558c046-c679-43e3-a62d-65989ab55f7c';
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
function setup(
  overrides: Partial<
    ConstructorParameters<typeof DonationAlertsSocket>[0]
  > = {},
) {
  const socket = new FakeSocket();
  const authorize = vi
    .fn()
    .mockResolvedValue({ channel, token: 'private-channel' });
  const receive = vi.fn().mockResolvedValue(undefined);
  const failed = vi.fn();
  const ready = vi.fn();
  const factory = vi.fn(() => socket);
  const session = new DonationAlertsSocket({
    accountId: '3',
    connectionToken: 'private-connect',
    authorize,
    receive,
    failed,
    ready,
    createSocket: factory,
    ...overrides,
  });
  return { session, socket, authorize, receive, failed, ready, factory };
}
async function handshake(context: ReturnType<typeof setup>) {
  context.socket.dispatchEvent(new Event('open'));
  context.socket.reply({ id: 1, result: { client, version: '2.2.1' } });
  await flush();
  context.socket.reply({ id: 2, result: {} });
  await flush();
}
function publication(data: unknown, selectedChannel = channel) {
  return { result: { channel: selectedChannel, data: { data } } };
}
describe('DonationAlertsSocket v2', () => {
  it('notifies shutdown exactly once on manual stop and failure', async () => {
    const stopped = vi.fn();
    const ctx = setup({ stopped });
    ctx.session.stop();
    ctx.session.stop();
    expect(stopped).toHaveBeenCalledOnce();
    const failed = setup({ stopped });
    failed.socket.dispatchEvent(new Event('error'));
    failed.session.stop();
    expect(stopped).toHaveBeenCalledTimes(2);
    expect(failed.failed).toHaveBeenCalledOnce();
  });
  it('authenticates, authorizes and becomes ready only after subscription acknowledgement', async () => {
    const ctx = setup();
    expect(ctx.factory).toHaveBeenCalledWith(
      'wss://centrifugo.donationalerts.com/connection/websocket',
    );
    ctx.socket.dispatchEvent(new Event('open'));
    expect(JSON.parse(ctx.socket.send.mock.calls[0]![0])).toEqual({
      id: 1,
      params: { token: 'private-connect' },
    });
    ctx.socket.reply({ id: 1, result: { client } });
    await flush();
    expect(ctx.authorize).toHaveBeenCalledWith(client);
    expect(ctx.session.receiving).toBe(false);
    expect(JSON.parse(ctx.socket.send.mock.calls[1]![0])).toEqual({
      id: 2,
      method: 1,
      params: { channel, token: 'private-channel' },
    });
    ctx.socket.reply({ id: 2, result: {} });
    await flush();
    expect(ctx.session.receiving).toBe(true);
    expect(ctx.ready).toHaveBeenCalledOnce();
    ctx.session.stop();
  });
  it('delivers newline-batched publications in order and ignores foreign channels/join pushes', async () => {
    const ctx = setup();
    await handshake(ctx);
    ctx.socket.dispatchEvent(
      new MessageEvent('message', {
        data: [
          publication({ id: 1 }),
          publication({ id: 2 }),
          publication({ id: 3 }, '$alerts:donation_4'),
          { result: { channel, type: 1, data: {} } },
        ]
          .map((value) => JSON.stringify(value))
          .join('\n'),
      }),
    );
    await flush();
    expect(ctx.receive.mock.calls).toEqual([[{ id: 1 }], [{ id: 2 }]]);
    ctx.session.stop();
  });
  it('does not deliver publications before authorization is acknowledged', async () => {
    const ctx = setup();
    ctx.socket.reply(publication({ id: 1 }));
    await flush();
    expect(ctx.receive).not.toHaveBeenCalled();
    ctx.session.stop();
  });
  it('does not send a late subscription after stop during authorization', async () => {
    let resolve!: (value: { channel: string; token: string }) => void;
    const authorize = vi.fn(
      () =>
        new Promise<{ channel: string; token: string }>((done) => {
          resolve = done;
        }),
    );
    const ctx = setup({ authorize });
    ctx.socket.dispatchEvent(new Event('open'));
    ctx.socket.reply({ id: 1, result: { client } });
    await flush();
    ctx.session.stop();
    resolve({ channel, token: 'private-channel' });
    await flush();
    expect(ctx.socket.send).toHaveBeenCalledTimes(1);
    expect(ctx.ready).not.toHaveBeenCalled();
    expect(ctx.failed).not.toHaveBeenCalled();
  });
  it('stops safely on authorization rejection without leaking exception text', async () => {
    const ctx = setup({
      authorize: vi.fn().mockRejectedValue(new Error('private-secret')),
    });
    ctx.socket.reply({ id: 1, result: { client } });
    await flush();
    expect(ctx.failed).toHaveBeenCalledWith('authorization');
    expect(ctx.socket.close).toHaveBeenCalledOnce();
  });
  it('requires a matching subscription and rejects provider errors', async () => {
    const ctx = setup({
      authorize: vi
        .fn()
        .mockResolvedValue({ channel: '$alerts:donation_4', token: 'secret' }),
    });
    ctx.socket.reply({ id: 1, result: { client } });
    await flush();
    expect(ctx.failed).toHaveBeenCalledWith('authorization');
    const other = setup();
    other.socket.reply({ id: 1, error: { message: 'private-secret' } });
    await flush();
    expect(other.failed).toHaveBeenCalledWith('authorization');
  });
  it('bounds connection timeout and cleans timers on stop', async () => {
    const ctx = setup();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ctx.failed).toHaveBeenCalledWith('timeout');
    expect(ctx.session.receiving).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('uses v2 ping and closes when the pong is missing', async () => {
    const ctx = setup();
    await handshake(ctx);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(JSON.parse(ctx.socket.send.mock.calls.at(-1)![0])).toEqual({
      id: 3,
      method: 7,
    });
    ctx.socket.reply({ id: 3, result: {} });
    await flush();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(ctx.session.receiving).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ctx.failed).toHaveBeenCalledWith('timeout');
  });
  it('stops on failed intake and never processes the following queued event', async () => {
    const receive = vi
      .fn()
      .mockRejectedValue(new Error('private-database-details'));
    const ctx = setup({ receive });
    await handshake(ctx);
    ctx.socket.reply(publication({ id: 1 }));
    ctx.socket.reply(publication({ id: 2 }));
    await flush();
    expect(receive).toHaveBeenCalledTimes(1);
    expect(ctx.failed).toHaveBeenCalledWith('intake');
  });
  it('rejects malformed, oversized and overflowing input without payload logging', async () => {
    const bad = setup();
    bad.socket.dispatchEvent(new MessageEvent('message', { data: '{bad' }));
    await flush();
    expect(bad.failed).toHaveBeenCalledWith('protocol');
    const big = setup();
    big.socket.dispatchEvent(
      new MessageEvent('message', { data: 'x'.repeat(262145) }),
    );
    expect(big.failed).toHaveBeenCalledWith('protocol');
    const flood = setup();
    flood.socket.dispatchEvent(
      new MessageEvent('message', { data: Array(129).fill('{}').join('\n') }),
    );
    expect(flood.failed).toHaveBeenCalledWith('backpressure');
  });
  it('stops on transport close or server unsubscribe exactly once', async () => {
    const ctx = setup();
    await handshake(ctx);
    ctx.socket.reply({ result: { channel, type: 3, data: {} } });
    await flush();
    ctx.socket.dispatchEvent(new Event('close'));
    expect(ctx.failed).toHaveBeenCalledOnce();
    expect(ctx.session.receiving).toBe(false);
    const closed = setup();
    closed.socket.dispatchEvent(new Event('close'));
    expect(closed.failed).toHaveBeenCalledWith('transport');
  });
});
