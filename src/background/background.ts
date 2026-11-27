/**
 * SlopShield MV3 service worker.
 *
 * No AI code may run here (AGENTS constraint 1). Responsibilities:
 * - AiSList sync: 24h `chrome.alarms` fetch into `chrome.storage.local` with
 *   exponential backoff (SPEC §7); the dataset is never bundled.
 * - Offscreen lifecycle: lazy `chrome.offscreen` document, 5-minute idle close,
 *   one recreate + retry when a forward fails.
 * - Message router: `target`-based forwarding plus the background-only writers
 *   for `whitelist` and `stats` (SPEC §5, §6).
 */
import {
  AISLIST_RETRY_ALARM,
  AISLIST_SOURCE_URL,
  AISLIST_SYNC_ALARM,
  AISLIST_SYNC_PERIOD_MINUTES,
  backoffMinutes,
  createAisListCache,
  parseAisList,
} from '../modules/aislist';
import {
  XSLOP_LICENSE,
  XSLOP_SOURCE_URL,
  XSLOP_SYNC_ALARM,
  XSLOP_SYNC_PERIOD_MINUTES,
  createXSlopCache,
  parseXSlopExport,
} from '../modules/xslop';
import { isForTarget } from '../shared/messages';
import type {
  ForceRefreshAisListResponse,
  ForceRefreshXSlopResponse,
  ImportDataResponse,
  MessageResponse,
  OffscreenBoundMessage,
} from '../shared/messages';
import {
  getAisListCache,
  getManualBlocklist,
  getStats,
  getWhitelist,
  getXSlopCache,
  writeAisListCache,
  writeManualBlocklist,
  writeStats,
  writeWhitelist,
  writeXSlopCache,
} from '../shared/storage';
import type { OffscreenStatus } from '../shared/types';

const OFFSCREEN_URL = 'offscreen.html';
const OFFSCREEN_IDLE_ALARM = 'offscreen-idle';
const OFFSCREEN_IDLE_MINUTES = 5;
const STATS_DEBOUNCE_MS = 2000;

const IDLE_OFFSCREEN_STATUS: OffscreenStatus = {
  ready: false,
  backend: 'none',
};

let retryAttempt = 0;
let syncInFlight: Promise<ForceRefreshAisListResponse> | null = null;
let xSlopInFlight: Promise<ForceRefreshXSlopResponse> | null = null;
let creatingOffscreen: Promise<void> | null = null;
let statsTimer: ReturnType<typeof setTimeout> | null = null;
let statsChain: Promise<void> = Promise.resolve();
let whitelistChain: Promise<void> = Promise.resolve();
let manualBlockChain: Promise<void> = Promise.resolve();
const pendingBlocked = new Map<string, number>();
const pendingScanned = new Map<string, number>();

