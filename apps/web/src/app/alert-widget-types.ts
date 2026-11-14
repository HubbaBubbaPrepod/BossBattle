export const ALERT_SOURCES = [
  'donation',
  'channel_points',
  'follow',
  'subscription',
  'resubscription',
  'gift_subscription',
] as const;

export type AlertSource = (typeof ALERT_SOURCES)[number];
export type AlertFont = 'vcr' | 'bit-daylong' | 'rubik-glitch' | 'system';
export type AlertLayout =
  | 'image-top'
  | 'image-bottom'
  | 'image-left'
  | 'image-right'
  | 'image-background'
  | 'horizontal'
  | 'stacked'
  | 'compact';

export type AlertTextStyle = Readonly<{
  visible: boolean;
  font: AlertFont;
  size: number;
  color: string;
  uppercase: boolean;
  align: 'left' | 'center' | 'right';
  strokeColor: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
}>;

export type AlertCanvasLayer = Readonly<{
  id: string;
  name: string;
  kind: 'text' | 'image';
  visible: boolean;
  placement: 'behind' | 'front';
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  rotation: number;
  imageUrl?: string;
  objectFit?: 'contain' | 'cover';
  text?: string;
  font?: AlertFont;
  fontSize?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
  strokeColor?: string;
  strokeWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
}>;

export type AlertVariationDocument = Omit<AlertWidgetDocument, 'groups'>;

export type AlertVariation = Readonly<{
  id: string;
  name: string;
  source: AlertSource;
  enabled: boolean;
  minimumAmount: number;
  minimumCurrency?: string;
  document: AlertVariationDocument;
}>;

export type AlertGroup = Readonly<{
  id: string;
  name: string;
  variations: readonly AlertVariation[];
}>;

export type AlertWidgetDocument = Readonly<{
  schemaVersion: 1;
  canvas: Readonly<{
    position: 'top-left' | 'top-center' | 'top-right' | 'center';
    padding: number;
  }>;
  card: Readonly<{
    layout: AlertLayout;
    width: number;
    minHeight: number;
    padding: number;
    gap: number;
    backgroundColor: string;
    backgroundOpacity: number;
    backgroundImageUrl?: string;
    backgroundFit: 'cover' | 'contain' | 'tile';
    borderColor: string;
    borderWidth: number;
    borderRadius: number;
    shadowColor: string;
    shadowBlur: number;
  }>;
  media: Readonly<{
    visible: boolean;
    mode: 'source-icon' | 'custom';
    customImageUrl?: string;
    size: number;
    borderRadius: number;
    objectFit: 'cover' | 'contain';
  }>;
  name: AlertTextStyle;
  message: AlertTextStyle;
  damage: AlertTextStyle;
  layers?: readonly AlertCanvasLayer[];
  motion: Readonly<{
    enter: 'pixel-drop' | 'slide' | 'zoom' | 'fade' | 'none';
    exit: 'fade' | 'slide-up' | 'zoom' | 'none';
    durationMs: number;
  }>;
  playback: Readonly<{
    durationSeconds: number;
    maxQueue: number;
    soundEnabled: boolean;
    soundUrl?: string;
    volume: number;
  }>;
  titleTemplate?: string;
  speech?: Readonly<{
    enabled: boolean;
    voice: 'random' | 'female' | 'male';
    language: 'ru-RU' | 'en-US';
    speed: 'slow' | 'medium' | 'fast';
    scenario: 'speech-then-sound' | 'sound-then-speech' | 'speech-only';
    volume: number;
    minimumAmount: number;
    minimumCurrency?: string;
  }>;
  audioMessage?: Readonly<{
    enabled: boolean;
    scenario: 'after-alert' | 'before-alert' | 'instead-of-alert';
    volume: number;
  }>;
  variants: Readonly<
    Record<
      AlertSource,
      Readonly<{
        enabled: boolean;
        message: string;
        imageUrl?: string;
        soundUrl?: string;
      }>
    >
  >;
  groups?: readonly AlertGroup[];
}>;

export type AlertWidgetSettings = Readonly<{
  streamerId: string;
  document: AlertWidgetDocument;
  version: string;
  createdAt: string;
  updatedAt: string;
}>;

