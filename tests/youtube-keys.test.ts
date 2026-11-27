import { describe, expect, it } from 'vitest';
import {
  isYoutubeManualKey,
  youtubeChannelKey,
  youtubeVideoIdFromKey,
  youtubeVideoKey,
} from '../src/modules/youtube-keys';

describe('youtubeChannelKey', () => {
  it('normalizes the handle to lowercase with one leading @', () => {
    expect(youtubeChannelKey('@RickAstleyYT')).toBe('youtube:@rickastleyyt');
    expect(youtubeChannelKey('RickAstleyYT')).toBe('youtube:@rickastleyyt');
  });
});

describe('youtubeVideoKey', () => {
  it('builds a video key and reads the id back', () => {
    const key = youtubeVideoKey('dQw4w9WgXcQ');
    expect(key).toBe('youtube:video:dQw4w9WgXcQ');
    expect(youtubeVideoIdFromKey(key)).toBe('dQw4w9WgXcQ');
  });

  it('rejects non-video keys', () => {
    expect(youtubeVideoIdFromKey('youtube:@handle')).toBeNull();
    expect(youtubeVideoIdFromKey('youtube:video:')).toBeNull();
  });
});

describe('isYoutubeManualKey', () => {
  it('accepts both supported forms only', () => {
    expect(isYoutubeManualKey('youtube:@handle')).toBe(true);
    expect(isYoutubeManualKey('youtube:video:abc')).toBe(true);
    expect(isYoutubeManualKey('x:@handle')).toBe(false);
    expect(isYoutubeManualKey('youtube:abc')).toBe(false);
  });
});
