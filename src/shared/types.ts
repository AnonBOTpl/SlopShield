/**
 * Shared value types for SlopShield. See `docs/SPEC.md` §2 and §6.
 */

/** Unified result returned by every detection layer (SPEC §2.1). */
export type Verdict = {
  label: 'ai' | 'human' | 'unknown';
  /** Normalized 0.00 .. 1.00. */
  score: number;
  layer: 0 | 1;
  /** e.g. 'aislist:handle', 'metadata:comfyui', 'heuristic:pl-slop', 'xslop:handle'. */
  reason: string;
};

/** Global action mode. No per-source overrides (SPEC §2.5). */
export type SettingsMode = 'collapse' | 'hide';

export type ModuleSettings = {
  youtubeAiSList: boolean;
  xBlocklist: boolean;
  googleAiOverview: boolean;
  metadata: boolean;
  textHeuristics: boolean;
};

export type Settings = {
  enabled: boolean;
  /** 0.50 .. 0.95, default 0.80. */
  threshold: number;
  mode: SettingsMode;
  modules: ModuleSettings;
};

export type Whitelist = {
  /** Namespaced keys: `platform:handle` or `hash:<sha1>`. */
  keys: string[];
};

/** User-marked slop: handles or text hashes that are hidden on future scans. */
export type ManualBlocklist = {
  keys: string[];
};

export type Stats = {
  blockedTotal: number;
  blockedByModule: Record<string, number>;
  /** Items that reached a verdict, blocked or not. Zero here means a broken adapter. */
  scannedTotal: number;
  scannedByModule: Record<string, number>;
};

export type AisListCache = {
  updatedAt: number;
  handles: string[];
  count: number;
  sourceUrl: string;
  lastError?: string;
};

/** KillSlop X reply list, fetched at runtime under CC BY-SA 4.0. */
export type XSlopCache = {
  updatedAt: number;
  handles: string[];
  count: number;
  sourceUrl: string;
  license: string;
  attribution: string;
  lastError?: string;
};

/** Image surfaces accepted by `ANALYZE_IMAGE` (SPEC §5). */
export type Surface = 'youtube-thumb' | 'x' | 'reddit' | 'google' | 'facebook' | 'linkedin';

/** Offscreen engine state (SPEC §5). Layer 1 only, so there is never a model backend. */
export type OffscreenStatus = {
  ready: boolean;
  backend: 'none';
};

export const SETTINGS_LIMITS = {
  minThreshold: 0.5,
  maxThreshold: 0.95,
  defaultThreshold: 0.8,
} as const;
