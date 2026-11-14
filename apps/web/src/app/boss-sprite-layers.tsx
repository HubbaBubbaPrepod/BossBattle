import {
  cloneElement,
  isValidElement,
  type CSSProperties,
  type ReactNode,
} from 'react';
import styles from './boss-sprite-layers.module.css';
import { spriteLayerGeometry } from './catalog/boss-sprite-geometry';

export type BossSpriteLayer = Readonly<{
  id: string;
  kind: 'boss' | 'image';
  name?: string;
  imageUrl?: string;
  imageFit?: 'contain' | 'cover' | 'fill';
  when?: 'always' | 'idle' | 'hit' | 'death';
  visible?: boolean;
  anchorX?: 'left' | 'center' | 'right';
  anchorY?: 'top' | 'center' | 'bottom';
  radius?: number;
  borderWidth?: number;
  borderColor?: string;
  backgroundEnabled?: boolean;
  backgroundColor?: string;
  gradientEnabled?: boolean;
  gradientColor?: string;
  gradientAngle?: number;
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowX?: number;
  shadowY?: number;
  shadowBlur?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  opacity?: number;
  rotation?: number;
  zIndex?: number;
}>;

export const defaultBossSpriteLayer: BossSpriteLayer = {
  id: 'main-boss',
  kind: 'boss',
  name: 'Основной образ',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  opacity: 1,
  rotation: 0,
  zIndex: 10,
  visible: true,
  when: 'always',
};

const mediaOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export function BossSpriteLayers({
  layers,
  state = 'idle',
  children,
}: Readonly<{
  layers?: readonly BossSpriteLayer[];
  state?: 'idle' | 'hit' | 'death';
  children: ReactNode;
}>) {
  if (layers === undefined) return children;
  return (
    <div className={styles.canvas} data-sprite-state={state}>
      {layers.map((layer) => {
        if (
          layer.visible === false ||
          (layer.when && layer.when !== 'always' && layer.when !== state)
        )
          return null;
        const imageUrl =
          layer.kind === 'image' &&
          typeof layer.imageUrl === 'string' &&
          /^\/api\/v1\/public\/media\/[0-9a-f-]{36}\.(?:png|jpg|webp|gif)$/.test(
            layer.imageUrl,
          )
            ? layer.imageUrl
            : undefined;
        if (layer.kind === 'image' && !imageUrl) return null;
        const imageFit =
          layer.imageFit === 'cover' || layer.imageFit === 'fill'
            ? layer.imageFit
            : 'contain';
        const mainImage =
          layer.kind === 'boss' &&
          isValidElement<{ style?: CSSProperties }>(children) &&
          children.type === 'img'
            ? cloneElement(children, {
                style: {
                  ...children.props.style,
                  width: '100%',
                  height: '100%',
                  objectFit: imageFit,
                },
              })
            : children;
        const geometry = spriteLayerGeometry(layer);
        return (
          <div
            key={layer.id}
            className={styles.layer}
            data-sprite-layer={layer.id}
            data-layer-kind={layer.kind}
            style={{
              left: `${geometry.x}%`,
              top: `${geometry.y}%`,
              width: `${geometry.width}%`,
              height: `${geometry.height}%`,
              opacity: bounded(layer.opacity, 1, 0, 1),
              transform: `rotate(${bounded(layer.rotation, 0, -180, 180)}deg)`,
              zIndex: geometry.zIndex,
              ...(typeof layer.radius === 'number'
                ? {
                    borderRadius: `${bounded(layer.radius, 0, 0, 50)}%`,
                    overflow: 'hidden' as const,
                  }
                : {}),
              ...(typeof layer.borderWidth === 'number'
                ? {
                    border: `${scaled(layer.borderWidth, 0, 0, 20)} solid ${safeColor(layer.borderColor, '#ffffff')}`,
                  }
                : {}),
              ...(layer.backgroundEnabled === true
                ? {
                    background:
                      layer.gradientEnabled === true
                        ? `linear-gradient(${bounded(layer.gradientAngle, 90, 0, 360)}deg, ${safeColor(layer.backgroundColor, '#111111')}, ${safeColor(layer.gradientColor, '#985bff')})`
                        : safeColor(layer.backgroundColor, '#111111'),
                  }
                : {}),
              ...(layer.shadowEnabled === true
                ? {
                    filter: `drop-shadow(${scaled(layer.shadowX, 0, -100, 100)} ${scaled(layer.shadowY, 2, -100, 100)} ${scaled(layer.shadowBlur, 4, 0, 100)} ${safeColor(layer.shadowColor, '#000000')})`,
                  }
                : {}),
            }}
          >
            {layer.kind === 'boss' ? (
              mainImage
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`${mediaOrigin}${imageUrl}`}
                alt=""
                className={styles.image}
                style={{
                  objectFit: imageFit,
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

function safeColor(value: unknown, fallback: string) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : fallback;
}
function scaled(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
) {
  return `${bounded(value, fallback, min, max) / 7.2}cqh`;
}
function bounded(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
) {
  return Math.min(
    max,
    Math.max(
      min,
      typeof value === 'number' && Number.isFinite(value) ? value : fallback,
    ),
  );
}
