'use client';

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import styles from './boss-bar-renderer.module.css';
import {
  layerGeometry,
  patchLayerGeometry as bossBarGeometryPatch,
} from './boss-layer-geometry';

const mediaOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

export type BossBarDocument = Readonly<{
  mode: 'simple' | 'advanced';
  canvas: Readonly<{
    aspectRatio: '16:9';
    safeArea: number;
    shadowEnabled?: boolean;
  }>;
  layers: readonly Readonly<Record<string, unknown>>[];
  animations: Readonly<Record<string, unknown>>;
  accessibility: Readonly<{
    highContrast: boolean;
    reducedMotionFallback: boolean;
  }>;
}>;

export const bossBarFonts = {
  pixel: {
    label: 'Boss Battle — пиксельный',
    family: 'var(--font-bit-daylong), monospace',
  },
  vcr: { label: 'VCR — экранный', family: 'var(--font-vcr), monospace' },
  glitch: {
    label: 'Glitch — заголовок',
    family: 'var(--font-headline), sans-serif',
  },
  sans: { label: 'Arial', family: 'Arial, sans-serif' },
  serif: { label: 'Georgia', family: 'Georgia, serif' },
  mono: { label: 'Моноширинный', family: 'monospace' },
} as const;

export function bossBarReactionDuration(
  document: BossBarDocument | undefined,
  eventKind: 'hit' | 'death',
): number {
  const value = document?.animations[eventKind];
  const animation =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return clamp(readNumber(animation, 'durationMs', 260), 100, 10000);
}

export function isFreshBossBarReaction(
  previous: Readonly<{ hitPulse: number; eventKind: string }>,
  next: Readonly<{ hitPulse: number; eventKind: 'hit' | 'death' }>,
) {
  return (
    (next.hitPulse > 0 && previous.hitPulse !== next.hitPulse) ||
    (next.eventKind === 'death' && previous.eventKind !== 'death')
  );
}

export function BossBarRenderer({
  document,
  boss,
  hitPulse = 0,
  fillViewport = false,
  eventKind = 'hit',
}: Readonly<{
  document: BossBarDocument;
  boss: Readonly<{
    name: string;
    level: number;
    currentHp: string;
    maximumHp: string;
  }>;
  hitPulse?: number;
  fillViewport?: boolean;
  eventKind?: 'hit' | 'death';
}>) {
  const percent = hpPercent(boss.currentHp, boss.maximumHp);
  const reducedMotion = document.accessibility.reducedMotionFallback;
  const configuredAnimation = document.animations[eventKind];
  const animation =
    configuredAnimation &&
    typeof configuredAnimation === 'object' &&
    !Array.isArray(configuredAnimation)
      ? (configuredAnimation as Record<string, unknown>)
      : {};
  const kind = readString(
    animation,
    'kind',
    eventKind === 'hit' ? 'shake' : 'none',
  );
  const [reaction, setReaction] = useState('none');
  const [initialHitPulse] = useState(hitPulse);
  const previousEvent = useRef({ hitPulse: 0, eventKind: 'hit' });
  const duration = bossBarReactionDuration(document, eventKind);
  useEffect(() => {
    const freshEvent = isFreshBossBarReaction(previousEvent.current, {
      hitPulse,
      eventKind,
    });
    previousEvent.current = { hitPulse, eventKind };
    const next =
      freshEvent &&
      !reducedMotion &&
      ['shake', 'flash', 'pulse', 'fade'].includes(kind)
        ? kind
        : 'none';
    let activationFrame: number | undefined;
    const frame = requestAnimationFrame(() => {
      setReaction('none');
      activationFrame = requestAnimationFrame(() => setReaction(next));
    });
    const timer =
      eventKind === 'hit'
        ? setTimeout(() => setReaction('none'), duration + 32)
        : undefined;
    return () => {
      cancelAnimationFrame(frame);
      if (activationFrame !== undefined) cancelAnimationFrame(activationFrame);
      clearTimeout(timer);
    };
  }, [hitPulse, eventKind, kind, duration, reducedMotion]);
  return (
    <div
      className={`${styles.canvas} ${fillViewport ? styles.fillViewport : ''}`}
      data-reaction={reaction}
      data-event-kind={eventKind}
      style={
        {
          '--reaction-duration': `${bossBarReactionDuration(document, eventKind)}ms`,
          ...(document.canvas.shadowEnabled === false
            ? { filter: 'none' }
            : {}),
        } as CSSProperties
      }
      data-high-contrast={document.accessibility.highContrast}
    >
      {document.layers.map((layer) => (
        <Layer
          key={readString(layer, 'id', 'layer')}
          layer={layer}
          boss={boss}
          percent={percent}
          initialHit={initialHitPulse > 0}
          reducedMotion={reducedMotion}
        />
      ))}
    </div>
  );
}

