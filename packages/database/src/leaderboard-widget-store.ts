import { and, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  leaderboardWidgetSettings,
  type StoredLeaderboardWidget,
  type StoredLeaderboardWidgetDocument,
} from './schema.js';

export class LeaderboardWidgetConflictError extends Error {
  public constructor(public readonly currentVersion: bigint) {
    super('Leaderboard widget version does not match the current version.');
    this.name = 'LeaderboardWidgetConflictError';
  }
}

export class LeaderboardWidgetValidationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'LeaderboardWidgetValidationError';
  }
}

export type LeaderboardWidgetSettingsView = Readonly<{
  streamerId: string;
  document: StoredLeaderboardWidgetDocument;
  version: bigint;
  createdAt: string;
  updatedAt: string;
}>;

export class LeaderboardWidgetStore {
  public constructor(private readonly db: Database) {}

  public async getOrCreate(
    streamerId: string,
    now: string,
  ): Promise<LeaderboardWidgetSettingsView> {
    await this.db
      .insert(leaderboardWidgetSettings)
      .values({
        streamerId,
        document: defaultLeaderboardWidgetDocument(),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    const [row] = await this.db
      .select()
      .from(leaderboardWidgetSettings)
      .where(eq(leaderboardWidgetSettings.streamerId, streamerId));
    if (row === undefined) throw new Error('Leaderboard widget is missing.');
    return row;
  }

  public async update(input: {
    streamerId: string;
    expectedVersion: bigint;
    document: StoredLeaderboardWidgetDocument;
    updatedAt: string;
  }): Promise<LeaderboardWidgetSettingsView> {
    validateLeaderboardWidgetDocument(input.document);
    await this.getOrCreate(input.streamerId, input.updatedAt);
    const [updated] = await this.db
      .update(leaderboardWidgetSettings)
      .set({
        document: input.document,
        version: sql`${leaderboardWidgetSettings.version} + 1`,
        updatedAt: input.updatedAt,
      })
      .where(
        and(
          eq(leaderboardWidgetSettings.streamerId, input.streamerId),
          eq(leaderboardWidgetSettings.version, input.expectedVersion),
        ),
      )
      .returning();
    if (updated !== undefined) return updated;
    const current = await this.getOrCreate(input.streamerId, input.updatedAt);
    throw new LeaderboardWidgetConflictError(current.version);
  }
}

export function defaultLeaderboardWidgetDocument(): StoredLeaderboardWidgetDocument {
  const style: StoredLeaderboardWidget['style'] = {
    backgroundColor: '#09090b',
    backgroundOpacity: 90,
    borderColor: '#fbbf24',
    titleColor: '#fbbf24',
    playerColor: '#f8fafc',
    damageColor: '#fca5a5',
    accentColor: '#fbbf24',
    font: 'vcr',
    titleSize: 30,
    rowSize: 26,
    rowGap: 4,
  };
  return {
    schemaVersion: 1,
    widgets: [
      {
        id: 'weekly',
        name: 'НЕДЕЛЬНЫЙ ТОП',
        period: '7-days',
        limit: 5,
        style,
      },
      {
        id: 'lifetime',
        name: 'ТОП ЗА ВСЁ ВРЕМЯ',
        period: 'all-time',
        limit: 10,
        style,
      },
    ],
  };
}

export function validateLeaderboardWidgetDocument(
  value: unknown,
): asserts value is StoredLeaderboardWidgetDocument {
  if (!record(value) || value.schemaVersion !== 1) {
    throw new LeaderboardWidgetValidationError('schemaVersion must be 1.');
  }
  if (
    !Array.isArray(value.widgets) ||
    value.widgets.length < 1 ||
    value.widgets.length > 12
  ) {
    throw new LeaderboardWidgetValidationError(
      'widgets must contain from 1 to 12 entries.',
    );
  }
  const ids = new Set<string>();
  for (const widget of value.widgets) {
    if (!record(widget)) throw invalid('Each widget must be an object.');
    if (
      typeof widget.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(widget.id)
    ) {
      throw invalid('widget.id must contain 1 to 64 URL-safe characters.');
    }
    if (ids.has(widget.id)) throw invalid('widget.id must be unique.');
    ids.add(widget.id);
    if (
      typeof widget.name !== 'string' ||
      widget.name.trim().length < 1 ||
      widget.name.length > 40
    ) {
      throw invalid('widget.name must contain 1 to 40 characters.');
    }
    if (
      !['current-boss', '7-days', 'all-time'].includes(String(widget.period))
    ) {
      throw invalid('widget.period is invalid.');
    }
    integer(widget.limit, 'widget.limit', 1, 25);
    if (widget.display !== undefined) {
      if (
        !record(widget.display) ||
        typeof widget.display.mode !== 'string' ||
        !['list', 'slider', 'ticker', 'credits'].includes(widget.display.mode)
      )
        throw invalid('widget.display.mode is invalid.');
      integer(
        widget.display.durationSeconds,
        'widget.display.durationSeconds',
        2,
        120,
      );
    }
    if (!record(widget.style)) throw invalid('widget.style must be an object.');
    const style = widget.style;
    for (const key of [
      'backgroundColor',
      'borderColor',
      'titleColor',
      'playerColor',
      'damageColor',
      'accentColor',
    ]) {
      if (
        typeof style[key] !== 'string' ||
        !/^#[0-9a-fA-F]{6}$/.test(style[key])
      ) {
        throw invalid(`widget.style.${key} must be a hex color.`);
      }
    }
    integer(style.backgroundOpacity, 'widget.style.backgroundOpacity', 0, 100);
    integer(style.titleSize, 'widget.style.titleSize', 12, 80);
    if (style.showTitle !== undefined && typeof style.showTitle !== 'boolean') {
      throw invalid('widget.style.showTitle must be boolean.');
    }
    integer(style.rowSize, 'widget.style.rowSize', 12, 60);
    integer(style.rowGap, 'widget.style.rowGap', 0, 40);
    for (const field of ['textStrokeColor', 'textShadowColor']) {
      if (style[field] !== undefined &&
          (typeof style[field] !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(style[field]))) {
        throw invalid(`widget.style.${field} must be a hex color.`);
      }
    }
    if (style.textStrokeWidth !== undefined)
      integer(style.textStrokeWidth, 'widget.style.textStrokeWidth', 0, 12);
    if (style.textShadowBlur !== undefined)
      integer(style.textShadowBlur, 'widget.style.textShadowBlur', 0, 40);
    if (style.font !== 'vcr' && style.font !== 'system') {
      throw invalid('widget.style.font is invalid.');
    }
    if (
      style.backgroundImageUrl !== undefined &&
      (typeof style.backgroundImageUrl !== 'string' ||
        !isImageAssetUrl(style.backgroundImageUrl))
    ) {
      throw invalid(
        'widget.style.backgroundImageUrl must be an uploaded image.',
      );
    }
    validateLayers(widget.layers);
  }
}

function validateLayers(value: unknown): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > 12) {
    throw invalid('widget.layers must contain at most 12 entries.');
  }
  const ids = new Set<string>();
  for (const layer of value) {
    if (!record(layer)) throw invalid('Each widget layer must be an object.');
    if (
      typeof layer.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(layer.id)
    ) {
      throw invalid('widget.layer.id must be URL-safe.');
    }
    if (ids.has(layer.id)) throw invalid('widget.layer.id must be unique.');
    ids.add(layer.id);
    if (
      typeof layer.name !== 'string' ||
      layer.name.trim().length < 1 ||
      layer.name.length > 40
    ) {
      throw invalid('widget.layer.name must contain 1 to 40 characters.');
    }
    if (layer.kind !== 'image' && layer.kind !== 'text') {
      throw invalid('widget.layer.kind is invalid.');
    }
    if (typeof layer.visible !== 'boolean')
      throw invalid('widget.layer.visible must be boolean.');
    if (layer.placement !== 'behind' && layer.placement !== 'front') {
      throw invalid('widget.layer.placement is invalid.');
    }
    integer(layer.x, 'widget.layer.x', 0, 100);
    integer(layer.y, 'widget.layer.y', 0, 100);
    integer(layer.width, 'widget.layer.width', 1, 100);
    integer(layer.height, 'widget.layer.height', 1, 100);
    integer(layer.opacity, 'widget.layer.opacity', 0, 100);
    integer(layer.rotation, 'widget.layer.rotation', -180, 180);
    if (layer.kind === 'image') {
      if (
        layer.imageUrl !== undefined &&
        (typeof layer.imageUrl !== 'string' || !isImageAssetUrl(layer.imageUrl))
      ) {
        throw invalid('widget.layer.imageUrl must be an uploaded image.');
      }
      if (
        layer.objectFit !== undefined &&
        layer.objectFit !== 'cover' &&
        layer.objectFit !== 'contain'
      ) {
        throw invalid('widget.layer.objectFit is invalid.');
      }
    } else {
      if (typeof layer.text !== 'string' || layer.text.length > 200) {
        throw invalid('widget.layer.text must contain at most 200 characters.');
      }
      if (
        typeof layer.color !== 'string' ||
        !/^#[0-9a-fA-F]{6}$/.test(layer.color)
      ) {
        throw invalid('widget.layer.color must be a hex color.');
      }
      integer(layer.fontSize, 'widget.layer.fontSize', 12, 160);
      if (
        layer.align !== 'left' &&
        layer.align !== 'center' &&
        layer.align !== 'right'
      ) {
        throw invalid('widget.layer.align is invalid.');
      }
    }
  }
}

function isImageAssetUrl(value: string): boolean {
  return /^\/api\/v1\/public\/media\/[0-9a-fA-F-]{36}\.(png|jpe?g|webp|gif)$/.test(
    value,
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function integer(value: unknown, name: string, min: number, max: number): void {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < min ||
    Number(value) > max
  ) {
    throw invalid(`${name} must be an integer from ${min} to ${max}.`);
  }
}

function invalid(message: string): LeaderboardWidgetValidationError {
  return new LeaderboardWidgetValidationError(message);
}
