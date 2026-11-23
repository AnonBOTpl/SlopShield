/**
 * SlopShield MV3 service worker.
 *
 * No AI code may run here (AGENTS constraint 1). Phase 2 adds the AiSList sync:
 * a 24h `chrome.alarms` fetch into `chrome.storage.local` with exponential
 * backoff on failure (SPEC §7). The dataset itself is never bundled.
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
import { isForTarget } from '../shared/messages';
import type { ForceRefreshAisListResponse } from '../shared/messages';
import { getAisListCache, writeAisListCache } from '../shared/storage';

// TODO(phase-3): ADD_WHITELIST / INCREMENT_STATS handlers and the offscreen router (M3-T4).
// TODO(phase-4): forward ANALYZE_IMAGE / ANALYZE_TEXT to the offscreen document.

/** Consecutive failures since the last success; resets when the worker restarts. */
let retryAttempt = 0;
let syncInFlight: Promise<ForceRefreshAisListResponse> | null = null;

async function ensurePeriodicAlarm(): Promise<void> {
  const existing = await chrome.alarms.get(AISLIST_SYNC_ALARM);
  if (existing) return;
  chrome.alarms.create(AISLIST_SYNC_ALARM, {
    delayInMinutes: AISLIST_SYNC_PERIOD_MINUTES,
    periodInMinutes: AISLIST_SYNC_PERIOD_MINUTES,
  });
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
  if (!stale) return;
  // A pending retry alarm means a failed attempt is already scheduled; do not hammer the source.
  const retryPending = await chrome.alarms.get(AISLIST_RETRY_ALARM);
  if (retryPending) return;
  await syncAisList();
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
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isForTarget(message, 'background')) return;

  if (message.type === 'FORCE_REFRESH_AISLIST') {
    void syncAisList().then(sendResponse, (error: unknown) => {
      sendResponse({ ok: false, error: errorMessage(error) } satisfies ForceRefreshAisListResponse);
    });
    return true;
  }

  // TODO(phase-3): ADD_WHITELIST / INCREMENT_STATS.
  console.debug('[SlopShield] unhandled background message', message.type);
});

void ensurePeriodicAlarm();
void ensureInitialSync();