function Layer({
  layer,
  boss,
  percent,
  initialHit,
  reducedMotion,
}: Readonly<{
  layer: Readonly<Record<string, unknown>>;
  boss: Readonly<{
    name: string;
    level: number;
    currentHp: string;
    maximumHp: string;
  }>;
  percent: number;
  initialHit: boolean;
  reducedMotion: boolean;
}>) {
  if (layer.visible === false) return null;
  const type = readString(layer, 'type', 'track');
  const style = layerStyle(layer);
  if (
    type === 'track' &&
    (typeof layer.color === 'string' || layer.gradientEnabled === true)
  ) {
    style.background = layerBackground(layer, '#111111');
  }
  if (typeof layer.radius === 'number') {
    style.borderRadius = unit(readNumber(layer, 'radius', 0), 0, 100);
  }
  let content: ReactNode;
  const image =
    typeof layer.imageUrl === 'string' &&
    /^\/api\/v1\/public\/media\/[0-9a-f-]{36}\.(?:png|jpg|webp|gif)$/.test(
      layer.imageUrl,
    ) ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt=""
        src={`${mediaOrigin}${layer.imageUrl}`}
        className={styles.layerImage}
        style={{
          objectFit:
            layer.imageFit === 'cover' || layer.imageFit === 'fill'
              ? layer.imageFit
              : 'contain',
        }}
      />
    ) : undefined;
  if (type === 'fill') {
    content = (
      <div
        className={styles.fill}
        style={{
          background: layerBackground(layer, '#dc2626'),
          ...(typeof layer.shadowEnabled === 'boolean'
            ? { boxShadow: 'none' }
            : {}),
          clipPath: `inset(0 ${100 - percent}% 0 0)`,
        }}
      >
        {image}
      </div>
    );
  } else if (type === 'delayedFill') {
    content = (
      <DamageTrailFill
        key={`${boss.name}:${boss.level}:${boss.maximumHp}`}
        layer={layer}
        percent={percent}
        image={image}
        initialHit={initialHit}
        reducedMotion={reducedMotion}
      />
    );
  } else if (type === 'dividers') {
    const count = clamp(readNumber(layer, 'count', 10), 1, 40);
    content = (
      <div
        className={styles.dividers}
        style={
          {
            '--segment-size': `${100 / count}%`,
            ...(typeof layer.dividerWidth === 'number'
              ? {
                  '--divider-width': unit(
                    readNumber(layer, 'dividerWidth', 2),
                    0,
                    20,
                  ),
                }
              : {}),
            ...(typeof layer.color === 'string'
              ? { '--divider-color': readColor(layer, 'rgba(0, 0, 0, 0.44)') }
              : {}),
          } as CSSProperties
        }
      />
    );
  } else if (type === 'nameText') {
    content = boss.name;
  } else if (type === 'levelText') {
    content = `LVL ${boss.level}`;
  } else if (type === 'hpText') {
    content = `${formatHp(boss.currentHp)} / ${formatHp(boss.maximumHp)} HP`;
  } else if (type === 'emblem') {
    content = readString(layer, 'text', '◆');
  } else if (
    type === 'image' ||
    type === 'portrait' ||
    type === 'track' ||
    type === 'frame'
  ) {
    content = image;
  } else if (type === 'effect') {
    content = image;
    if (!image)
      style.background = `radial-gradient(ellipse, ${readColor(layer, '#985bff')} 0%, transparent 70%)`;
    style.pointerEvents = 'none';
  }

  if (
    ['nameText', 'levelText', 'hpText', 'emblem'].includes(type) &&
    typeof layer.textTemplate === 'string'
  ) {
    const values = {
      name: boss.name,
      level: String(boss.level),
      hp: formatHp(boss.currentHp),
      maxHp: formatHp(boss.maximumHp),
      percent: String(percent),
    };
    content = layer.textTemplate
      .slice(0, 500)
      .replace(
        /\{(name|level|hp|maxHp|percent)\}/g,
        (_, token: keyof typeof values) => values[token],
      );
  }

  return (
    <div className={`${styles.layer} ${styles[type] ?? ''}`} style={style}>
      {content}
    </div>
  );
}

