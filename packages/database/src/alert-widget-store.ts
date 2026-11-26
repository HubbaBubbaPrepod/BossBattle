import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  alertSources,
  alertWidgetSettings,
  outboxEvents,
  type AlertSource,
  type StoredAlertTextStyle,
  type StoredAlertWidgetDocument,
} from './schema.js';

export class AlertWidgetConflictError extends Error {
  public constructor(public readonly currentVersion: bigint) {
    super('Alert widget version does not match the current version.');
    this.name = 'AlertWidgetConflictError';
  }
}

export type AlertWidgetSettingsView = Readonly<{
  streamerId: string;
  document: StoredAlertWidgetDocument;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}>;

export class AlertWidgetStore {
  public constructor(private readonly db: Database) {}

  public async getOrCreate(
    streamerId: string,
    now: string,
  ): Promise<AlertWidgetSettingsView> {
    await this.db
      .insert(alertWidgetSettings)
      .values({
        streamerId,
        document: defaultAlertWidgetDocument(),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    const [settings] = await this.db
      .select()
      .from(alertWidgetSettings)
      .where(eq(alertWidgetSettings.streamerId, streamerId));
    if (settings === undefined) throw new Error('Alert widget is missing.');
    return settings;
  }

  public async update(input: {
    streamerId: string;
    expectedVersion: bigint;
    document: StoredAlertWidgetDocument;
    updatedAt: string;
    notificationEventId?: string;
  }): Promise<AlertWidgetSettingsView> {
    validateAlertWidgetDocument(input.document);
    await this.getOrCreate(input.streamerId, input.updatedAt);
    const updated = await this.db.transaction(async (tx) => {
      const [saved] = await tx
        .update(alertWidgetSettings)
        .set({
          document: input.document,
          version: sql`${alertWidgetSettings.version} + 1`,
          updatedAt: input.updatedAt,
        })
        .where(
          and(
            eq(alertWidgetSettings.streamerId, input.streamerId),
            eq(alertWidgetSettings.version, input.expectedVersion),
          ),
        )
        .returning();
      if (saved === undefined) return undefined;
      await tx.insert(outboxEvents).values({
        id: input.notificationEventId ?? randomUUID(),
        streamerId: saved.streamerId,
        aggregateType: 'alert-widget',
        aggregateId: saved.streamerId,
        aggregateVersion: saved.version,
        eventType: 'overlay.settings.updated.v1',
        schemaVersion: 1,
        payload: { kind: 'alerts', version: saved.version.toString() },
        createdAt: input.updatedAt,
      });
      return saved;
    });
    if (updated !== undefined) return updated;
    const current = await this.getOrCreate(input.streamerId, input.updatedAt);
    throw new AlertWidgetConflictError(current.version);
  }
}

export function defaultAlertWidgetDocument(): StoredAlertWidgetDocument {
  const style = (
    size: number,
    textColor: string,
    uppercase: boolean,
  ): StoredAlertTextStyle => ({
    visible: true,
    font: 'vcr',
    size,
    color: textColor,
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
    name: style(48, '#fff7e8', false),
    message: style(26, '#ff4b32', true),
    damage: style(34, '#f5f0e7', true),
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

export function validateAlertWidgetDocument(
  document: unknown,
): asserts document is StoredAlertWidgetDocument {
  const root = object(document, 'document');
  if (root.schemaVersion !== 1) throw invalid('schemaVersion must be 1.');
  const canvas = object(root.canvas, 'canvas');
  oneOf(canvas.position, 'canvas.position', [
    'top-left',
    'top-center',
    'top-right',
    'center',
  ]);
  integer(canvas.padding, 'canvas.padding', 0, 180);

  const card = object(root.card, 'card');
  oneOf(card.layout, 'card.layout', [
    'image-top',
    'image-bottom',
    'image-left',
    'image-right',
    'image-background',
    'horizontal',
    'stacked',
    'compact',
  ]);
  integer(card.width, 'card.width', 240, 1_200);
  integer(card.minHeight, 'card.minHeight', 48, 600);
  integer(card.padding, 'card.padding', 0, 80);
  integer(card.gap, 'card.gap', 0, 80);
  color(card.backgroundColor, 'card.backgroundColor');
  integer(card.backgroundOpacity, 'card.backgroundOpacity', 0, 100);
  optionalAssetUrl(card.backgroundImageUrl, 'card.backgroundImageUrl');
  oneOf(card.backgroundFit, 'card.backgroundFit', ['cover', 'contain', 'tile']);
  color(card.borderColor, 'card.borderColor');
  integer(card.borderWidth, 'card.borderWidth', 0, 20);
  integer(card.borderRadius, 'card.borderRadius', 0, 120);
  color(card.shadowColor, 'card.shadowColor');
  integer(card.shadowBlur, 'card.shadowBlur', 0, 100);

  const media = object(root.media, 'media');
  boolean(media.visible, 'media.visible');
  oneOf(media.mode, 'media.mode', ['source-icon', 'custom']);
  optionalAssetUrl(media.customImageUrl, 'media.customImageUrl');
  integer(media.size, 'media.size', 24, 400);
  integer(media.borderRadius, 'media.borderRadius', 0, 200);
  oneOf(media.objectFit, 'media.objectFit', ['cover', 'contain']);

  textStyle(root.name, 'name');
  textStyle(root.message, 'message');
  textStyle(root.damage, 'damage');
  validateCanvasLayers(root.layers);

  const motion = object(root.motion, 'motion');
  oneOf(motion.enter, 'motion.enter', [
    'pixel-drop',
    'slide',
    'zoom',
    'fade',
    'none',
  ]);
  oneOf(motion.exit, 'motion.exit', ['fade', 'slide-up', 'zoom', 'none']);
  integer(motion.durationMs, 'motion.durationMs', 0, 2_000);

  const playback = object(root.playback, 'playback');
  integer(playback.durationSeconds, 'playback.durationSeconds', 2, 30);
  integer(playback.maxQueue, 'playback.maxQueue', 1, 20);
  boolean(playback.soundEnabled, 'playback.soundEnabled');
  optionalAssetUrl(playback.soundUrl, 'playback.soundUrl');
  integer(playback.volume, 'playback.volume', 0, 100);

  if (root.titleTemplate !== undefined) {
    text(root.titleTemplate, 'titleTemplate', 1, 160);
  }
  if (root.speech !== undefined) {
    const speech = object(root.speech, 'speech');
    boolean(speech.enabled, 'speech.enabled');
    oneOf(speech.voice, 'speech.voice', ['random', 'female', 'male']);
    oneOf(speech.language, 'speech.language', ['ru-RU', 'en-US']);
    oneOf(speech.speed, 'speech.speed', ['slow', 'medium', 'fast']);
    oneOf(speech.scenario, 'speech.scenario', [
      'speech-then-sound',
      'sound-then-speech',
      'speech-only',
    ]);
    integer(speech.volume, 'speech.volume', 0, 100);
    integer(speech.minimumAmount, 'speech.minimumAmount', 0, 1_000_000);
    if (
      speech.minimumCurrency !== undefined &&
      (typeof speech.minimumCurrency !== 'string' ||
        !/^[A-Z]{3}$/.test(speech.minimumCurrency))
    ) {
      throw invalid(
        'speech.minimumCurrency must be a three-letter currency code.',
      );
    }
  }
  if (root.audioMessage !== undefined) {
    const audioMessage = object(root.audioMessage, 'audioMessage');
    boolean(audioMessage.enabled, 'audioMessage.enabled');
    oneOf(audioMessage.scenario, 'audioMessage.scenario', [
      'after-alert',
      'before-alert',
      'instead-of-alert',
    ]);
    integer(audioMessage.volume, 'audioMessage.volume', 0, 100);
  }

  const variants = object(root.variants, 'variants');
  for (const source of alertSources) validateVariant(variants[source], source);

  if (root.groups !== undefined) {
    if (
      !Array.isArray(root.groups) ||
      root.groups.length < 1 ||
      root.groups.length > 10
    ) {
      throw invalid('groups must contain 1 to 10 groups.');
    }
    const groupIds = new Set<string>();
    let variationCount = 0;
    for (const groupValue of root.groups) {
      const group = object(groupValue, 'groups[]');
      identifier(group.id, 'groups[].id');
      text(group.name, 'groups[].name', 1, 60);
      if (groupIds.has(group.id)) throw invalid('group ids must be unique.');
      groupIds.add(group.id);
      if (
        !Array.isArray(group.variations) ||
        group.variations.length < 1 ||
        group.variations.length > 20
      ) {
        throw invalid('each group must contain 1 to 20 variations.');
      }
      const variationIds = new Set<string>();
      for (const variationValue of group.variations) {
        const variation = object(variationValue, 'groups[].variations[]');
        identifier(variation.id, 'groups[].variations[].id');
        text(variation.name, 'groups[].variations[].name', 1, 80);
        oneOf(variation.source, 'groups[].variations[].source', alertSources);
        boolean(variation.enabled, 'groups[].variations[].enabled');
        integer(
          variation.minimumAmount,
          'groups[].variations[].minimumAmount',
          0,
          1_000_000,
        );
        if (
          variation.minimumCurrency !== undefined &&
          (typeof variation.minimumCurrency !== 'string' ||
            !/^(ANY|[A-Z]{3})$/.test(variation.minimumCurrency))
        ) {
          throw invalid(
            'groups[].variations[].minimumCurrency must be ANY or a three-letter currency code.',
          );
        }
        if (
          variation.minimumCurrency === 'ANY' &&
          typeof variation.minimumAmount === 'number' &&
          variation.minimumAmount > 0
        ) {
          throw invalid(
            'groups[].variations[].minimumCurrency ANY requires a zero minimumAmount.',
          );
        }
        if (variationIds.has(variation.id))
          throw invalid('variation ids must be unique within a group.');
        variationIds.add(variation.id);
        const variationDocument = object(
          variation.document,
          'groups[].variations[].document',
        );
        if ('groups' in variationDocument)
          throw invalid('variations cannot contain nested groups.');
        validateAlertWidgetDocument(variationDocument);
        variationCount += 1;
      }
    }
    if (variationCount > 60) throw invalid('too many alert variations.');
  }
}

function validateCanvasLayers(value: unknown): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > 16) {
    throw invalid('layers must contain at most 16 entries.');
  }
  const ids = new Set<string>();
  for (const entry of value) {
    const layer = object(entry, 'layers[]');
    identifier(layer.id, 'layers[].id');
    if (ids.has(layer.id)) throw invalid('layer ids must be unique.');
    ids.add(layer.id);
    text(layer.name, 'layers[].name', 1, 40);
    oneOf(layer.kind, 'layers[].kind', ['text', 'image']);
    boolean(layer.visible, 'layers[].visible');
    oneOf(layer.placement, 'layers[].placement', ['behind', 'front']);
    integer(layer.x, 'layers[].x', 0, 100);
    integer(layer.y, 'layers[].y', 0, 100);
    integer(layer.width, 'layers[].width', 1, 100);
    integer(layer.height, 'layers[].height', 1, 100);
    integer(layer.opacity, 'layers[].opacity', 0, 100);
    integer(layer.rotation, 'layers[].rotation', -180, 180);
    if (layer.kind === 'image') {
      optionalAssetUrl(layer.imageUrl, 'layers[].imageUrl');
      if (layer.objectFit !== undefined) {
        oneOf(layer.objectFit, 'layers[].objectFit', ['contain', 'cover']);
      }
    } else {
      text(layer.text, 'layers[].text', 1, 200);
      oneOf(layer.font, 'layers[].font', [
        'vcr',
        'bit-daylong',
        'rubik-glitch',
        'system',
      ]);
      integer(layer.fontSize, 'layers[].fontSize', 8, 160);
      color(layer.color, 'layers[].color');
      oneOf(layer.align, 'layers[].align', ['left', 'center', 'right']);
      color(layer.strokeColor, 'layers[].strokeColor');
      integer(layer.strokeWidth, 'layers[].strokeWidth', 0, 10);
      color(layer.shadowColor, 'layers[].shadowColor');
      integer(layer.shadowBlur, 'layers[].shadowBlur', 0, 80);
    }
  }
}

function variant(message: string) {
  return { enabled: true, message } as const;
}

function validateVariant(value: unknown, source: AlertSource): void {
  const item = object(value, `variants.${source}`);
  boolean(item.enabled, `variants.${source}.enabled`);
  text(item.message, `variants.${source}.message`, 1, 120);
  optionalAssetUrl(item.imageUrl, `variants.${source}.imageUrl`);
  optionalAssetUrl(item.soundUrl, `variants.${source}.soundUrl`);
}

function textStyle(value: unknown, path: string): void {
  const item = object(value, path);
  boolean(item.visible, `${path}.visible`);
  oneOf(item.font, `${path}.font`, [
    'vcr',
    'bit-daylong',
    'rubik-glitch',
    'system',
  ]);
  integer(item.size, `${path}.size`, 8, 160);
  color(item.color, `${path}.color`);
  boolean(item.uppercase, `${path}.uppercase`);
  oneOf(item.align, `${path}.align`, ['left', 'center', 'right']);
  color(item.strokeColor, `${path}.strokeColor`);
  integer(item.strokeWidth, `${path}.strokeWidth`, 0, 10);
  color(item.shadowColor, `${path}.shadowColor`);
  integer(item.shadowBlur, `${path}.shadowBlur`, 0, 80);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid(`${path} must be an object.`);
  }
  return Object.fromEntries(Object.entries(value));
}

function integer(
  value: unknown,
  path: string,
  minimum: number,
  maximum: number,
): number {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < minimum ||
    Number(value) > maximum
  ) {
    throw invalid(`${path} must be an integer from ${minimum} to ${maximum}.`);
  }
  return Number(value);
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw invalid(`${path} must be a boolean.`);
  return value;
}

function text(
  value: unknown,
  path: string,
  minimum: number,
  maximum: number,
): string {
  if (
    typeof value !== 'string' ||
    value.trim().length < minimum ||
    value.length > maximum
  ) {
    throw invalid(`${path} must contain ${minimum}-${maximum} characters.`);
  }
  return value;
}

function color(value: unknown, path: string): void {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw invalid(`${path} must be a hex color.`);
  }
}

function optionalAssetUrl(value: unknown, path: string): void {
  if (value === undefined) return;
  if (
    typeof value !== 'string' ||
    value.length > 2_000 ||
    (!value.startsWith('/api/v1/public/media/') && !/^https:\/\//.test(value))
  ) {
    throw invalid(`${path} must be an uploaded asset or HTTPS URL.`);
  }
}

function oneOf(value: unknown, path: string, values: readonly string[]): void {
  if (typeof value !== 'string' || !values.includes(value)) {
    throw invalid(`${path} is not supported.`);
  }
}

function identifier(value: unknown, path: string): asserts value is string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) {
    throw invalid(`${path} is not a valid identifier.`);
  }
}

function invalid(message: string): Error {
  const error = new Error(message);
  error.name = 'AlertWidgetValidationError';
  return error;
}
