export const hpLayerDefaults = {
  x: 10,
  y: 40,
  width: 80,
  height: 8,
  zIndex: 1,
};
export const spriteLayerDefaults = {
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  zIndex: 10,
};

function anchorFraction(value: unknown) {
  return value === 'center'
    ? 0.5
    : value === 'right' || value === 'bottom'
      ? 1
      : 0;
}

export function changeLayerAnchors(
  layer: Readonly<Record<string, unknown>>,
  anchorX: 'left' | 'center' | 'right',
  anchorY: 'top' | 'center' | 'bottom',
  defaults = hpLayerDefaults,
) {
  const { x, y, width, height } = layerGeometry(layer, defaults);
  return {
    anchorX,
    anchorY,
    x: x + width * anchorFraction(anchorX),
    y: y + height * anchorFraction(anchorY),
  };
}

// Handles report top-left coordinates; persisted positions refer to the anchor.
export function patchLayerGeometry(
  layer: Readonly<Record<string, unknown>>,
  patch: Readonly<{ x?: number; y?: number; width?: number; height?: number }>,
  defaults = hpLayerDefaults,
) {
  const { width, height } = layerGeometry({ ...layer, ...patch }, defaults);
  return {
    ...patch,
    ...(typeof patch.x === 'number'
      ? { x: patch.x + width * anchorFraction(layer.anchorX) }
      : {}),
    ...(typeof patch.y === 'number'
      ? { y: patch.y + height * anchorFraction(layer.anchorY) }
      : {}),
  };
}

export function layerGesture(
  layer: Readonly<Record<string, unknown>>,
  mode: 'move' | 'resize',
  dx: number,
  dy: number,
  defaults = hpLayerDefaults,
) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return {};
  const { x, y, width, height } = layerGeometry(layer, defaults);
  const round = (value: number) => Math.round(value * 100) / 100;
  if (mode === 'move')
    return patchLayerGeometry(
      layer,
      {
        x: round(clamp(x + dx, 0, 100 - width)),
        y: round(clamp(y + dy, 0, 100 - height)),
      },
      defaults,
    );
  function available(position: number, size: number, anchor: unknown) {
    const fraction = anchorFraction(anchor);
    const point = position + size * fraction;
    return Math.max(
      1,
      Math.min(
        100,
        fraction > 0 ? point / fraction : 100,
        fraction < 1 ? (100 - point) / (1 - fraction) : 100,
      ),
    );
  }
  return {
    width: round(clamp(width + dx, 1, available(x, width, layer.anchorX))),
    height: round(clamp(height + dy, 1, available(y, height, layer.anchorY))),
  };
}

export function layerGeometry(
  layer: Readonly<Record<string, unknown>>,
  defaults = hpLayerDefaults,
) {
  const width = clamp(readNumber(layer, 'width', defaults.width), 1, 100);
  const height = clamp(readNumber(layer, 'height', defaults.height), 1, 100);
  const anchoredX = ['left', 'center', 'right'].includes(String(layer.anchorX));
  const anchoredY = ['top', 'center', 'bottom'].includes(String(layer.anchorY));
  return {
    x:
      clamp(
        readNumber(layer, 'x', defaults.x),
        anchoredX ? -100 : 0,
        anchoredX ? 200 : 100,
      ) - (anchoredX ? width * anchorFraction(layer.anchorX) : 0),
    y:
      clamp(
        readNumber(layer, 'y', defaults.y),
        anchoredY ? -100 : 0,
        anchoredY ? 200 : 100,
      ) - (anchoredY ? height * anchorFraction(layer.anchorY) : 0),
    width,
    height,
    zIndex: Math.round(
      clamp(readNumber(layer, 'zIndex', defaults.zIndex), 0, 899),
    ),
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
function readNumber(
  layer: Readonly<Record<string, unknown>>,
  key: string,
  fallback: number,
) {
  const value = layer[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