type BossHpTrailState = Readonly<{
  requested: number;
  target: number;
  dropping: boolean;
}>;

export function requestBossHpTrail(
  previous: BossHpTrailState,
  percent: number,
): BossHpTrailState {
  if (previous.requested === percent) return previous;
  return {
    requested: percent,
    target: percent > previous.requested ? percent : previous.target,
    dropping: percent < previous.requested,
  };
}

function DamageTrailFill({
  layer,
  percent,
  image,
  initialHit,
  reducedMotion,
}: Readonly<{
  layer: Readonly<Record<string, unknown>>;
  percent: number;
  image?: ReactNode;
  initialHit: boolean;
  reducedMotion: boolean;
}>) {
  const [health, setHealth] = useState<BossHpTrailState>(() => ({
    requested: percent,
    target: initialHit ? 100 : percent,
    dropping: initialHit && percent < 100,
  }));
  // Commit the new direction before paint so healing never retains a stale trail.
  if (health.requested !== percent)
    setHealth(requestBossHpTrail(health, percent));
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      setHealth((current) =>
        current.target === percent ? current : { ...current, target: percent },
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, [percent]);
  const dropping = health.dropping && !reducedMotion;
  return (
    <div
      className={styles.fill}
      data-health-trail
      style={{
        background: layerBackground(layer, '#fbbf24'),
        boxShadow: 'none',
        clipPath: `inset(0 ${100 - (reducedMotion ? percent : health.target)}% 0 0)`,
        transitionProperty: 'clip-path',
        transitionTimingFunction: 'linear',
        transitionDelay: `${dropping ? clamp(readNumber(layer, 'trailDelayMs', 300), 0, 10000) : 0}ms`,
        transitionDuration: `${dropping ? clamp(readNumber(layer, 'trailDurationMs', 700), 100, 10000) : 0}ms`,
      }}
    >
      {image}
    </div>
  );
}

export function alignBossBarLayer(
  layer: Readonly<Record<string, unknown>>,
  horizontal: 'left' | 'center' | 'right',
  vertical: 'top' | 'center' | 'bottom',
) {
  const { width, height } = bossBarLayerGeometry(layer);
  const x = { left: 0, center: 0.5, right: 1 }[horizontal] * (100 - width);
  const y = { top: 0, center: 0.5, bottom: 1 }[vertical] * (100 - height);
  return bossBarGeometryPatch(layer, { x, y });
}

