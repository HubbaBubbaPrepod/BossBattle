import type { BossSpriteLayer } from '../boss-sprite-layers';
import {
  layerGeometry,
  layerGesture,
  spriteLayerDefaults,
} from '../boss-layer-geometry';

export function spriteLayerGeometry(layer: BossSpriteLayer) {
  return layerGeometry(layer, spriteLayerDefaults);
}

// Editor gestures use percentages of the character region, not OBS pixels.
export function spriteGeometryPatch(
  layer: BossSpriteLayer,
  mode: 'move' | 'resize',
  dx: number,
  dy: number,
): Partial<BossSpriteLayer> {
  return layerGesture(layer, mode, dx, dy, spriteLayerDefaults);
}
