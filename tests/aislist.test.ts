import { describe, expect, it } from 'vitest';
import {
  AISLIST_BACKOFF_MINUTES,
  AISLIST_SOURCE_URL,
  backoffMinutes,
  createAisListCache,
  parseAisList,
} from '../src/modules/aislist';

describe('parseAisList', () => {
  it('keeps @handles and skips ! comments and blank lines', () => {
    const raw = ['! License: CC BY-NC 4.0', '@Foo', '', '   ', '! Last Modified: 2026-07-19', '@bar'].join(
      '\n',
    );
    expect(parseAisList(raw)).toEqual(['@foo', '@bar']);
  });

  it('trims surrounding whitespace and lowercases handles', () => {
    expect(parseAisList('  @MiXeD-Case_1  \n\t@UPPER\n')).toEqual(['@mixed-case_1', '@upper']);
  });

  it('removes duplicates while keeping the first-seen order', () => {
    expect(parseAisList('@b\n@a\n@B\n@a\n')).toEqual(['@b', '@a']);
  });

  it('handles CRLF line endings', () => {
    expect(parseAisList('@one\r\n@two\r\n')).toEqual(['@one', '@two']);
  });

  it('ignores lines without a leading @', () => {
    const raw = ['# not a comment marker for this list', 'plain-handle', 'https://example.com/@nested', '@ok'].join(
      '\n',
    );
    expect(parseAisList(raw)).toEqual(['@ok']);
  });

  it('returns an empty array for empty or comment-only input', () => {
    expect(parseAisList('')).toEqual([]);
    expect(parseAisList('! one\n! two\n\n')).toEqual([]);
  });
});

describe('createAisListCache', () => {
  it('stores the handle count, source URL and timestamp', () => {
    const cache = createAisListCache(['@a', '@b'], 1_700_000_000_000);
    expect(cache).toEqual({
      updatedAt: 1_700_000_000_000,
      handles: ['@a', '@b'],
      count: 2,
      sourceUrl: AISLIST_SOURCE_URL,
    });
  });

  it('defaults the timestamp to now', () => {
    const before = Date.now();
    const cache = createAisListCache([]);
    expect(cache.updatedAt).toBeGreaterThanOrEqual(before);
    expect(cache.count).toBe(0);
  });
});

describe('backoffMinutes', () => {
  it('follows the documented 15m / 1h / 6h / 24h schedule', () => {
    expect(AISLIST_BACKOFF_MINUTES).toEqual([15, 60, 360, 1440]);
    expect([0, 1, 2, 3].map(backoffMinutes)).toEqual([15, 60, 360, 1440]);
  });

  it('caps at 24h for later attempts', () => {
    expect(backoffMinutes(4)).toBe(1440);
    expect(backoffMinutes(99)).toBe(1440);
  });

  it('clamps negative and fractional attempts', () => {
    expect(backoffMinutes(-3)).toBe(15);
    expect(backoffMinutes(1.9)).toBe(60);
  });
});