export {
  changeLayerAnchors as changeBossBarLayerAnchors,
  layerGesture as bossBarLayerGesture,
} from './boss-layer-geometry';
export { bossBarGeometryPatch };
export function bossBarLayerGeometry(layer: Readonly<Record<string, unknown>>) {
  return layerGeometry(layer);
}
function layerStyle(layer: Readonly<Record<string, unknown>>): CSSProperties {
  const geometry = bossBarLayerGeometry(layer);
  const text = ['nameText', 'levelText', 'hpText', 'emblem'].includes(
    String(layer.type),
  );
  const font =
    typeof layer.fontFamily === 'string' &&
    Object.hasOwn(bossBarFonts, layer.fontFamily)
      ? bossBarFonts[layer.fontFamily as keyof typeof bossBarFonts].family
      : undefined;
  const shadow =
    layer.shadowEnabled === true
      ? `${unit(readNumber(layer, 'shadowX', 0), -100, 100)} ${unit(readNumber(layer, 'shadowY', 2), -100, 100)} ${unit(readNumber(layer, 'shadowBlur', 4), 0, 100)} ${readColor(layer, '#000000', 'shadowColor')}`
      : 'none';
  return {
    left: `${geometry.x}%`,
    top: `${geometry.y}%`,
    width: `${geometry.width}%`,
    height: `${geometry.height}%`,
    opacity: clamp(readNumber(layer, 'opacity', 1), 0, 1),
    zIndex: geometry.zIndex,
    color: readColor(layer, '#fff7ed'),
    fontSize: `${clamp(readNumber(layer, 'fontSize', 28), 8, 120) / 7.2}cqh`,
    justifyContent: textAlignment(layer),
    fontFamily: font ?? bossBarFonts.pixel.family,
    ...(text && (layer.fontStyle === 'normal' || layer.fontStyle === 'italic')
      ? { fontStyle: layer.fontStyle }
      : {}),
    ...(text &&
    (layer.textTransform === 'none' ||
      layer.textTransform === 'uppercase' ||
      layer.textTransform === 'lowercase')
      ? { textTransform: layer.textTransform }
      : {}),
    ...(text && typeof layer.letterSpacing === 'number'
      ? { letterSpacing: unit(readNumber(layer, 'letterSpacing', 0), -5, 30) }
      : {}),
    ...(typeof layer.fontWeight === 'number'
      ? {
          fontWeight:
            Math.round(
              clamp(readNumber(layer, 'fontWeight', 900), 100, 900) / 100,
            ) * 100,
        }
      : {}),
    ...(typeof layer.rotation === 'number'
      ? {
          transform: `rotate(${clamp(readNumber(layer, 'rotation', 0), -180, 180)}deg)`,
        }
      : {}),
    ...(typeof layer.borderWidth === 'number'
      ? {
          border: `${unit(readNumber(layer, 'borderWidth', 0), 0, 20)} solid ${readColor(layer, '#ffffff', 'borderColor')}`,
          outline: 'none',
        }
      : {}),
    ...(typeof layer.shadowEnabled === 'boolean'
      ? text
        ? { textShadow: shadow }
        : { boxShadow: shadow }
      : {}),
    ...(text && typeof layer.strokeWidth === 'number'
      ? {
          WebkitTextStroke: `${unit(readNumber(layer, 'strokeWidth', 0), 0, 10)} ${readColor(layer, '#000000', 'strokeColor')}`,
          paintOrder: 'stroke fill',
        }
      : {}),
  };
}

function unit(value: number, minimum: number, maximum: number) {
  return `${clamp(value, minimum, maximum) / 7.2}cqh`;
}

function layerBackground(
  layer: Readonly<Record<string, unknown>>,
  fallback: string,
) {
  return layer.gradientEnabled === true
    ? `linear-gradient(${clamp(readNumber(layer, 'gradientAngle', 90), 0, 360)}deg, ${readColor(layer, fallback)}, ${readColor(layer, fallback, 'gradientColor')})`
    : readColor(layer, fallback);
}

function textAlignment(
  layer: Readonly<Record<string, unknown>>,
): CSSProperties['justifyContent'] {
  const alignment = layer.alignment;
  if (alignment === 'left') return 'flex-start';
  if (alignment === 'right') return 'flex-end';
  return 'center';
}

function readString(
  input: Readonly<Record<string, unknown>>,
  key: string,
  fallback: string,
): string {
  return typeof input[key] === 'string' ? input[key] : fallback;
}

function readNumber(
  input: Readonly<Record<string, unknown>>,
  key: string,
  fallback: number,
): number {
  const value = input[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function readColor(
  input: Readonly<Record<string, unknown>>,
  fallback: string,
  key = 'color',
): string {
  const value = input[key];
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : fallback;
}

function hpPercent(current: string, maximum: string): number {
  const max = BigInt(maximum);
  if (max <= 0n) return 0;
  return clamp(Number((BigInt(current) * 10_000n) / max) / 100, 0, 100);
}

function formatHp(value: string): string {
  return BigInt(value).toLocaleString('ru-RU');
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
