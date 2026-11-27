import { describe, expect, it } from 'vitest';
import { isForTarget } from '../src/shared/messages';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/storage';
import { sortedStatsEntries, statsModuleRows } from '../src/shared/stats-display';

describe('DEFAULT_SETTINGS', () => {
  it('matches the SPEC §6 defaults', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      enabled: true,
      threshold: 0.8,
      mode: 'collapse',
      modules: {
        youtubeAiSList: true,
        xBlocklist: true,
        googleAiOverview: true,
        metadata: true,
        textHeuristics: true,
      },
    });
  });
});

describe('normalizeSettings', () => {
  it('clamps the threshold into 0.50 .. 0.95', () => {
    expect(normalizeSettings({ threshold: 0.1 }).threshold).toBe(0.5);
    expect(normalizeSettings({ threshold: 0.99 }).threshold).toBe(0.95);
  });

  it('falls back to defaults for missing or invalid values', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ enabled: 'yes', mode: 'delete', threshold: 'high' })).toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it('keeps module overrides and ignores unknown module flags', () => {
    const settings = normalizeSettings({ modules: { metadata: false, bogus: true } });
    expect(settings.modules.metadata).toBe(false);
    expect(settings.modules.textHeuristics).toBe(true);
    expect(settings.modules).not.toHaveProperty('bogus');
  });
});

describe('sortedStatsEntries', () => {
  it('drops zero counters and orders known modules first', () => {
    expect(
      sortedStatsEntries({ facebook: 2, x: 5, google: 0, zzz: 1, youtube: 9, reddit: 3 }),
    ).toEqual([
      ['youtube', 9],
      ['x', 5],
      ['reddit', 3],
      ['facebook', 2],
      ['zzz', 1],
    ]);
  });

  it('returns an empty list when nothing was blocked', () => {
    expect(sortedStatsEntries({ youtube: 0 })).toEqual([]);
    expect(sortedStatsEntries({})).toEqual([]);
  });
});

describe('statsModuleRows', () => {
  it('joins scanned and blocked counters per module in display order', () => {
    expect(
      statsModuleRows(
        { youtube: 12, x: 4, zzz: 2 },
        { youtube: 3, reddit: 1 },
      ),
    ).toEqual([
      { name: 'youtube', scanned: 12, blocked: 3 },
      { name: 'x', scanned: 4, blocked: 0 },
      { name: 'reddit', scanned: 0, blocked: 1 },
      { name: 'zzz', scanned: 2, blocked: 0 },
    ]);
  });

  it('is empty when no module saw traffic', () => {
    expect(statsModuleRows({}, {})).toEqual([]);
    expect(statsModuleRows({ x: 0 }, { x: 0 })).toEqual([]);
  });
});

describe('isForTarget', () => {
  it('ignores messages addressed to another context', () => {
    const message = { type: 'ANALYZE_IMAGE', target: 'offscreen', id: 'a', url: 'data:,', surface: 'x' };
    expect(isForTarget(message, 'background')).toBe(false);
    expect(isForTarget(message, 'offscreen')).toBe(true);
  });

  it('ignores non-object payloads', () => {
    expect(isForTarget(null, 'background')).toBe(false);
    expect(isForTarget('ADD_WHITELIST', 'background')).toBe(false);
  });
});
