import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  streamerPageRevisions,
  streamerPageSettings,
  streamers,
  type StoredStreamerPageDocument,
} from './schema.js';

export class StreamerPageDraftConflictError extends Error {
  public constructor(public readonly currentRevision: number) {
    super('Streamer page draft revision does not match the expected revision.');
    this.name = 'StreamerPageDraftConflictError';
  }
}

export class StreamerPageNotFoundError extends Error {
  public constructor() {
    super('The public streamer page was not found.');
    this.name = 'StreamerPageNotFoundError';
  }
}

export type StreamerPageRevisionView = Readonly<{
  streamerId: string;
  revision: number;
  state: string;
  document: StoredStreamerPageDocument;
  sourceRevision: number | null;
  publishedAt: string | null;
  createdAt: string;
}>;

export type StreamerPageSettingsView = Readonly<{
  streamerId: string;
  publicSlug: string;
  draftRevision: number;
  publishedRevision: number | null;
  version: bigint;
  draft: StreamerPageRevisionView;
  published?: StreamerPageRevisionView;
}>;

export type PublicStreamerPageView = Readonly<{
  streamerId: string;
  publicSlug: string;
  displayName: string;
  twitchLogin: string | null;
  twitchDisplayName: string | null;
  twitchAvatarUrl: string | null;
  revision: number;
  document: StoredStreamerPageDocument;
  publishedAt: string;
}>;

export class StreamerPageStore {
  public constructor(private readonly db: Database) {}

  public async getOrCreate(
    streamerId: string,
    now: string,
  ): Promise<StreamerPageSettingsView> {
    await this.ensure(streamerId, now);
    const result = await this.read(streamerId);
    if (result === undefined) throw new Error('Streamer page was not created.');
    return result;
  }

  public async updateDraft(input: {
    streamerId: string;
    expectedDraftRevision: number;
    document: StoredStreamerPageDocument;
    updatedAt: string;
  }): Promise<StreamerPageRevisionView> {
    validateStreamerPageDocument(input.document);
    await this.ensure(input.streamerId, input.updatedAt);
    return this.db.transaction(async (transaction) => {
      const [settings] = await transaction
        .select()
        .from(streamerPageSettings)
        .where(eq(streamerPageSettings.streamerId, input.streamerId))
        .for('update');
      if (settings === undefined) throw new Error('Streamer page is missing.');
      if (settings.draftRevision !== input.expectedDraftRevision) {
        throw new StreamerPageDraftConflictError(settings.draftRevision);
      }
      const revision = nextRevision(settings);
      const [created] = await transaction
        .insert(streamerPageRevisions)
        .values({
          streamerId: input.streamerId,
          revision,
          state: 'draft',
          document: input.document,
          sourceRevision: settings.draftRevision,
          createdAt: input.updatedAt,
        })
        .returning();
      await transaction
        .update(streamerPageSettings)
        .set({
          draftRevision: revision,
          version: sql`${streamerPageSettings.version} + 1`,
          updatedAt: input.updatedAt,
        })
        .where(eq(streamerPageSettings.streamerId, input.streamerId));
      if (created === undefined) throw new Error('Draft was not created.');
      return mapRevision(created);
    });
  }

  public async publish(input: {
    streamerId: string;
    publishedAt: string;
  }): Promise<StreamerPageRevisionView> {
    await this.ensure(input.streamerId, input.publishedAt);
    return this.db.transaction(async (transaction) => {
      const [settings] = await transaction
        .select()
        .from(streamerPageSettings)
        .where(eq(streamerPageSettings.streamerId, input.streamerId))
        .for('update');
      if (settings === undefined) throw new Error('Streamer page is missing.');
      const [draft] = await transaction
        .select()
        .from(streamerPageRevisions)
        .where(
          and(
            eq(streamerPageRevisions.streamerId, input.streamerId),
            eq(streamerPageRevisions.revision, settings.draftRevision),
          ),
        );
      if (draft === undefined)
        throw new Error('Streamer page draft is missing.');
      const revision = nextRevision(settings);
      const [created] = await transaction
        .insert(streamerPageRevisions)
        .values({
          streamerId: input.streamerId,
          revision,
          state: 'published',
          document: draft.document,
          sourceRevision: draft.revision,
          publishedAt: input.publishedAt,
          createdAt: input.publishedAt,
        })
        .returning();
      await transaction
        .update(streamerPageSettings)
        .set({
          publishedRevision: revision,
          version: sql`${streamerPageSettings.version} + 1`,
          updatedAt: input.publishedAt,
        })
        .where(eq(streamerPageSettings.streamerId, input.streamerId));
      if (created === undefined)
        throw new Error('Published page was not created.');
      return mapRevision(created);
    });
  }

