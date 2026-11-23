import { describe, expect, it } from 'vitest';
import { isForTarget } from '../src/shared/messages';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/storage';

describe('DEFAULT_SETTINGS', () => {
  it('matches the SPEC §6 defaults', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      enabled: true,
      threshold: 0.8,
      mode: 'collapse',
      modules: {
        youtubeAiSList: true,
        googleAiOverview: true,
        metadata: true,
        textHeuristics: true,
        visionOnnx: false,
        textOnnx: false,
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
    const settings = normalizeSettings({ modules: { textOnnx: true, bogus: true } });
    expect(settings.modules.textOnnx).toBe(true);
    expect(settings.modules.visionOnnx).toBe(false);
    expect(settings.modules).not.toHaveProperty('bogus');
  });
});

describe('isForTarget', () => {
  it('ignores messages addressed to another context', () => {
    const message = { type: 'ANALYZE_TEXT', target: 'offscreen', id: 'a', text: 'x' };
    expect(isForTarget(message, 'background')).toBe(false);
    expect(isForTarget(message, 'offscreen')).toBe(true);
  });

  it('ignores non-object payloads', () => {
    expect(isForTarget(null, 'background')).toBe(false);
    expect(isForTarget('ADD_WHITELIST', 'background')).toBe(false);
  });
});
