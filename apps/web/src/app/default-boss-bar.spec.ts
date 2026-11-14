import { describe, expect, it } from 'vitest';
import {
  createBossBarPreset,
  defaultBossBarDocument,
} from './default-boss-bar';

describe('HP-bar preset replacement', () => {
  it('returns an independent complete document without previous edits', () => {
    const edited = createBossBarPreset('void');
    (edited.layers[0] as Record<string, unknown>).x = 99;
    const reset = createBossBarPreset('mint');
    expect(reset.layers.find((layer) => layer.id === 'fill')?.color).toBe(
      '#35d998',
    );
    expect(reset.layers[0]?.x).toBe(defaultBossBarDocument.layers[0]?.x);
    expect(reset.animations).toEqual(defaultBossBarDocument.animations);
    expect(reset.canvas).toEqual(defaultBossBarDocument.canvas);
    expect(reset).not.toBe(edited);
  });
});