async function ensurePeriodicAlarm(): Promise<void> {
  const existing = await chrome.alarms.get(AISLIST_SYNC_ALARM);
  if (!existing) {
    chrome.alarms.create(AISLIST_SYNC_ALARM, {
      delayInMinutes: AISLIST_SYNC_PERIOD_MINUTES,
      periodInMinutes: AISLIST_SYNC_PERIOD_MINUTES,
    });
  }

  const xSlopAlarm = await chrome.alarms.get(XSLOP_SYNC_ALARM);
  if (!xSlopAlarm) {
    chrome.alarms.create(XSLOP_SYNC_ALARM, {
      delayInMinutes: XSLOP_SYNC_PERIOD_MINUTES,
      periodInMinutes: XSLOP_SYNC_PERIOD_MINUTES,
    });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown-error';
}

async function syncAisList(): Promise<ForceRefreshAisListResponse> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async (): Promise<ForceRefreshAisListResponse> => {
    try {
      const response = await fetch(AISLIST_SOURCE_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const handles = parseAisList(await response.text());
      if (handles.length === 0) throw new Error('empty-list');

      await writeAisListCache(createAisListCache(handles));
      retryAttempt = 0;
      await chrome.alarms.clear(AISLIST_RETRY_ALARM);
      console.debug('[SlopShield] AiSList synced', handles.length);
      return { ok: true, count: handles.length };
    } catch (error) {
      const message = errorMessage(error);
      // Keep the previous list intact; only surface the failure (SPEC §7).
      const existing = await getAisListCache();
      await writeAisListCache({
        updatedAt: existing?.updatedAt ?? 0,
        handles: existing?.handles ?? [],
        count: existing?.count ?? 0,
        sourceUrl: AISLIST_SOURCE_URL,
        lastError: message,
      });
      const minutes = backoffMinutes(retryAttempt);
      retryAttempt += 1;
      chrome.alarms.create(AISLIST_RETRY_ALARM, { delayInMinutes: minutes });
      console.warn('[SlopShield] AiSList sync failed:', message, `(retry in ${minutes}m)`);
      return { ok: false, error: message };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

async function ensureInitialSync(): Promise<void> {
  const cache = await getAisListCache();
  const stale = !cache || Date.now() - cache.updatedAt > AISLIST_SYNC_PERIOD_MINUTES * 60_000;
  if (stale) {
    // A pending retry alarm means a failed attempt is already scheduled; do not hammer the source.
    const retryPending = await chrome.alarms.get(AISLIST_RETRY_ALARM);
    if (!retryPending) await syncAisList();
  }

  const xSlopCache = await getXSlopCache();
  const xSlopStale =
    !xSlopCache || Date.now() - xSlopCache.updatedAt > XSLOP_SYNC_PERIOD_MINUTES * 60_000;
  if (xSlopStale) await syncXSlop();
}

/**
 * KillSlop X list sync (CC BY-SA 4.0, never bundled). The licence field is
 * checked before caching, so a relicensed or replaced source is rejected
 * instead of silently used. A failure keeps the previous list and schedules
 * the next attempt on the regular alarm instead of a dedicated retry chain.
 */
async function syncXSlop(): Promise<ForceRefreshXSlopResponse> {
  if (xSlopInFlight) return xSlopInFlight;

  xSlopInFlight = (async (): Promise<ForceRefreshXSlopResponse> => {
    try {
      const response = await fetch(XSLOP_SOURCE_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parsed = parseXSlopExport(await response.json());

      await writeXSlopCache(createXSlopCache(parsed.handles));
      console.debug('[SlopShield] KillSlop X list synced', parsed.handles.length);
      return { ok: true, count: parsed.handles.length };
    } catch (error) {
      const message = errorMessage(error);
      const existing = await getXSlopCache();
      await writeXSlopCache({
        updatedAt: existing?.updatedAt ?? 0,
        handles: existing?.handles ?? [],
        count: existing?.count ?? 0,
        sourceUrl: XSLOP_SOURCE_URL,
        license: existing?.license ?? XSLOP_LICENSE,
        attribution: existing?.attribution ?? '',
        lastError: message,
      });
      console.warn('[SlopShield] KillSlop X list sync failed:', message);
      return { ok: false, error: message };
    } finally {
      xSlopInFlight = null;
    }
  })();

  return xSlopInFlight;
}

async function hasOffscreen(): Promise<boolean> {
  if (typeof chrome.runtime.getContexts !== 'function') return false;
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  });
  return contexts.length > 0;
}

async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  if (creatingOffscreen) return creatingOffscreen;

  creatingOffscreen = chrome.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      reasons: ['WORKERS'],
      justification: 'Parse image metadata and run local detection off the service worker',
    })
    .catch((error: unknown) => {
      // A parallel creation may have won the race; only rethrow real failures.
      if (!errorMessage(error).includes('single offscreen')) throw error;
    })
    .finally(() => {
      creatingOffscreen = null;
    });

  await creatingOffscreen;
}

async function closeOffscreen(): Promise<void> {
  if (await hasOffscreen()) await chrome.offscreen.closeDocument();
}

function scheduleOffscreenIdleClose(): void {
  chrome.alarms.create(OFFSCREEN_IDLE_ALARM, { delayInMinutes: OFFSCREEN_IDLE_MINUTES });
}

