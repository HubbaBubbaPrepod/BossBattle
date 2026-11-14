import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const algorithm = 'aes-256-gcm';

export class TokenCipher {
  public constructor(
    private readonly keyId: string,
    private readonly key: Buffer,
  ) {
    if (!/^[a-zA-Z0-9_-]+$/.test(keyId)) {
      throw new TypeError('Token encryption key id is invalid.');
    }
    if (key.length !== 32) {
      throw new TypeError(
        'Token encryption key must contain exactly 32 bytes.',
      );
    }
  }

  public static fromBase64(keyId: string, encodedKey: string): TokenCipher {
    return new TokenCipher(keyId, Buffer.from(encodedKey, 'base64'));
  }

  public encrypt(plaintext: string): string {
    const initializationVector = randomBytes(12);
    const cipher = createCipheriv(algorithm, this.key, initializationVector);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const authenticationTag = cipher.getAuthTag();
    return [
      'v1',
      this.keyId,
      initializationVector.toString('base64url'),
      ciphertext.toString('base64url'),
      authenticationTag.toString('base64url'),
    ].join('.');
  }

  public decrypt(envelope: string): string {
    const [version, keyId, encodedIv, encodedCiphertext, encodedTag, extra] =
      envelope.split('.');
    if (
      version !== 'v1' ||
      keyId !== this.keyId ||
      encodedIv === undefined ||
      encodedCiphertext === undefined ||
      encodedTag === undefined ||
      extra !== undefined
    ) {
      throw new Error(
        'Encrypted token envelope is invalid or uses an unknown key.',
      );
    }
    const decipher = createDecipheriv(
      algorithm,
      this.key,
      decodeCanonicalBase64Url(encodedIv),
    );
    decipher.setAuthTag(decodeCanonicalBase64Url(encodedTag));
    return Buffer.concat([
      decipher.update(decodeCanonicalBase64Url(encodedCiphertext)),
      decipher.final(),
    ]).toString('utf8');
  }
}

function decodeCanonicalBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('Encrypted token envelope contains invalid base64url.');
  }
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.toString('base64url') !== value) {
    throw new Error('Encrypted token envelope is not canonical base64url.');
  }
  return decoded;
}
