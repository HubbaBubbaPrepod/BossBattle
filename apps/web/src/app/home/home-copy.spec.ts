import { describe, expect, it } from 'vitest';
import { homeCopy, homeLocales, resolveHomeLocale } from './home-copy';

describe('home copy', () => {
  it('falls back to Russian for missing and unsupported cookie values', () => {
    expect(resolveHomeLocale(undefined)).toBe('ru');
    expect(resolveHomeLocale('de')).toBe('ru');
  });

  it('accepts the supported English locale', () => {
    expect(resolveHomeLocale('en')).toBe('en');
  });

  it('keeps both dictionaries structurally complete', () => {
    for (const locale of homeLocales) {
      expect(homeCopy[locale].nav).toHaveLength(3);
      expect(homeCopy[locale].sources).toHaveLength(4);
      expect(homeCopy[locale].title.every(Boolean)).toBe(true);
      expect(homeCopy[locale].signIn).toContain('Twitch');
    }
  });
});
