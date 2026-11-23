import { describe, expect, it, vi } from 'vitest';
import { alertPlaybackStep } from './alert-playback-step';

describe('alert playback progression', () => {
  it('does not start the next sound after an alert is hidden', async () => {
    const playback = new AbortController();
    const playNextSound = vi.fn();
    const finish = alertPlaybackStep(playback.signal, playNextSound);
    const lateError = Promise.reject(
      new Error('Playback was interrupted'),
    ).catch(finish);
    playback.abort();
    await lateError;
    expect(playNextSound).not.toHaveBeenCalled();
  });

  it('advances once when both the media error and play rejection arrive', () => {
    const next = vi.fn();
    const finish = alertPlaybackStep(new AbortController().signal, next);
    finish();
    finish();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('keeps the failure outcome when speech reports both error and end', () => {
    const next = vi.fn<(failed: boolean) => void>();
    const finish = alertPlaybackStep(new AbortController().signal, next);
    finish(true);
    finish(false);
    expect(next.mock.calls).toEqual([[true]]);
  });
});