async function forwardToOffscreen(message: OffscreenBoundMessage): Promise<MessageResponse> {
  if (message.type === 'OFFSCREEN_STATUS' && !(await hasOffscreen())) {
    return IDLE_OFFSCREEN_STATUS;
  }

  await ensureOffscreen();
  scheduleOffscreenIdleClose();

  const deliver = async (payload: OffscreenBoundMessage): Promise<MessageResponse> => {
    try {
      return (await chrome.runtime.sendMessage(payload)) as MessageResponse;
    } catch {
      // Crash or a document torn down between the check and the send: recreate once and retry.
      await closeOffscreen();
      await ensureOffscreen();
      return (await chrome.runtime.sendMessage(payload)) as MessageResponse;
    }
  };

  return deliver({ ...message, target: 'offscreen' });
}

async function addWhitelistKey(key: string): Promise<{ ok: boolean }> {
  whitelistChain = whitelistChain.then(async () => {
    const current = await getWhitelist();
    if (current.keys.includes(key)) return;
    await writeWhitelist({ keys: [...current.keys, key] });
  });
  await whitelistChain;
  return { ok: true };
}

async function removeWhitelistKey(key: string): Promise<{ ok: boolean }> {
  whitelistChain = whitelistChain.then(async () => {
    const current = await getWhitelist();
    const keys = current.keys.filter((entry) => entry !== key);
    if (keys.length === current.keys.length) return;
    await writeWhitelist({ keys });
  });
  await whitelistChain;
  return { ok: true };
}

async function addManualBlock(key: string): Promise<{ ok: boolean }> {
  if (!isManualKey(key)) return { ok: false };
  manualBlockChain = manualBlockChain.then(async () => {
    const current = await getManualBlocklist();
    if (current.keys.includes(key)) return;
    await writeManualBlocklist({ keys: [...current.keys, key] });
  });
  await manualBlockChain;
  return { ok: true };
}

async function removeManualBlock(key: string): Promise<{ ok: boolean }> {
  if (!isManualKey(key)) return { ok: false };
  manualBlockChain = manualBlockChain.then(async () => {
    const current = await getManualBlocklist();
    const keys = current.keys.filter((entry) => entry !== key);
    if (keys.length === current.keys.length) return;
    await writeManualBlocklist({ keys });
  });
  await manualBlockChain;
  return { ok: true };
}

/** Manual keys must use the namespaced forms the adapters produce (SPEC §4). */
const MANUAL_KEY_PATTERN = /^(?:youtube:(?:@|video:)|x:@|reddit:u\/|facebook:|hash:)[^\s]{1,180}$/;

function isManualKey(key: string): boolean {
  return MANUAL_KEY_PATTERN.test(key);
}

function sanitizeImportKeys(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.filter((key): key is string => typeof key === 'string' && isManualKey(key));
  return [...new Set(valid)];
}

async function importData(rawWhitelist: unknown, rawManual: unknown): Promise<ImportDataResponse> {
  const whitelistKeys = sanitizeImportKeys(rawWhitelist);
  const manualKeys = sanitizeImportKeys(rawManual);
  let addedWhitelist = 0;
  let addedManualBlocklist = 0;

  whitelistChain = whitelistChain.then(async () => {
    const current = await getWhitelist();
    const merged = new Set(current.keys);
    for (const key of whitelistKeys) {
      if (merged.has(key)) continue;
      merged.add(key);
      addedWhitelist += 1;
    }
    if (addedWhitelist > 0) await writeWhitelist({ keys: [...merged] });
  });
  await whitelistChain;

  manualBlockChain = manualBlockChain.then(async () => {
    const current = await getManualBlocklist();
    const merged = new Set(current.keys);
    for (const key of manualKeys) {
      if (merged.has(key)) continue;
      merged.add(key);
      addedManualBlocklist += 1;
    }
    if (addedManualBlocklist > 0) await writeManualBlocklist({ keys: [...merged] });
  });
  await manualBlockChain;

  return { ok: true, addedWhitelist, addedManualBlocklist };
}

async function resetStats(): Promise<void> {
  // Drop queued increments so they cannot repopulate the cleared counters.
  if (statsTimer) {
    clearTimeout(statsTimer);
    statsTimer = null;
  }
  pendingBlocked.clear();
  pendingScanned.clear();
  statsChain = statsChain.then(() =>
    writeStats({
      blockedTotal: 0,
      blockedByModule: {},
      scannedTotal: 0,
      scannedByModule: {},
    }),
  );
  await statsChain;
}

