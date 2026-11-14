import { describe, expect, it } from 'vitest';
import { spriteGeometryPatch } from './boss-sprite-geometry';

describe('character-layer gestures', () => {
  it('moves and resizes using the selected persistent anchor', () => {
    const anchored = {
      id: 'pinned',
      kind: 'boss' as const,
      x: 100,
      y: 50,
      width: 40,
      height: 20,
      anchorX: 'right' as const,
      anchorY: 'center' as const,
    };
    expect(spriteGeometryPatch(anchored, 'move', -10, 5)).toEqual({
      x: 90,
      y: 55,
    });
    expect(spriteGeometryPatch(anchored, 'resize', 20, 10)).toEqual({
      width: 60,
      height: 30,
    });
  });
  const layer = {
    id: 'boss',
    kind: 'boss' as const,
    x: 10,
    y: 20,
    width: 50,
    height: 40,
  };
  it('moves proportionally and keeps the layer inside its character region', () => {
    expect(spriteGeometryPatch(layer, 'move', 12.25, -5)).toEqual({
      x: 22.25,
      y: 15,
    });
    expect(spriteGeometryPatch(layer, 'move', 500, -500)).toEqual({
      x: 50,
      y: 0,
    });
  });
  it('resizes from the lower-right corner without moving the origin', () => {
    expect(spriteGeometryPatch(layer, 'resize', -10, 10)).toEqual({
      width: 40,
      height: 50,
    });
    expect(spriteGeometryPatch(layer, 'resize', 500, -500)).toEqual({
      width: 90,
      height: 1,
    });
  });
  it('handles default geometry and rejects non-finite deltas', () => {
    expect(
      spriteGeometryPatch({ id: 'default', kind: 'boss' }, 'move', 10, 10),
    ).toEqual({ x: 0, y: 0 });
    expect(spriteGeometryPatch(layer, 'move', NaN, 0)).toEqual({});
    expect(spriteGeometryPatch(layer, 'resize', 0, Infinity)).toEqual({});
  });
});
