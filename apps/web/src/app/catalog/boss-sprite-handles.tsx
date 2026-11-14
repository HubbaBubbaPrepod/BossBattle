'use client';

import { useRef, type PointerEvent, type KeyboardEvent } from 'react';
import type { BossSpriteLayer } from '../boss-sprite-layers';
import { spriteGeometryPatch } from './boss-sprite-geometry';
import styles from './boss-editor.module.css';

export function BossSpriteHandles({
  layers,
  selectedId,
  onSelect,
  onUpdate,
  disabled,
  geometryPatch = spriteGeometryPatch,
  getGeometry,
}: Readonly<{
  layers: readonly BossSpriteLayer[];
  selectedId: string;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<BossSpriteLayer>) => void;
  disabled: boolean;
  geometryPatch?: typeof spriteGeometryPatch;
  getGeometry?: (layer: BossSpriteLayer) => Partial<BossSpriteLayer>;
}>) {
  const canvas = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointerId: number;
    layer: BossSpriteLayer;
    mode: 'move' | 'resize';
    x: number;
    y: number;
    width: number;
    height: number;
    geometryPatch: typeof spriteGeometryPatch;
  } | null>(null);
  const selected = layers.find((layer) => layer.id === selectedId) ?? layers[0];
  function start(
    event: PointerEvent<HTMLButtonElement>,
    layer: BossSpriteLayer,
    mode: 'move' | 'resize',
  ) {
    if (disabled || event.button !== 0 || !canvas.current) return;
    const bounds = canvas.current.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    onSelect(layer.id);
    drag.current = {
      pointerId: event.pointerId,
      layer,
      mode,
      x: event.clientX,
      y: event.clientY,
      width: bounds.width,
      height: bounds.height,
      geometryPatch,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (
      disabled ||
      !current ||
      current.pointerId !== event.pointerId ||
      !layers.some((layer) => layer.id === current.layer.id)
    )
      return;
    onUpdate(
      current.layer.id,
      current.geometryPatch(
        current.layer,
        current.mode,
        ((event.clientX - current.x) / current.width) * 100,
        ((event.clientY - current.y) / current.height) * 100,
      ),
    );
  }
  function keyboard(
    event: KeyboardEvent<HTMLButtonElement>,
    layer: BossSpriteLayer,
    mode: 'move' | 'resize',
  ) {
    const step = event.shiftKey ? 10 : 1;
    const directions: Record<string, readonly [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = directions[event.key];
    if (disabled || !delta) return;
    event.preventDefault();
    onSelect(layer.id);
    onUpdate(layer.id, geometryPatch(layer, mode, ...delta));
  }
  return (
    <div ref={canvas} className={styles.spriteHandles}>
      {layers.map((layer) => {
        const geometry = getGeometry?.(layer) ?? layer;
        return (
          <div
            key={layer.id}
            className={styles.spriteHandleBox}
            data-selected={selected?.id === layer.id}
            style={{
              left: `${geometry.x ?? 0}%`,
              top: `${geometry.y ?? 0}%`,
              width: `${geometry.width ?? 100}%`,
              height: `${geometry.height ?? 100}%`,
              zIndex:
                selected?.id === layer.id ? 1000 : (geometry.zIndex ?? 10),
            }}
          >
            <button
              type="button"
              disabled={disabled}
              className={styles.spriteMove}
              aria-label={`Переместить слой: ${layer.name || layer.id}`}
              aria-pressed={selected?.id === layer.id}
              onClick={() => onSelect(layer.id)}
              onPointerDown={(event) => start(event, layer, 'move')}
              onPointerMove={move}
              onPointerUp={() => {
                drag.current = null;
              }}
              onPointerCancel={() => {
                drag.current = null;
              }}
              onLostPointerCapture={() => {
                drag.current = null;
              }}
              onKeyDown={(event) => keyboard(event, layer, 'move')}
            >
              <span>
                {layer.name ||
                  (layer.kind === 'boss' ? 'Основной образ' : 'Изображение')}
              </span>
            </button>
            {selected?.id === layer.id ? (
              <button
                type="button"
                disabled={disabled}
                className={styles.spriteResize}
                aria-label={`Изменить размер слоя: ${layer.name || layer.id}`}
                onPointerDown={(event) => start(event, layer, 'resize')}
                onPointerMove={move}
                onPointerUp={() => {
                  drag.current = null;
                }}
                onPointerCancel={() => {
                  drag.current = null;
                }}
                onLostPointerCapture={() => {
                  drag.current = null;
                }}
                onKeyDown={(event) => keyboard(event, layer, 'resize')}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
