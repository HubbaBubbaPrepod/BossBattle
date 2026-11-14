import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  notifySessionEnded,
  observePrivateSessionEnd,
  subscribeToSessionEnd,
} from './session-channel';
import { PrivateSessionBoundary } from './private-session-boundary';

function channel() {
  const events = new EventTarget();
  return {
    postMessage: vi.fn(),
    close: vi.fn(),
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    emit(data: unknown) {
      events.dispatchEvent(new MessageEvent('message', { data }));
    },
  };
}

describe('private session notifications', () => {
  it('delivers the notification to two independent native channel subscribers', async () => {
    let receiveA!: (value: boolean) => void;
    let receiveB!: (value: boolean) => void;
    const a = new Promise<boolean>((resolve) => {
      receiveA = resolve;
    });
    const b = new Promise<boolean>((resolve) => {
      receiveB = resolve;
    });
    const closeA = subscribeToSessionEnd(receiveA);
    const closeB = subscribeToSessionEnd(receiveB);
    try {
      expect(notifySessionEnded(true)).toBe(true);
      await expect(Promise.all([a, b])).resolves.toEqual([true, true]);
    } finally {
      closeA();
      closeB();
    }
  });
  it.each([true, false])(
    'publishes only version, event and cache outcome (%s)',
    (cacheCleared) => {
      const source = channel();
      expect(notifySessionEnded(cacheCleared, () => source)).toBe(true);
      expect(source.postMessage).toHaveBeenCalledExactlyOnceWith({
        type: 'session-ended',
        version: 1,
        cacheCleared,
      });
      expect(source.close).toHaveBeenCalledOnce();
    },
  );

  it('does not interrupt successful logout if the browser channel is unsupported or fails', () => {
    expect(
      notifySessionEnded(true, () => {
        throw new Error('unsupported');
      }),
    ).toBe(false);
    const source = channel();
    source.postMessage.mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(notifySessionEnded(true, () => source)).toBe(false);
    expect(source.close).toHaveBeenCalledOnce();
    source.postMessage.mockReset();
    source.close.mockImplementation(() => {
      throw new Error('already closed');
    });
    expect(notifySessionEnded(true, () => source)).toBe(true);
  });

  it('filters malformed messages and unsubscribes cleanly', () => {
    const receiver = channel();
    const onEnd = vi.fn();
    const cleanup = subscribeToSessionEnd(onEnd, () => receiver);
    for (const data of [
      null,
      'logout',
      [],
      {},
      { type: 'session-ended' },
      { type: 'session-ended', version: 2, cacheCleared: true },
      { type: 'session-ended', version: 1, cacheCleared: 'true' },
      { type: 'other-event', version: 1, cacheCleared: true },
    ])
      receiver.emit(data);
    expect(onEnd).not.toHaveBeenCalled();
    receiver.emit({ type: 'session-ended', version: 1, cacheCleared: false });
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(false);
    cleanup();
    receiver.emit({ type: 'session-ended', version: 1, cacheCleared: true });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(receiver.close).toHaveBeenCalledOnce();
  });

  it('handles an unavailable channel without breaking the private page', () => {
    const cleanup = subscribeToSessionEnd(vi.fn(), () => {
      throw new Error('unsupported');
    });
    expect(() => cleanup()).not.toThrow();
  });

  it('invalidates each private observer once and preserves the cache-failure warning', () => {
    const receiver = channel();
    const events = new EventTarget();
    const onEnd = vi.fn();
    const cleanup = observePrivateSessionEnd(onEnd, events, () => receiver);
    receiver.emit({ type: 'session-ended', version: 1, cacheCleared: false });
    receiver.emit({ type: 'session-ended', version: 1, cacheCleared: true });
    const restored = new Event('pageshow');
    Object.defineProperty(restored, 'persisted', { value: true });
    events.dispatchEvent(restored);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(false);
    cleanup();
  });

  it('invalidates restored back/forward-cache pages, but not an ordinary pageshow', () => {
    const events = new EventTarget();
    const onEnd = vi.fn();
    const cleanup = observePrivateSessionEnd(onEnd, events, () => {
      throw new Error('unsupported');
    });
    events.dispatchEvent(new Event('pageshow'));
    expect(onEnd).not.toHaveBeenCalled();
    const restored = new Event('pageshow');
    Object.defineProperty(restored, 'persisted', { value: true });
    events.dispatchEvent(restored);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(true);
    cleanup();
    events.dispatchEvent(restored);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('does not alter initial server markup or add token storage', () => {
    expect(
      renderToStaticMarkup(
        <PrivateSessionBoundary>
          <p>private content</p>
        </PrivateSessionBoundary>,
      ),
    ).toBe('<p>private content</p>');
  });
});