  public async listRevisions(
    streamerId: string,
  ): Promise<readonly StreamerPageRevisionView[]> {
    await this.ensure(streamerId, new Date().toISOString());
    const rows = await this.db
      .select()
      .from(streamerPageRevisions)
      .where(eq(streamerPageRevisions.streamerId, streamerId))
      .orderBy(desc(streamerPageRevisions.revision));
    return rows.map(mapRevision);
  }

  public async getPublishedBySlug(
    publicSlug: string,
  ): Promise<PublicStreamerPageView | undefined> {
    const [row] = await this.db
      .select({
        streamerId: streamers.id,
        publicSlug: streamers.publicSlug,
        displayName: streamers.displayName,
        twitchLogin: streamers.twitchLogin,
        twitchDisplayName: streamers.twitchDisplayName,
        twitchAvatarUrl: streamers.twitchAvatarUrl,
        publishedRevision: streamerPageSettings.publishedRevision,
      })
      .from(streamers)
      .innerJoin(
        streamerPageSettings,
        eq(streamerPageSettings.streamerId, streamers.id),
      )
      .where(
        and(
          sql`lower(${streamers.publicSlug}) = lower(${publicSlug.trim()})`,
          eq(streamers.accountStatus, 'active'),
        ),
      );
    if (row?.publishedRevision === null || row === undefined) return undefined;
    const [revision] = await this.db
      .select()
      .from(streamerPageRevisions)
      .where(
        and(
          eq(streamerPageRevisions.streamerId, row.streamerId),
          eq(streamerPageRevisions.revision, row.publishedRevision),
          eq(streamerPageRevisions.state, 'published'),
        ),
      );
    if (
      revision === undefined ||
      revision.publishedAt === null ||
      !revision.document.visibility.public
    ) {
      return undefined;
    }
    validateStreamerPageDocument(revision.document);
    return {
      streamerId: row.streamerId,
      publicSlug: row.publicSlug,
      displayName: row.displayName,
      twitchLogin: row.twitchLogin,
      twitchDisplayName: row.twitchDisplayName,
      twitchAvatarUrl: row.twitchAvatarUrl,
      revision: revision.revision,
      document: revision.document,
      publishedAt: revision.publishedAt,
    };
  }

  private async ensure(streamerId: string, now: string): Promise<void> {
    await this.db.transaction(async (transaction) => {
      const [streamer] = await transaction
        .select({
          id: streamers.id,
          displayName: streamers.displayName,
          twitchDisplayName: streamers.twitchDisplayName,
          defaultCurrency: streamers.defaultCurrency,
        })
        .from(streamers)
        .where(eq(streamers.id, streamerId))
        .for('key share');
      if (streamer === undefined) throw new Error('Streamer was not found.');
      const [created] = await transaction
        .insert(streamerPageSettings)
        .values({ streamerId, createdAt: now, updatedAt: now })
        .onConflictDoNothing({ target: streamerPageSettings.streamerId })
        .returning({ streamerId: streamerPageSettings.streamerId });
      if (created === undefined) return;
      await transaction.insert(streamerPageRevisions).values({
        streamerId,
        revision: 1,
        state: 'draft',
        document: defaultStreamerPageDocument({
          displayName:
            streamer.displayName || streamer.twitchDisplayName || 'Стример',
          currency: streamer.defaultCurrency,
        }),
        createdAt: now,
      });
    });
  }

  private async read(
    streamerId: string,
  ): Promise<StreamerPageSettingsView | undefined> {
    const [settings] = await this.db
      .select({
        streamerId: streamerPageSettings.streamerId,
        publicSlug: streamers.publicSlug,
        draftRevision: streamerPageSettings.draftRevision,
        publishedRevision: streamerPageSettings.publishedRevision,
        version: streamerPageSettings.version,
      })
      .from(streamerPageSettings)
      .innerJoin(streamers, eq(streamers.id, streamerPageSettings.streamerId))
      .where(eq(streamerPageSettings.streamerId, streamerId));
    if (settings === undefined) return undefined;
    const revisions = await this.db
      .select()
      .from(streamerPageRevisions)
      .where(
        and(
          eq(streamerPageRevisions.streamerId, streamerId),
          sql`${streamerPageRevisions.revision} in (${settings.draftRevision}, ${settings.publishedRevision ?? -1})`,
        ),
      );
    const draft = revisions.find(
      (revision) => revision.revision === settings.draftRevision,
    );
    if (draft === undefined) throw new Error('Streamer page draft is missing.');
    const published = revisions.find(
      (revision) => revision.revision === settings.publishedRevision,
    );
    return {
      ...settings,
      draft: mapRevision(draft),
      ...(published === undefined ? {} : { published: mapRevision(published) }),
    };
  }
}

