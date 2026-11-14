export type BossPresentation = Readonly<{
  visible: boolean;
  placement: 'above' | 'below' | 'left' | 'right';
  eventOnly: boolean;
  eventDurationMs: number;
}>;

export const defaultBossPresentation: BossPresentation = {
  visible: true,
  placement: 'above',
  eventOnly: false,
  eventDurationMs: 2500,
};

export function isBossSpriteVisible(
  presentation: BossPresentation | undefined,
  eventActive: boolean,
): boolean {
  const settings = presentation ?? defaultBossPresentation;
  return settings.visible && (!settings.eventOnly || eventActive);
}
