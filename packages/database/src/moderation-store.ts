import { and, eq, sql } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  streamerModerationSettings,
  type StoredModerationFilters,
  type StoredBossContent,
  type StoredContentPolicy,
} from './schema.js';

export class ModerationConflictError extends Error {
  public constructor(public readonly currentVersion: bigint) {
    super('Moderation settings have changed. Reload before saving.');
  }
}

export function defaultModerationFilters(): StoredModerationFilters {
  return {
    schemaVersion: 1,
    profanityEnabled: false,
    removeLinks: false,
    replacementWords: [],
    blockedWords: [],
  };
}

export function parseModerationFilters(
  value: unknown,
): StoredModerationFilters {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('document must be an object.');
  const input = contentObject(value);
  if (
    input.schemaVersion !== 1 ||
    typeof input.profanityEnabled !== 'boolean' ||
    typeof input.removeLinks !== 'boolean'
  )
    throw new Error('Invalid filter switches or schemaVersion.');
  if (
    !Array.isArray(input.replacementWords) ||
    input.replacementWords.length > 200
  )
    throw new Error('At most 200 replacement words are allowed.');
  const words = input.replacementWords.map((word: unknown) => {
    if (typeof word !== 'string' || !word.trim() || word.trim().length > 80)
      throw new Error('Each replacement word must contain 1–80 characters.');
    return word.trim().normalize('NFKC');
  });
  const blocked = input.blockedWords === undefined ? [] : input.blockedWords;
  if (!Array.isArray(blocked) || blocked.length > 200)
    throw new Error('At most 200 blocked words are allowed.');
  const blockedWords = blocked.map((word: unknown) => {
    if (typeof word !== 'string' || !word.trim() || word.trim().length > 80)
      throw new Error('Each blocked word must contain 1–80 characters.');
    return word.trim().normalize('NFKC');
  });
  return {
    schemaVersion: 1,
    profanityEnabled: input.profanityEnabled,
    removeLinks: input.removeLinks,
    replacementWords: [...new Set(words)],
    blockedWords: [...new Set(blockedWords)],
    ...(input.contentPolicy === undefined
      ? {}
      : { contentPolicy: parseContentPolicy(input.contentPolicy) }),
  };
}

function contentObject(value: unknown): Record<string, unknown> {
  if (!isContentObject(value))
    throw new Error('Content settings must be an object.');
  return value;
}

function isContentObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function rating(value: unknown): StoredBossContent['rating'] {
  if (value === 'E' || value === 'T' || value === 'M' || value === 'A')
    return value;
  throw new Error('Content rating must be E, T, M or A.');
}

function topics(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > 50)
    throw new Error('At most 50 topics are allowed.');
  return [
    ...new Set(
      value.map((item: unknown) => {
        if (typeof item !== 'string' || !item.trim() || item.trim().length > 80)
          throw new Error('Topics must contain 1–80 characters.');
        return item.trim().normalize('NFKC').toLowerCase();
      }),
    ),
  ];
}

export function parseBossContent(value: unknown): StoredBossContent {
  const input = contentObject(value);
  if (
    typeof input.twitchSafe !== 'boolean' ||
    typeof input.copyrightSafe !== 'boolean'
  )
    throw new Error('Content safety flags must be boolean.');
  return {
    rating: rating(input.rating),
    topics: topics(input.topics),
    twitchSafe: input.twitchSafe,
    copyrightSafe: input.copyrightSafe,
  };
}

export function parseContentPolicy(value: unknown): StoredContentPolicy {
  const input = contentObject(value);
  if (
    typeof input.enabled !== 'boolean' ||
    typeof input.requireTwitchSafe !== 'boolean' ||
    typeof input.requireCopyrightSafe !== 'boolean'
  )
    throw new Error('Content policy switches must be boolean.');
  return {
    enabled: input.enabled,
    maximumRating: rating(input.maximumRating),
    blockedTopics: topics(input.blockedTopics),
    requireTwitchSafe: input.requireTwitchSafe,
    requireCopyrightSafe: input.requireCopyrightSafe,
  };
}

export class BossContentBlockedError extends Error {
  public constructor() {
    super(
      'Boss content is blocked by your moderation rules. Check its rating, topics and safety labels.',
    );
  }
}

export function bossContentAllowed(
  content: StoredBossContent | undefined,
  policy: StoredContentPolicy | undefined,
): boolean {
  if (!policy?.enabled) return true;
  if (!content) return false;
  const ratings = ['E', 'T', 'M', 'A'];
  return (
    ratings.indexOf(content.rating) <= ratings.indexOf(policy.maximumRating) &&
    (!policy.requireTwitchSafe || content.twitchSafe) &&
    (!policy.requireCopyrightSafe || content.copyrightSafe) &&
    !content.topics.some((topic) =>
      policy.blockedTopics.includes(
        topic.trim().normalize('NFKC').toLowerCase(),
      ),
    )
  );
}

// Deliberately a bounded dictionary, not a claim of semantic content detection.
const profanity = [
  'блядь',
  'блять',
  'сука',
  'хуй',
  'пизда',
  'ебать',
  'ёбать',
  'нахуй',
  'fuck',
  'shit',
  'bitch',
];

export function filterPublicMessage(
  message: string,
  rules: StoredModerationFilters,
): string | undefined {
  // Reject before replacement so masking cannot bypass a blocked phrase.
  const normalized = message.normalize('NFKC');
  for (const word of rules.blockedWords ?? []) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (
      new RegExp(
        `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`,
        'iu',
      ).test(normalized)
    )
      return undefined;
  }
  if (
    !rules.profanityEnabled &&
    !rules.removeLinks &&
    rules.replacementWords.length === 0
  )
    return message;
  let result = message.normalize('NFKC');
  if (rules.removeLinks)
    result = result.replace(
      /(?:\b(?:https?:\/\/|www\.)[^\s]+|\b(?:[\p{L}\d-]+\.)+(?:com|ru|net|org|io|tv|me|gg|рф)(?:\/[^\s]*)?)/giu,
      '***',
    );
  const words = [
    ...rules.replacementWords,
    ...(rules.profanityEnabled ? profanity : []),
  ].sort((a, b) => b.length - a.length);
  for (const word of words) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(
      new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'giu'),
      '***',
    );
  }
  return result;
}

export class ModerationStore {
  public constructor(private readonly db: Database) {}
  public async getOrCreate(streamerId: string, now: string) {
    await this.db
      .insert(streamerModerationSettings)
      .values({
        streamerId,
        document: defaultModerationFilters(),
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    const [row] = await this.db
      .select()
      .from(streamerModerationSettings)
      .where(eq(streamerModerationSettings.streamerId, streamerId));
    if (!row) throw new Error('Moderation settings missing.');
    return row;
  }
  public async update(input: {
    streamerId: string;
    version: bigint;
    document: StoredModerationFilters;
    now: string;
  }) {
    const document = parseModerationFilters(input.document);
    await this.getOrCreate(input.streamerId, input.now);
    const [row] = await this.db
      .update(streamerModerationSettings)
      .set({
        document,
        version: sql`${streamerModerationSettings.version} + 1`,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(streamerModerationSettings.streamerId, input.streamerId),
          eq(streamerModerationSettings.version, input.version),
        ),
      )
      .returning();
    if (row) return row;
    throw new ModerationConflictError(
      (await this.getOrCreate(input.streamerId, input.now)).version,
    );
  }
}