export function defaultStreamerPageDocument(input: {
  displayName: string;
  currency: string;
}): StoredStreamerPageDocument {
  const defaultCurrency = input.currency.trim().toUpperCase();
  return {
    schemaVersion: 1,
    branding: {
      title: `${input.displayName} — Boss Battle`,
      description: 'Нанеси урон боссу и попади в историю этого рейда.',
      theme: 'inferno',
      pageName: input.displayName,
      showAvatar: true,
      backgroundMode: 'cover',
      backgroundColor: '#050607',
      buttonBackgroundColor: '#ff4b32',
      buttonTextColor: '#ffffff',
      buttonLabel: 'НАНЕСТИ УРОН',
      formText: 'Поддержи стримера и помоги чату победить текущего босса.',
    },
    donations: {
      headline: 'Ударить босса донатом',
      description: 'Выбери сумму — точный урон появится до перехода к оплате.',
      enabledCurrencies: [defaultCurrency],
      minimumAmountMinorByCurrency: { [defaultCurrency]: '10000' },
      presetAmountsMinorByCurrency: {
        [defaultCurrency]: ['10000', '30000', '50000', '100000'],
      },
      allowCustomAmount: true,
    },
    socialLinks: {},
    visibility: {
      public: true,
      showLeaderboard: true,
      showRecentHits: true,
    },
    legal: {
      disclosure:
        'Донат поддерживает стримера и наносит урон виртуальному боссу. Twitch Channel Points не продаются за деньги.',
      consentLabel: 'Я принимаю условия оплаты и обработки сообщения.',
    },
  };
}

export function validateStreamerPageDocument(
  document: unknown,
): asserts document is StoredStreamerPageDocument {
  const root = object(document, 'document');
  if (root.schemaVersion !== 1) throw invalid('schemaVersion must be 1.');
  const branding = object(root.branding, 'branding');
  text(branding.title, 'branding.title', 1, 100);
  text(branding.description, 'branding.description', 0, 500);
  if (!['inferno', 'void', 'toxic'].includes(String(branding.theme))) {
    throw invalid('branding.theme is not supported.');
  }
  optionalText(branding.pageName, 'branding.pageName', 1, 64);
  optionalBoolean(branding.showAvatar, 'branding.showAvatar');
  optionalAssetUrl(branding.avatarUrl, 'branding.avatarUrl');
  optionalAssetUrl(branding.backgroundImageUrl, 'branding.backgroundImageUrl');
  optionalAssetUrl(branding.formImageUrl, 'branding.formImageUrl');
  if (
    branding.backgroundMode !== undefined &&
    branding.backgroundMode !== 'cover' &&
    branding.backgroundMode !== 'tile'
  ) {
    throw invalid('branding.backgroundMode is not supported.');
  }
  optionalColor(branding.backgroundColor, 'branding.backgroundColor');
  optionalColor(
    branding.buttonBackgroundColor,
    'branding.buttonBackgroundColor',
  );
  optionalColor(branding.buttonTextColor, 'branding.buttonTextColor');
  optionalText(branding.buttonLabel, 'branding.buttonLabel', 0, 48);
  optionalText(branding.formText, 'branding.formText', 0, 2_000);

  const donations = object(root.donations, 'donations');
  text(donations.headline, 'donations.headline', 1, 100);
  text(donations.description, 'donations.description', 0, 500);
  boolean(donations.allowCustomAmount, 'donations.allowCustomAmount');
  if (
    !Array.isArray(donations.enabledCurrencies) ||
    donations.enabledCurrencies.length < 1 ||
    donations.enabledCurrencies.length > 5
  ) {
    throw invalid('donations.enabledCurrencies must contain 1-5 currencies.');
  }
  const currencies = donations.enabledCurrencies.map((value, index) =>
    currency(value, `donations.enabledCurrencies[${index}]`),
  );
  if (new Set(currencies).size !== currencies.length) {
    throw invalid('donations.enabledCurrencies must be unique.');
  }
  const minimums = object(
    donations.minimumAmountMinorByCurrency,
    'donations.minimumAmountMinorByCurrency',
  );
  const presets = object(
    donations.presetAmountsMinorByCurrency,
    'donations.presetAmountsMinorByCurrency',
  );
  for (const code of currencies) {
    const minimum = positiveDecimal(
      minimums[code],
      `donations.minimumAmountMinorByCurrency.${code}`,
    );
    const values = presets[code];
    if (!Array.isArray(values) || values.length < 1 || values.length > 8) {
      throw invalid(`donations presets for ${code} must contain 1-8 amounts.`);
    }
    const normalized = values.map((value, index) =>
      positiveDecimal(
        value,
        `donations.presetAmountsMinorByCurrency.${code}[${index}]`,
      ),
    );
    if (new Set(normalized.map(String)).size !== normalized.length) {
      throw invalid(`donations presets for ${code} must be unique.`);
    }
    if (normalized.some((value) => value < minimum)) {
      throw invalid(`donations presets for ${code} must meet the minimum.`);
    }
  }

  const social = object(root.socialLinks, 'socialLinks');
  optionalUrl(social.twitch, 'socialLinks.twitch');
  optionalUrl(social.telegram, 'socialLinks.telegram');
  optionalUrl(social.youtube, 'socialLinks.youtube');
  optionalUrl(social.vk, 'socialLinks.vk');
  optionalUrl(social.vkVideo, 'socialLinks.vkVideo');
  optionalUrl(social.discord, 'socialLinks.discord');

  const visibility = object(root.visibility, 'visibility');
  boolean(visibility.public, 'visibility.public');
  boolean(visibility.showLeaderboard, 'visibility.showLeaderboard');
  boolean(visibility.showRecentHits, 'visibility.showRecentHits');

  const legal = object(root.legal, 'legal');
  text(legal.disclosure, 'legal.disclosure', 1, 1_000);
  text(legal.consentLabel, 'legal.consentLabel', 1, 300);
}

