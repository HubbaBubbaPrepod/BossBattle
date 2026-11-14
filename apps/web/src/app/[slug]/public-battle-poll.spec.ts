import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startPublicBattlePolling } from './public-battle-poll';

describe('sequential public battle polling', () => {
  let stop: (() => void) | undefined;
  const snapshot = {
    battle: null,
    leaderboard: [],
    recentHits: [],
    generatedAt: 'now',
  };
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    stop?.();
    stop = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not overlap slow requests and schedules from completion', async () => {
    let complete!: (response: Response) => void;
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            complete = resolve;
          }),
      )
      .mockResolvedValue(new Response(JSON.stringify(snapshot)));
    vi.stubGlobal('fetch', fetcher);
    const receive = vi.fn();
    stop = startPublicBattlePolling('/battle', receive);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    complete(new Response(JSON.stringify(snapshot)));
    await vi.advanceTimersByTimeAsync(0);
    expect(receive).toHaveBeenCalledWith(snapshot);
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('aborts on shutdown and ignores late completion even if transport ignores abort', async () => {
    let complete!: (response: Response) => void;
    const fetcher = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          complete = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    const receive = vi.fn();
    stop = startPublicBattlePolling('/battle', receive);
    await vi.advanceTimersByTimeAsync(5000);
    stop();
    expect(fetcher.mock.calls[0]?.[1].signal.aborted).toBe(true);
    complete(new Response(JSON.stringify(snapshot)));
    await vi.advanceTimersByTimeAsync(30000);
    expect(receive).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('times out hung requests and retries after the failed request finishes', async () => {
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        (_url, options) =>
          new Promise((_resolve, reject) => {
            options.signal.addEventListener('abort', () =>
              reject(new Error('aborted')),
            );
          }),
      )
      .mockResolvedValue(new Response(JSON.stringify(snapshot)));
    vi.stubGlobal('fetch', fetcher);
    const receive = vi.fn();
    stop = startPublicBattlePolling('/battle', receive);
    await vi.advanceTimersByTimeAsync(15000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(receive).toHaveBeenCalledWith(snapshot);
  });

  it('preserves the last view on HTTP or JSON errors and continues polling', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('error', { status: 503 }))
        .mockResolvedValueOnce(new Response('invalid-json'))
        .mockResolvedValueOnce(new Response(JSON.stringify(snapshot))),
    );
    const receive = vi.fn();
    stop = startPublicBattlePolling('/battle', receive);
    await vi.advanceTimersByTimeAsync(10000);
    expect(receive).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(receive).toHaveBeenCalledOnce();
  });
});
