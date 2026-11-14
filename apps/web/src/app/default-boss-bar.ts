import type { BossBarDocument } from './boss-bar-renderer';

export function createDefaultBossBarDocument(
  accentColor?: string,
): BossBarDocument {
  const document = createBossBarPreset('classic');
  if (!accentColor || !/^#[0-9a-f]{6}$/i.test(accentColor)) return document;
  return {
    ...document,
    layers: document.layers.map((layer) =>
      layer.type === 'fill' ? { ...layer, color: accentColor } : layer,
    ),
  };
}

export function createBossBarPreset(
  preset: 'classic' | 'void' | 'mint',
): BossBarDocument {
  const document = structuredClone(defaultBossBarDocument);
  const color = { classic: '#dc2626', void: '#985bff', mint: '#35d998' }[
    preset
  ];
  return {
    ...document,
    layers: document.layers.map((layer) =>
      layer.type === 'fill' ? { ...layer, color } : layer,
    ),
  };
}

export const defaultBossBarDocument: BossBarDocument = {
  mode: 'simple',
  canvas: { aspectRatio: '16:9', safeArea: 0.05 },
  layers: [
    {
      id: 'name',
      type: 'nameText',
      x: 15,
      y: 28,
      width: 62,
      height: 8,
      fontSize: 42,
      color: '#fff7ed',
      zIndex: 20,
    },
    {
      id: 'level',
      type: 'levelText',
      x: 77,
      y: 29,
      width: 10,
      height: 7,
      fontSize: 22,
      zIndex: 20,
    },
    {
      id: 'track',
      type: 'track',
      x: 10,
      y: 40,
      width: 80,
      height: 9,
      zIndex: 1,
    },
    {
      id: 'fill',
      type: 'fill',
      x: 10.35,
      y: 40.6,
      width: 79.3,
      height: 7.8,
      color: '#dc2626',
      zIndex: 2,
    },
    {
      id: 'dividers',
      type: 'dividers',
      x: 10.35,
      y: 40.6,
      width: 79.3,
      height: 7.8,
      count: 10,
      zIndex: 3,
    },
    {
      id: 'hp',
      type: 'hpText',
      x: 25,
      y: 51,
      width: 50,
      height: 6,
      fontSize: 23,
      zIndex: 20,
    },
  ],
  animations: { hit: {}, criticalHit: {}, heal: {}, death: {} },
  accessibility: {
    highContrast: false,
    reducedMotionFallback: false,
  },
};
