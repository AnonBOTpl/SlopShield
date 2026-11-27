/**
 * Typed `chrome.storage.local` helpers (SPEC §6).
 *
 * Write ownership: only `background.ts` writes `whitelist`, `stats`, and
 * `aislistCache`. Popup/options write `settings`; content scripts treat storage
 * as read-only.
 */
import { SETTINGS_LIMITS } from './types';
import type {
  AisListCache,
  ManualBlocklist,
  ModuleSettings,
  Settings,
  Stats,
  Whitelist,
  XSlopCache,
} from './types';

export const STORAGE_KEYS = {
  settings: 'settings',
  aislistCache: 'aislistCache',
  xslopCache: 'xslopCache',
  whitelist: 'whitelist',
  manualBlocklist: 'manualBlocklist',
  stats: 'stats',
} as const;

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  threshold: SETTINGS_LIMITS.defaultThreshold,
  mode: 'collapse',
  modules: {
    youtubeAiSList: true,
    xBlocklist: true,
    googleAiOverview: true,
    metadata: true,
    textHeuristics: true,
  },
};

export type SettingsPatch = Partial<Omit<Settings, 'modules'>> & {
  modules?: Partial<ModuleSettings>;
};

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asThreshold(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS.threshold;
  }
  return Math.min(SETTINGS_LIMITS.maxThreshold, Math.max(SETTINGS_LIMITS.minThreshold, value));
}

/** Merge unknown stored data with defaults; clamps the threshold into range. */
export function normalizeSettings(raw: unknown): Settings {
  const source = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Settings>;
  const modules = (
    typeof source.modules === 'object' && source.modules !== null ? source.modules : {}
  ) as Partial<ModuleSettings>;

  return {
    enabled: asBoolean(source.enabled, DEFAULT_SETTINGS.enabled),
    threshold: asThreshold(source.threshold),
    mode: source.mode === 'hide' ? 'hide' : 'collapse',
    modules: {
      youtubeAiSList: asBoolean(modules.youtubeAiSList, DEFAULT_SETTINGS.modules.youtubeAiSList),
      xBlocklist: asBoolean(modules.xBlocklist, DEFAULT_SETTINGS.modules.xBlocklist),
      googleAiOverview: asBoolean(
        modules.googleAiOverview,
        DEFAULT_SETTINGS.modules.googleAiOverview,
      ),
      metadata: asBoolean(modules.metadata, DEFAULT_SETTINGS.modules.metadata),
      textHeuristics: asBoolean(modules.textHeuristics, DEFAULT_SETTINGS.modules.textHeuristics),
    },
  };
}

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.settings);
  return normalizeSettings(stored[STORAGE_KEYS.settings]);
}

let settingsWriteChain: Promise<unknown> = Promise.resolve();

/** Serializes read-modify-write cycles so rapid popup changes cannot overwrite each other. */
export function setSettings(patch: SettingsPatch): Promise<Settings> {
  const write = settingsWriteChain.then(async () => {
    const current = await getSettings();
    const next = normalizeSettings({
      ...current,
      ...patch,
      modules: { ...current.modules, ...(patch.modules ?? {}) },
    });
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: next });
    return next;
  });
  settingsWriteChain = write.catch(() => undefined);
  return write;
}

export async function getWhitelist(): Promise<Whitelist> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.whitelist);
  const value = stored[STORAGE_KEYS.whitelist] as Partial<Whitelist> | undefined;
  const keys = Array.isArray(value?.keys)
    ? value.keys.filter((key): key is string => typeof key === 'string')
    : [];
  return { keys };
}

export async function getManualBlocklist(): Promise<ManualBlocklist> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.manualBlocklist);
  const value = stored[STORAGE_KEYS.manualBlocklist] as Partial<ManualBlocklist> | undefined;
  const keys = Array.isArray(value?.keys)
    ? value.keys.filter((key): key is string => typeof key === 'string')
    : [];
  return { keys };
}

export async function getStats(): Promise<Stats> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.stats);
  const value = stored[STORAGE_KEYS.stats] as Partial<Stats> | undefined;
  const blockedByModule =
    typeof value?.blockedByModule === 'object' && value.blockedByModule !== null
      ? value.blockedByModule
      : {};
  const scannedByModule =
    typeof value?.scannedByModule === 'object' && value.scannedByModule !== null
      ? value.scannedByModule
      : {};
  return {
    blockedTotal: typeof value?.blockedTotal === 'number' ? value.blockedTotal : 0,
    blockedByModule: { ...blockedByModule },
    scannedTotal: typeof value?.scannedTotal === 'number' ? value.scannedTotal : 0,
    scannedByModule: { ...scannedByModule },
  };
}

export async function getAisListCache(): Promise<AisListCache | null> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.aislistCache);
  const value = stored[STORAGE_KEYS.aislistCache] as AisListCache | undefined;
  return value ?? null;
}

/** Background-only writer for `aislistCache` (SPEC §6 write ownership). */
export async function writeAisListCache(cache: AisListCache): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.aislistCache]: cache });
}

export async function getXSlopCache(): Promise<XSlopCache | null> {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.xslopCache);
  const value = stored[STORAGE_KEYS.xslopCache] as XSlopCache | undefined;
  return value ?? null;
}

/** Background-only writer for `xslopCache` (SPEC §6 write ownership). */
export async function writeXSlopCache(cache: XSlopCache): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.xslopCache]: cache });
}

/** Background-only writer for `whitelist` (SPEC §6 write ownership). */
export async function writeWhitelist(whitelist: Whitelist): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.whitelist]: whitelist });
}

/** Background-only writer for `manualBlocklist` (SPEC §6 write ownership). */
export async function writeManualBlocklist(blocklist: ManualBlocklist): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.manualBlocklist]: blocklist });
}

/** Background-only writer for `stats` (SPEC §6 write ownership). */
export async function writeStats(stats: Stats): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.stats]: stats });
}
