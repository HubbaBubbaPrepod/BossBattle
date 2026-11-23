export function alertPlaybackStep<Args extends unknown[]>(
  signal: AbortSignal,
  next?: (...args: Args) => void,
): (...args: Args) => void {
  let finished = false;
  return (...args) => {
    if (finished || signal.aborted) return;
    finished = true;
    next?.(...args);
  };
}
