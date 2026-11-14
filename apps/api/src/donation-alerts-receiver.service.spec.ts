import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from './database.service.js';
import type { DonationAlertsService } from './donation-alerts.service.js';
import { DonationAlertsReceiverService } from './donation-alerts-receiver.service.js';
const row = (n = 1, version = 2n) => ({
  streamerId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  accountId: String(n),
  version,
});
function session() {
  const value = {
    stopped: false,
    stop: vi.fn(() => {
      value.stopped = true;
    }),
  };
  return value;
}
const subjects: DonationAlertsReceiverService[] = [];
function setup() {
  const store = { connectedPage: vi.fn().mockResolvedValue([row()]) };
  const integration = {
    configured: true,
    openSocket: vi.fn().mockImplementation(async () => session()),
  };
  const receiver = new DonationAlertsReceiverService(
    { donationAlertsStore: store } as unknown as DatabaseService,
    integration as unknown as DonationAlertsService,
  );
  subjects.push(receiver);
  return { receiver, store, integration };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  for (const receiver of subjects.splice(0)) receiver.onApplicationShutdown();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
describe('DonationAlerts automatic receiver', () => {
  it('starts a saved generation once and keeps its live session', async () => {
    const { receiver, integration } = setup();
    await receiver.reconcile();
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledOnce();
    expect(integration.openSocket).toHaveBeenCalledWith(
      row().streamerId,
      expect.objectContaining({
        failed: expect.any(Function),
        ready: expect.any(Function),
      }),
      { accountId: '1', version: 2n },
    );
  });
  it('stops disconnected accounts and replaces a changed generation', async () => {
    const { receiver, store, integration } = setup();
    const first = session(),
      second = session();
    integration.openSocket
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    await receiver.reconcile();
    store.connectedPage.mockResolvedValue([row(1, 3n)]);
    await receiver.reconcile();
    expect(first.stop).toHaveBeenCalledOnce();
    expect(integration.openSocket).toHaveBeenCalledTimes(2);
    store.connectedPage.mockResolvedValue([]);
    await receiver.reconcile();
    expect(second.stop).toHaveBeenCalledOnce();
  });
  it('backs off failed sessions and retries without overlapping rounds', async () => {
    const { receiver, integration } = setup();
    const first = session();
    integration.openSocket.mockResolvedValueOnce(first);
    const pass = receiver.reconcile();
    expect(receiver.reconcile()).toBe(pass);
    await pass;
    integration.openSocket.mock.calls[0]![1].failed();
    first.stop();
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5500);
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledTimes(2);
  });
  it('backs off setup errors without propagating secrets', async () => {
    const { receiver, integration } = setup();
    integration.openSocket.mockRejectedValue(
      new Error('private-provider-secret'),
    );
    await expect(receiver.reconcile()).resolves.toBeUndefined();
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5500);
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5500);
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledTimes(2);
  });
  it('caps simultaneous opens at four and rotates past busy leases fairly', async () => {
    const { receiver, store, integration } = setup();
    store.connectedPage.mockResolvedValue(
      Array.from({ length: 10 }, (_, i) => row(i + 1)),
    );
    integration.openSocket.mockResolvedValue(undefined);
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(6000);
    await receiver.reconcile();
    expect(
      integration.openSocket.mock.calls.slice(4).map(([id]) => id),
    ).toEqual([5, 6, 7, 8].map((n) => row(n).streamerId));
    await vi.advanceTimersByTimeAsync(6000);
    await receiver.reconcile();
    expect(
      integration.openSocket.mock.calls.slice(8).map(([id]) => id),
    ).toEqual([9, 10, 1, 2].map((n) => row(n).streamerId));
  });
  it('discovers all pages without leaking credentials or skipping the next cursor', async () => {
    const { receiver, store } = setup();
    store.connectedPage.mockImplementation(async (after?: string) =>
      after ? [row(101)] : Array.from({ length: 100 }, (_, i) => row(i + 1)),
    );
    await receiver.reconcile();
    expect(store.connectedPage.mock.calls).toEqual([
      [undefined],
      [row(100).streamerId],
    ]);
  });
  it('stops a late-opening session after shutdown', async () => {
    const { receiver, integration } = setup();
    const late = session();
    let resolve!: (value: ReturnType<typeof session>) => void;
    integration.openSocket.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pass = receiver.reconcile();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    receiver.onApplicationShutdown();
    resolve(late);
    await pass;
    expect(late.stop).toHaveBeenCalledOnce();
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledOnce();
  });
  it('does not tear down sessions on a failed discovery pass', async () => {
    const { receiver, store, integration } = setup();
    const live = session();
    integration.openSocket.mockResolvedValue(live);
    await receiver.reconcile();
    store.connectedPage.mockRejectedValue(new Error('private-sql'));
    await expect(receiver.reconcile()).rejects.toThrow();
    expect(live.stop).not.toHaveBeenCalled();
    store.connectedPage.mockResolvedValue([row()]);
    await receiver.reconcile();
    expect(integration.openSocket).toHaveBeenCalledOnce();
  });
  it('does not discover or open with missing configuration and stops existing sessions', async () => {
    const { receiver, integration, store } = setup();
    const live = session();
    integration.openSocket.mockResolvedValue(live);
    await receiver.reconcile();
    integration.configured = false;
    store.connectedPage.mockClear();
    await receiver.reconcile();
    expect(store.connectedPage).not.toHaveBeenCalled();
    expect(live.stop).toHaveBeenCalledOnce();
  });
  it('starts through the Nest lifecycle and schedules sequential polling', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { receiver, integration } = setup();
    receiver.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    expect(integration.openSocket).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5000);
    expect(integration.openSocket).toHaveBeenCalledOnce();
    receiver.onApplicationShutdown();
    await vi.advanceTimersByTimeAsync(10000);
    expect(integration.openSocket).toHaveBeenCalledOnce();
  });
});
