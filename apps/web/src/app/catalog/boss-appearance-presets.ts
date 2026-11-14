import type { CommunityBossDetailView } from './community-boss-types';
import { createDefaultBossBarDocument } from '../default-boss-bar';

export function createBossAppearancePreset(
  accentColor: string,
): CommunityBossDetailView['appearance'] {
  return {
    accentColor,
    images: {},
    sounds: {},
    hpBar: createDefaultBossBarDocument(accentColor),
  };
}