export function defaultAlertWidgetDocument(): AlertWidgetDocument {
  const text = (
    size: number,
    color: string,
    uppercase: boolean,
  ): AlertTextStyle => ({
    visible: true,
    font: 'vcr',
    size,
    color,
    uppercase,
    align: 'left',
    strokeColor: '#000000',
    strokeWidth: 1,
    shadowColor: '#000000',
    shadowBlur: 4,
  });
  return {
    schemaVersion: 1,
    canvas: { position: 'top-center', padding: 40 },
    card: {
      layout: 'image-top',
      width: 650,
      minHeight: 96,
      padding: 14,
      gap: 16,
      backgroundColor: '#050708',
      backgroundOpacity: 0,
      backgroundFit: 'cover',
      borderColor: '#696d75',
      borderWidth: 0,
      borderRadius: 0,
      shadowColor: '#000000',
      shadowBlur: 0,
    },
    media: {
      visible: true,
      mode: 'source-icon',
      size: 220,
      borderRadius: 0,
      objectFit: 'contain',
    },
    name: text(48, '#fff7e8', false),
    message: text(26, '#ff4b32', true),
    damage: text(34, '#f5f0e7', true),
    motion: { enter: 'pixel-drop', exit: 'fade', durationMs: 380 },
    playback: {
      durationSeconds: 5,
      maxQueue: 3,
      soundEnabled: false,
      volume: 70,
    },
    titleTemplate: '{username}, {amount}',
    speech: {
      enabled: false,
      voice: 'random',
      language: 'ru-RU',
      speed: 'medium',
      scenario: 'speech-then-sound',
      volume: 100,
      minimumAmount: 20,
      minimumCurrency: 'RUB',
    },
    audioMessage: {
      enabled: false,
      scenario: 'after-alert',
      volume: 50,
    },
    variants: {
      donation: variant('DONATION STRIKE'),
      channel_points: variant('CHANNEL POINTS ATTACK'),
      follow: variant('NEW FOLLOWER ATTACK'),
      subscription: variant('NEW SUBSCRIBER ATTACK'),
      resubscription: variant('RESUB ATTACK'),
      gift_subscription: variant('GIFT SUB ATTACK'),
    },
  };
}

export function alertPreset(
  preset: 'inferno' | 'void' | 'toxic' | 'minimal',
): AlertWidgetDocument {
  const base = defaultAlertWidgetDocument();
  if (preset === 'void') {
    return recolor(base, '#bd5cff', '#100719', '#8f53b5');
  }
  if (preset === 'toxic') {
    return recolor(base, '#91ff3e', '#071008', '#4f8d31');
  }
  if (preset === 'minimal') {
    return {
      ...base,
      card: {
        ...base.card,
        layout: 'compact',
        minHeight: 72,
        backgroundColor: '#000000',
        backgroundOpacity: 65,
        borderColor: '#ffffff',
        borderWidth: 1,
        borderRadius: 12,
        shadowBlur: 0,
      },
      media: { ...base.media, size: 48, borderRadius: 8 },
      name: { ...base.name, size: 21 },
      message: { ...base.message, size: 11, color: '#ffffff' },
      damage: { ...base.damage, size: 17 },
      motion: { enter: 'fade', exit: 'fade', durationMs: 260 },
    };
  }
  return base;
}

export function sourceLabel(source: AlertSource): string {
  if (source === 'donation') return 'ДОНАТ';
  if (source === 'channel_points') return 'CHANNEL POINTS';
  if (source === 'follow') return 'ФОЛЛОВ';
  if (source === 'gift_subscription') return 'ПОДАРОЧНАЯ ПОДПИСКА';
  if (source === 'resubscription') return 'ПОВТОРНАЯ ПОДПИСКА';
  return 'ПОДПИСКА';
}

export function sourceIconClass(source: AlertSource): string {
  if (source === 'donation') return 'hn-coins-solid';
  if (source === 'channel_points') return 'hn-coin-solid';
  if (source === 'follow') return 'hn-heart-solid';
  return 'hn-star-solid';
}

function variant(message: string) {
  return { enabled: true, message } as const;
}

function recolor(
  base: AlertWidgetDocument,
  accent: string,
  background: string,
  border: string,
): AlertWidgetDocument {
  return {
    ...base,
    card: {
      ...base.card,
      backgroundColor: background,
      borderColor: border,
    },
    message: { ...base.message, color: accent },
    damage: { ...base.damage, shadowColor: accent, shadowBlur: 12 },
  };
}
