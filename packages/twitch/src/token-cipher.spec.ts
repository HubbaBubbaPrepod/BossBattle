import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TokenCipher } from './token-cipher.js';

describe('TokenCipher', () => {
  it('round-trips a token with authenticated encryption', () => {
    const cipher = new TokenCipher('primary', randomBytes(32));
    const encrypted = cipher.encrypt('sensitive-twitch-token');
    expect(encrypted).not.toContain('sensitive-twitch-token');
    expect(cipher.decrypt(encrypted)).toBe('sensitive-twitch-token');
  });

  it('rejects tampered ciphertext', () => {
    const cipher = new TokenCipher('primary', randomBytes(32));
    const encrypted = cipher.encrypt('token');
    const tampered = `${encrypted.slice(0, -1)}x`;
    expect(() => cipher.decrypt(tampered)).toThrow();
  });
});