function nextRevision(settings: {
  draftRevision: number;
  publishedRevision: number | null;
}): number {
  return Math.max(settings.draftRevision, settings.publishedRevision ?? 0) + 1;
}

function mapRevision(
  row: typeof streamerPageRevisions.$inferSelect,
): StreamerPageRevisionView {
  return {
    streamerId: row.streamerId,
    revision: row.revision,
    state: row.state,
    document: row.document,
    sourceRevision: row.sourceRevision,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
  };
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw invalid(`${path} must be an object.`);
  }
  return Object.fromEntries(Object.entries(value));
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
    value.trim().length > maximum
  ) {
    throw invalid(`${path} must contain ${minimum}-${maximum} characters.`);
  }
  return value;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw invalid(`${path} must be a boolean.`);
  return value;
}

function optionalBoolean(value: unknown, path: string): void {
  if (value !== undefined) boolean(value, path);
}

function optionalText(
  value: unknown,
  path: string,
  minimum: number,
  maximum: number,
): void {
  if (value !== undefined) text(value, path, minimum, maximum);
}

function optionalColor(value: unknown, path: string): void {
  if (value === undefined) return;
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw invalid(`${path} must be a six-digit hex color.`);
  }
}

function optionalAssetUrl(value: unknown, path: string): void {
  if (value === undefined) return;
  if (typeof value !== 'string' || value.length > 1_000) {
    throw invalid(`${path} must be an asset URL with at most 1000 characters.`);
  }
  if (value.startsWith('/api/v1/public/media/')) return;
  optionalUrl(value, path);
}

function currency(value: unknown, path: string): string {
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) {
    throw invalid(`${path} must be an uppercase ISO currency code.`);
  }
  return value;
}

function positiveDecimal(value: unknown, path: string): bigint {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw invalid(`${path} must be a positive decimal string.`);
  }
  return BigInt(value);
}

function optionalUrl(value: unknown, path: string): void {
  if (value === undefined) return;
  if (typeof value !== 'string' || value.length > 500) {
    throw invalid(`${path} must be a URL with at most 500 characters.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw invalid(`${path} must be a valid URL.`);
  }
  if (parsed.protocol !== 'https:') throw invalid(`${path} must use HTTPS.`);
}

function invalid(message: string): TypeError {
  return new TypeError(`Streamer page document is invalid: ${message}`);
}
