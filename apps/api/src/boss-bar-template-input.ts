import { BadRequestException } from '@nestjs/common';
import type { StoredBossBarDocument } from '@boss-battle/database';

const layerTypes = new Set([
  'track',
  'fill',
  'delayedFill',
  'dividers',
  'frame',
  'emblem',
  'portrait',
  'image',
  'nameText',
  'levelText',
  'hpText',
  'effect',
]);

export function parseBossBarDocument(value: unknown): StoredBossBarDocument {
  const document = object(value, 'document');
  const mode = string(document, 'mode');
  if (mode !== 'simple' && mode !== 'advanced') {
    return invalid('document.mode must be simple or advanced.');
  }

  const canvas = object(document.canvas, 'document.canvas');
  if (string(canvas, 'aspectRatio') !== '16:9') {
    return invalid('document.canvas.aspectRatio must be 16:9.');
  }
  const safeArea = number(canvas, 'safeArea');
  if (safeArea < 0 || safeArea > 0.25) {
    return invalid('document.canvas.safeArea must be between 0 and 0.25.');
  }
  const shadowEnabled =
    canvas.shadowEnabled === undefined
      ? undefined
      : boolean(canvas, 'shadowEnabled');

  const rawLayers = array(document.layers, 'document.layers');
  if (rawLayers.length === 0 || rawLayers.length > 64) {
    return invalid('document.layers must contain from 1 to 64 layers.');
  }
  const ids = new Set<string>();
  const layers = rawLayers.map((value, index) => {
    const layer = object(value, `document.layers[${index}]`);
    const id = string(layer, 'id');
    if (id.length > 128) return invalid('Layer id is too long.');
    if (ids.has(id)) return invalid(`Layer id ${id} is duplicated.`);
    ids.add(id);
    const type = string(layer, 'type');
    if (!layerTypes.has(type)) {
      return invalid(`Layer type ${type} is not supported.`);
    }
    if (
      layer.textTemplate !== undefined &&
      (typeof layer.textTemplate !== 'string' ||
        layer.textTemplate.length > 500)
    ) {
      return invalid(
        'Layer textTemplate must be a string of at most 500 characters.',
      );
    }
    for (const [key, allowed] of [
      ['anchorX', ['left', 'center', 'right']],
      ['anchorY', ['top', 'center', 'bottom']],
      ['fontStyle', ['normal', 'italic']],
      ['textTransform', ['none', 'uppercase', 'lowercase']],
    ] as const) {
      const value = layer[key];
      if (
        value !== undefined &&
        (typeof value !== 'string' ||
          !(allowed as readonly string[]).includes(value))
      )
        return invalid(`Layer ${key} is not supported.`);
    }
    if (
      layer.letterSpacing !== undefined &&
      (typeof layer.letterSpacing !== 'number' ||
        !Number.isFinite(layer.letterSpacing) ||
        layer.letterSpacing < -5 ||
        layer.letterSpacing > 30)
    ) {
      return invalid(
        'Layer letterSpacing must be a finite number between -5 and 30.',
      );
    }
    if (
      layer.imageUrl !== undefined &&
      (typeof layer.imageUrl !== 'string' ||
        !/^\/api\/v1\/public\/media\/[0-9a-f-]{36}\.(?:png|jpg|webp|gif)$/.test(
          layer.imageUrl,
        ))
    )
      return invalid('Layer imageUrl must be an uploaded image URL.');
    if (
      layer.imageFit !== undefined &&
      (typeof layer.imageFit !== 'string' ||
        !['contain', 'cover', 'fill'].includes(layer.imageFit))
    ) {
      return invalid('Layer imageFit must be contain, cover or fill.');
    }
    if (
      layer.dividerWidth !== undefined &&
      (typeof layer.dividerWidth !== 'number' ||
        !Number.isFinite(layer.dividerWidth) ||
        layer.dividerWidth < 0 ||
        layer.dividerWidth > 20)
    ) {
      return invalid(
        'Layer dividerWidth must be a finite number between 0 and 20.',
      );
    }
    for (const [key, minimum] of [
      ['trailDelayMs', 0],
      ['trailDurationMs', 100],
    ] as const) {
      const value = layer[key];
      if (
        value !== undefined &&
        (typeof value !== 'number' ||
          !Number.isInteger(value) ||
          value < minimum ||
          value > 10000)
      ) {
        return invalid(
          `Layer ${key} must be an integer between ${minimum} and 10000.`,
        );
      }
    }
    return layer;
  });

  const animations = object(document.animations, 'document.animations');
  for (const name of ['hit', 'criticalHit', 'heal', 'death']) {
    const animation = object(animations[name], `document.animations.${name}`);
    if (
      animation.kind !== undefined &&
      (typeof animation.kind !== 'string' ||
        !['none', 'shake', 'flash', 'pulse', 'fade'].includes(animation.kind))
    ) {
      return invalid(`document.animations.${name}.kind is not supported.`);
    }
    if (
      animation.durationMs !== undefined &&
      (typeof animation.durationMs !== 'number' ||
        !Number.isInteger(animation.durationMs) ||
        animation.durationMs < 100 ||
        animation.durationMs > 10000)
    )
      return invalid(
        `document.animations.${name}.durationMs must be between 100 and 10000.`,
      );
  }
  const accessibility = object(
    document.accessibility,
    'document.accessibility',
  );

  return {
    mode,
    canvas: {
      aspectRatio: '16:9',
      safeArea,
      ...(shadowEnabled === undefined ? {} : { shadowEnabled }),
    },
    layers,
    animations,
    accessibility: {
      highContrast: boolean(accessibility, 'highContrast'),
      reducedMotionFallback: boolean(accessibility, 'reducedMotionFallback'),
    },
  };
}

export function parsePositiveRevision(value: string, name: string): number {
  if (!/^\d+$/.test(value))
    return invalid(`${name} must be a positive integer.`);
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1) {
    return invalid(`${name} must be a positive integer.`);
  }
  return result;
}

export function requireBodyObject(value: unknown): Record<string, unknown> {
  return object(value, 'body');
}

export function requireBodyString(
  input: Record<string, unknown>,
  key: string,
): string {
  return string(input, key);
}

export function optionalBodyString(
  input: Record<string, unknown>,
  key: string,
): string | undefined {
  return input[key] === undefined ? undefined : string(input, key);
}

export function requireBodyRevision(
  input: Record<string, unknown>,
  key: string,
): number {
  const value = input[key];
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    return invalid(`${key} must be a positive integer.`);
  }
  return value as number;
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid(`${path} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) return invalid(`${path} must be an array.`);
  return value;
}

function string(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    return invalid(`${key} must be a non-empty string.`);
  }
  return value.trim();
}

function number(input: Record<string, unknown>, key: string): number {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return invalid(`${key} must be a finite number.`);
  }
  return value;
}

function boolean(input: Record<string, unknown>, key: string): boolean {
  const value = input[key];
  if (typeof value !== 'boolean') return invalid(`${key} must be a boolean.`);
  return value;
}

function invalid(message: string): never {
  throw new BadRequestException({
    statusCode: 400,
    code: 'invalid_boss_bar_template',
    message,
  });
}
