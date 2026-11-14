import { describe, expect, it } from 'vitest';
import { identifyMedia } from './streamer-page-media.controller.js';

describe('uploaded media identification', () => {
  it.each([
    ['image/png', Buffer.from('89504e470d0a1a0a', 'hex'), 'png'],
    ['image/jpeg', Buffer.from('ffd8ffe000', 'hex'), 'jpg'],
    ['image/webp', Buffer.from('RIFF0000WEBP'), 'webp'],
    ['image/gif', Buffer.from('GIF89a'), 'gif'],
    ['audio/mpeg', Buffer.from('ID3'), 'mp3'],
    ['audio/mpeg', Buffer.from('fffb9000', 'hex'), 'mp3'],
    ['audio/ogg', Buffer.from('OggS'), 'ogg'],
    ['audio/x-wav', Buffer.from('RIFF0000WAVE'), 'wav'],
  ])('accepts %s with matching bytes', (mimetype, bytes, extension) => {
    expect(identifyMedia(mimetype, bytes)).toMatchObject({ extension });
  });

  it('rejects mismatched, unsupported and empty content', () => {
    expect(
      identifyMedia('image/png', Buffer.from('not a png')),
    ).toBeUndefined();
    expect(identifyMedia('text/html', Buffer.from('<script>'))).toBeUndefined();
    expect(identifyMedia('image/gif', Buffer.alloc(0))).toBeUndefined();
  });

  it('normalizes WAV MIME before storage and serving', () => {
    expect(identifyMedia('audio/x-wav', Buffer.from('RIFF0000WAVE'))).toEqual({
      extension: 'wav',
      contentType: 'audio/wav',
    });
  });
});
