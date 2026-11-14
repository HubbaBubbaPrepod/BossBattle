import { describe, expect, it } from 'vitest';
import { createBossAppearancePreset } from './boss-appearance-presets';

describe('boss appearance presets', () => {
  it('provides an explicit HP bar so an assigned template cannot override the reset', () => {
    const appearance = createBossAppearancePreset('#35d998');
    expect(appearance.accentColor).toBe('#35d998');
    expect(
      appearance.hpBar?.layers.find((layer) => layer.type === 'fill')?.color,
    ).toBe('#35d998');
    expect(appearance.images).toEqual({});
    expect(appearance.sounds).toEqual({});
    expect(appearance.spriteLayers).toBeUndefined();
    expect(appearance.presentation).toBeUndefined();
  });

  it('does not reuse mutated layers or media from a previously edited preset', () => {
    const first = createBossAppearancePreset('#985bff');
    Object.assign(first.images, { idle: '/old-image.png' });
    Object.assign(first.hpBar!.layers[0]!, { color: '#000000' });
    const next = createBossAppearancePreset('#985bff');
    expect(next.images).toEqual({});
    expect(next.hpBar!.layers[0]!.color).not.toBe('#000000');
    expect(
      next.hpBar!.layers.find((layer) => layer.type === 'fill')?.color,
    ).toBe('#985bff');
  });
});
