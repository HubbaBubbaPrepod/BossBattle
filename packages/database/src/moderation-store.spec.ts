import { describe, expect, it } from 'vitest';
import {
  defaultModerationFilters,
  filterPublicMessage,
  parseModerationFilters,
  parseBossContent,
  parseContentPolicy,
  bossContentAllowed,
} from './moderation-store.js';

describe('streamer message moderation', () => {
  it('enforces content ratings, tags and safety flags, failing closed for unlabelled bosses', () => {
    const policy = parseContentPolicy({
      enabled: true,
      maximumRating: 'T',
      blockedTopics: [' КРОВЬ '],
      requireTwitchSafe: true,
      requireCopyrightSafe: true,
    });
    const content = parseBossContent({
      rating: 'E',
      topics: [],
      twitchSafe: true,
      copyrightSafe: true,
    });
    expect(bossContentAllowed(undefined, undefined)).toBe(true);
    expect(bossContentAllowed(undefined, { ...policy, enabled: false })).toBe(
      true,
    );
    expect(bossContentAllowed(undefined, policy)).toBe(false);
    expect(bossContentAllowed(content, policy)).toBe(true);
    expect(bossContentAllowed({ ...content, rating: 'M' }, policy)).toBe(false);
    expect(bossContentAllowed({ ...content, topics: ['Кровь'] }, policy)).toBe(
      false,
    );
    expect(bossContentAllowed({ ...content, twitchSafe: false }, policy)).toBe(
      false,
    );
    expect(
      bossContentAllowed({ ...content, copyrightSafe: false }, policy),
    ).toBe(false);
  });
  it('rejects invalid content labels and policy values', () => {
    const content = {
      rating: 'E',
      topics: [],
      twitchSafe: true,
      copyrightSafe: true,
    };
    expect(() => parseBossContent({ ...content, rating: 'unknown' })).toThrow();
    expect(() =>
      parseBossContent({ ...content, topics: Array(51).fill('x') }),
    ).toThrow();
    expect(() => parseBossContent({ ...content, topics: [' '] })).toThrow();
    expect(() => parseBossContent({ ...content, twitchSafe: 'yes' })).toThrow();
    expect(() => parseContentPolicy(null)).toThrow();
    expect(() =>
      parseModerationFilters({
        ...defaultModerationFilters(),
        contentPolicy: {},
      }),
    ).toThrow();
  });
  it('suppresses a blocked message before masking without substring matches', () => {
    const rules = {
      ...defaultModerationFilters(),
      replacementWords: ['кот'],
      blockedWords: ['кот', 'a+b', 'плохая фраза'],
    };
    expect(filterPublicMessage('КОТ!', rules)).toBeUndefined();
    expect(filterPublicMessage('плохая фраза.', rules)).toBeUndefined();
    expect(filterPublicMessage('a+b', rules)).toBeUndefined();
    expect(filterPublicMessage('котик ab', rules)).toBe('котик ab');
  });
  it('accepts legacy documents and rejects malformed blocked dictionaries', () => {
    const { blockedWords: _blockedWords, ...legacy } =
      defaultModerationFilters();
    expect(parseModerationFilters(legacy).blockedWords).toEqual([]);
    for (const blockedWords of [
      'word',
      [' '],
      [123],
      Array(201).fill('word'),
      ['a'.repeat(81)],
    ])
      expect(() =>
        parseModerationFilters({ ...legacy, blockedWords }),
      ).toThrow();
    expect(
      parseModerationFilters({
        ...legacy,
        blockedWords: [' ｆｕｃｋ ', 'fuck'],
      }).blockedWords,
    ).toEqual(['fuck']);
  });
  it('leaves messages unchanged with disabled filters', () => {
    expect(
      filterPublicMessage(
        'Hello https://example.com',
        defaultModerationFilters(),
      ),
    ).toBe('Hello https://example.com');
  });
  it('masks whole words and literal phrases without regex execution', () => {
    const rules = {
      ...defaultModerationFilters(),
      replacementWords: ['кот', 'a+b', 'плохая фраза'],
    };
    expect(filterPublicMessage('КОТ котик a+b плохая фраза', rules)).toBe(
      '*** котик *** ***',
    );
  });
  it('masks profanity and links for the public event and speech text', () => {
    const rules = {
      ...defaultModerationFilters(),
      profanityEnabled: true,
      removeLinks: true,
    };
    expect(
      filterPublicMessage(
        'Fuck https://example.com/a www.site.ru twitch.tv/user',
        rules,
      ),
    ).toBe('*** *** *** ***');
  });
  it('rejects invalid switches and oversized dictionaries', () => {
    expect(() =>
      parseModerationFilters({
        ...defaultModerationFilters(),
        removeLinks: 'true',
      }),
    ).toThrow();
    expect(() =>
      parseModerationFilters({
        ...defaultModerationFilters(),
        replacementWords: Array(201).fill('a'),
      }),
    ).toThrow();
    expect(() =>
      parseModerationFilters({
        ...defaultModerationFilters(),
        replacementWords: [' '],
      }),
    ).toThrow();
  });
  it('normalizes and deduplicates literal dictionary entries', () => {
    expect(
      parseModerationFilters({
        ...defaultModerationFilters(),
        replacementWords: [' кот ', 'кот'],
      }).replacementWords,
    ).toEqual(['кот']);
  });
});
