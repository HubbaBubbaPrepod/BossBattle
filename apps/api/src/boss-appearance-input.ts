import { BadRequestException } from '@nestjs/common';
import type { StoredBossAppearance } from '@boss-battle/database';
import { parseBossContent } from '@boss-battle/database';
import { parseBossBarDocument } from './boss-bar-template-input.js';

const imagePattern =
  /^\/api\/v1\/public\/media\/[0-9a-f-]{36}\.(?:png|jpg|webp|gif)$/;
const soundPattern =
  /^\/api\/v1\/public\/media\/[0-9a-f-]{36}\.(?:mp3|ogg|wav)$/;

export function parseBossAppearance(
  value: unknown,
): StoredBossAppearance | undefined {
  if (value === undefined) return undefined;
  const input = object(value, 'appearance');
  const accentColor = input.accentColor;
  if (
    typeof accentColor !== 'string' ||
    !/^#[0-9a-fA-F]{6}$/.test(accentColor)
  ) {
    throw invalid('appearance.accentColor must be a six-digit hex color.');
  }
  const images = object(input.images, 'appearance.images');
  const sounds = object(input.sounds, 'appearance.sounds');
  let soundVolumes: StoredBossAppearance['soundVolumes'];
  if (input.soundVolumes !== undefined) {
    const volumes = object(input.soundVolumes, 'appearance.soundVolumes');
    soundVolumes = {};
    for (const slot of ['spawn', 'hit', 'death'] as const) {
      const volume = volumes[slot];
      if (volume === undefined) continue;
      if (
        typeof volume !== 'number' ||
        !Number.isInteger(volume) ||
        volume < 0 ||
        volume > 100
      )
        throw invalid(
          `appearance.soundVolumes.${slot} must be an integer from 0 to 100.`,
        );
      soundVolumes = { ...soundVolumes, [slot]: volume };
    }
  }
  const presentation = parsePresentation(input.presentation);
  const spriteLayers = parseSpriteLayers(input.spriteLayers);
  let content;
  if (input.content !== undefined) {
    try {
      content = parseBossContent(input.content);
    } catch (error) {
      throw invalid(
        error instanceof Error ? error.message : 'Invalid content labels.',
      );
    }
  }
  return {
    accentColor,
    ...(soundVolumes === undefined ? {} : { soundVolumes }),
    ...(spriteLayers === undefined ? {} : { spriteLayers }),
    ...(input.hpBar === undefined
      ? {}
      : { hpBar: parseBossBarDocument(input.hpBar) }),
    ...(presentation === undefined ? {} : { presentation }),
    ...(content === undefined ? {} : { content }),
    images: {
      ...optionalAsset(images.idle, imagePattern, 'appearance.images.idle'),
      ...optionalAsset(
        images.hit,
        imagePattern,
        'appearance.images.hit',
        'hit',
      ),
      ...optionalAsset(
        images.death,
        imagePattern,
        'appearance.images.death',
        'death',
      ),
    },
    sounds: {
      ...optionalAsset(
        sounds.spawn,
        soundPattern,
        'appearance.sounds.spawn',
        'spawn',
      ),
      ...optionalAsset(
        sounds.hit,
        soundPattern,
        'appearance.sounds.hit',
        'hit',
      ),
      ...optionalAsset(
        sounds.death,
        soundPattern,
        'appearance.sounds.death',
        'death',
      ),
    },
  };
}

