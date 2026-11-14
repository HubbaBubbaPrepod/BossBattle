export const HOLD_TO_SKIP_MS = 900;

export function holdProgressAt(elapsedMs: number): number {
  return Math.min(1, Math.max(0, elapsedMs / HOLD_TO_SKIP_MS));
}
