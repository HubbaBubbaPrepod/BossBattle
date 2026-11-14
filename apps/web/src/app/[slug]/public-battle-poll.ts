import type { PublicBattleSnapshot } from '../streamer-page-types';

// Schedule from completion, not start: slow requests must never overlap.
export function startPublicBattlePolling(
  url: string,
  onSnapshot: (snapshot: PublicBattleSnapshot) => void,
) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let active: AbortController | undefined;
  async function poll() {
    const controller = new AbortController();
    active = controller;
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) return;
      const snapshot = (await response.json()) as PublicBattleSnapshot;
      if (!stopped && !controller.signal.aborted) onSnapshot(snapshot);
    } catch {
      // Preserve the last authoritative view and retry without overlapping requests.
    } finally {
      clearTimeout(timeout);
      if (active === controller) active = undefined;
      if (!stopped) timer = setTimeout(() => void poll(), 5000);
    }
  }
  timer = setTimeout(() => void poll(), 5000);
  return () => {
    stopped = true;
    clearTimeout(timer);
    active?.abort();
  };
}