function parseSpriteLayers(
  value: unknown,
): StoredBossAppearance['spriteLayers'] {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 1 || value.length > 32)
    throw invalid('appearance.spriteLayers must contain 1–32 layers.');
  const ids = new Set<string>();
  let mainCount = 0;
  return value.map((raw) => {
    const layer = object(raw, 'appearance.spriteLayers[]');
    if (
      typeof layer.id !== 'string' ||
      !layer.id.trim() ||
      layer.id.length > 128 ||
      ids.has(layer.id)
    )
      throw invalid(
        'Sprite layer ids must be unique nonempty strings (up to 128 characters).',
      );
    ids.add(layer.id);
    if (layer.kind !== 'boss' && layer.kind !== 'image')
      throw invalid('Sprite layer kind must be boss or image.');
    if (layer.kind === 'boss' && ++mainCount > 1)
      throw invalid('Only one main boss layer is allowed.');
    if (
      layer.name !== undefined &&
      (typeof layer.name !== 'string' || layer.name.length > 60)
    )
      throw invalid('Sprite layer name must be at most 60 characters.');
    if (
      layer.imageUrl !== undefined &&
      (typeof layer.imageUrl !== 'string' || !imagePattern.test(layer.imageUrl))
    )
      throw invalid('Sprite layer imageUrl must be an uploaded image URL.');
    for (const [key, values] of [
      ['imageFit', ['contain', 'cover', 'fill']],
      ['when', ['always', 'idle', 'hit', 'death']],
      ['anchorX', ['left', 'center', 'right']],
      ['anchorY', ['top', 'center', 'bottom']],
    ] as const) {
      const value = layer[key];
      if (
        value !== undefined &&
        (typeof value !== 'string' ||
          !(values as readonly string[]).includes(value))
      )
        throw invalid(`Invalid sprite layer ${key}.`);
    }
    if (layer.visible !== undefined && typeof layer.visible !== 'boolean')
      throw invalid('Sprite layer visible must be boolean.');
    for (const key of [
      'backgroundEnabled',
      'gradientEnabled',
      'shadowEnabled',
    ]) {
      if (layer[key] !== undefined && typeof layer[key] !== 'boolean')
        throw invalid(`Sprite layer ${key} must be boolean.`);
    }
    for (const key of [
      'borderColor',
      'backgroundColor',
      'gradientColor',
      'shadowColor',
    ]) {
      if (
        layer[key] !== undefined &&
        (typeof layer[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(layer[key]))
      )
        throw invalid(`Sprite layer ${key} must be a HEX color.`);
    }
    for (const [key, min, max] of [
      ['radius', 0, 50],
      ['borderWidth', 0, 20],
      ['gradientAngle', 0, 360],
      ['shadowX', -100, 100],
      ['shadowY', -100, 100],
      ['shadowBlur', 0, 100],
      ['x', 0, 100],
      ['y', 0, 100],
      ['width', 1, 100],
      ['height', 1, 100],
      ['opacity', 0, 1],
      ['rotation', -180, 180],
      ['zIndex', 0, 899],
    ] as const) {
      const anchored =
        (key === 'x' && layer.anchorX !== undefined) ||
        (key === 'y' && layer.anchorY !== undefined);
      const minimum = anchored ? -100 : min;
      const maximum = anchored ? 200 : max;
      const number = layer[key];
      if (
        number !== undefined &&
        (typeof number !== 'number' ||
          !Number.isFinite(number) ||
          number < minimum ||
          number > maximum)
      )
        throw invalid(
          `Sprite layer ${key} must be between ${minimum} and ${maximum}.`,
        );
    }
    return layer as unknown as NonNullable<
      StoredBossAppearance['spriteLayers']
    >[number];
  });
}

function parsePresentation(
  value: unknown,
): StoredBossAppearance['presentation'] {
  if (value === undefined) return undefined;
  const input = object(value, 'appearance.presentation');
  if (
    typeof input.visible !== 'boolean' ||
    typeof input.eventOnly !== 'boolean' ||
    !['above', 'below', 'left', 'right'].includes(String(input.placement)) ||
    typeof input.eventDurationMs !== 'number' ||
    !Number.isInteger(input.eventDurationMs) ||
    input.eventDurationMs < 500 ||
    input.eventDurationMs > 30000
  ) {
    throw invalid(
      'Invalid boss presentation: use a supported placement and duration from 500 to 30000 ms.',
    );
  }
  return {
    visible: input.visible,
    eventOnly: input.eventOnly,
    placement: input.placement as 'above' | 'below' | 'left' | 'right',
    eventDurationMs: input.eventDurationMs,
  };
}

function optionalAsset(
  value: unknown,
  pattern: RegExp,
  path: string,
  key: string = 'idle',
): Record<string, string> {
  if (value === undefined || value === null || value === '') return {};
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw invalid(`${path} must be an uploaded media URL.`);
  }
  return { [key]: value };
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid(`${path} must be a JSON object.`);
  }
  return value as Record<string, unknown>;
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    code: 'invalid_boss_appearance',
    message,
  });
}