function queueStats(module: string, count: number, kind: 'blocked' | 'scanned'): void {
  const bucket = kind === 'scanned' ? pendingScanned : pendingBlocked;
  bucket.set(module, (bucket.get(module) ?? 0) + count);
  if (statsTimer) clearTimeout(statsTimer);
  statsTimer = setTimeout(() => {
    statsTimer = null;
    flushStats();
  }, STATS_DEBOUNCE_MS);
}

function flushStats(): void {
  if (pendingBlocked.size === 0 && pendingScanned.size === 0) return;

  const blockedBatch = new Map(pendingBlocked);
  const scannedBatch = new Map(pendingScanned);
  pendingBlocked.clear();
  pendingScanned.clear();

  statsChain = statsChain
    .then(async () => {
      const current = await getStats();
      const blockedByModule = { ...current.blockedByModule };
      const scannedByModule = { ...current.scannedByModule };
      let blockedTotal = current.blockedTotal;
      let scannedTotal = current.scannedTotal;

      for (const [module, count] of blockedBatch) {
        blockedByModule[module] = (blockedByModule[module] ?? 0) + count;
        blockedTotal += count;
      }
      for (const [module, count] of scannedBatch) {
        scannedByModule[module] = (scannedByModule[module] ?? 0) + count;
        scannedTotal += count;
      }

      await writeStats({ blockedTotal, blockedByModule, scannedTotal, scannedByModule });
    })
    .catch((error: unknown) => {
      console.warn('[SlopShield] stats write failed:', errorMessage(error));
    });
}

chrome.runtime.onInstalled.addListener(() => {
  void ensurePeriodicAlarm();
  void syncAisList();
});

chrome.runtime.onStartup.addListener(() => {
  void ensurePeriodicAlarm();
  void ensureInitialSync();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AISLIST_SYNC_ALARM || alarm.name === AISLIST_RETRY_ALARM) {
    void syncAisList();
    return;
  }
  if (alarm.name === XSLOP_SYNC_ALARM) {
    void syncXSlop();
    return;
  }
  if (alarm.name === OFFSCREEN_IDLE_ALARM) {
    void closeOffscreen();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isForTarget(message, 'background')) return;

  switch (message.type) {
    case 'FORCE_REFRESH_AISLIST':
      void syncAisList().then(sendResponse, (error: unknown) => {
        sendResponse({ ok: false, error: errorMessage(error) } satisfies ForceRefreshAisListResponse);
      });
      return true;
    case 'FORCE_REFRESH_XSLOP':
      void syncXSlop().then(sendResponse, (error: unknown) => {
        sendResponse({ ok: false, error: errorMessage(error) } satisfies ForceRefreshXSlopResponse);
      });
      return true;
    case 'ADD_WHITELIST':
      void addWhitelistKey(message.key).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    case 'REMOVE_WHITELIST':
      void removeWhitelistKey(message.key).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    case 'ADD_MANUAL_BLOCK':
      void addManualBlock(message.key).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    case 'REMOVE_MANUAL_BLOCK':
      void removeManualBlock(message.key).then(sendResponse, () => sendResponse({ ok: false }));
      return true;
    case 'RESET_STATS':
      void resetStats().then(
        () => sendResponse({ ok: true }),
        () => sendResponse({ ok: false }),
      );
      return true;
    case 'INCREMENT_STATS':
      queueStats(message.module, message.count ?? 1, message.kind ?? 'blocked');
      sendResponse({ ok: true });
      return;
    case 'IMPORT_DATA':
      void importData(message.whitelist, message.manualBlocklist).then(
        sendResponse,
        (error: unknown) =>
          sendResponse({
            ok: false,
            addedWhitelist: 0,
            addedManualBlocklist: 0,
            error: errorMessage(error),
          } satisfies ImportDataResponse),
      );
      return true;
    case 'ANALYZE_IMAGE':
    case 'OFFSCREEN_STATUS':
      void forwardToOffscreen(message).then(sendResponse, (error: unknown) => {
        sendResponse({ ok: false, error: errorMessage(error) });
      });
      return true;
    default:
      return;
  }
});

void ensurePeriodicAlarm();
void ensureInitialSync();
