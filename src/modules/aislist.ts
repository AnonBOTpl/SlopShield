/**
 * AiSList source configuration and parser (SPEC §3 Layer 0).
 *
 * Verified in `M2-T0` (2026-11-23, docs/FINDINGS.md): branch `main`, one
 * `@handle` per line, LF, no BOM, header comments start with `!`, 70 807
 * entries. The dataset is `CC BY-NC 4.0` and is never committed; `background.ts`
 * fetches it at runtime.
 */
import type { AisListCache } from '../shared/types';

export const AISLIST_SOURCE_URL =
  'https://raw.githubusercontent.com/Override92/AiSList/main/AiSList/aislist_blocklist.txt';

export const AISLIST_SYNC_ALARM = 'aislist-sync';
export const AISLIST_RETRY_ALARM = 'aislist-retry';
export const AISLIST_SYNC_PERIOD_MINUTES = 24 * 60;

/** Retry delays after consecutive failures: 15 min → 1 h → 6 h → 24 h cap (SPEC §7). */
export const AISLIST_BACKOFF_MINUTES = [15, 60, 360, 1440] as const;

/** Delay before the next retry for a zero-based consecutive-failure count. */
export function backoffMinutes(attempt: number): number {
  const index = Math.min(Math.max(Math.trunc(attempt), 0), AISLIST_BACKOFF_MINUTES.length - 1);
  return AISLIST_BACKOFF_MINUTES[index] ?? AISLIST_BACKOFF_MINUTES[0];
}

/**
 * Parses the raw blocklist into normalized `@handle` strings.
 *
 * Skips blank lines and `!` comment lines, trims, lowercases and removes
 * duplicates. Entries without a leading `@` are ignored.
 */
export function parseAisList(raw: string): string[] {
  const handles = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    const value = line.trim();
    if (!value || value.startsWith('!')) continue;
    if (!value.startsWith('@')) continue;
    handles.add(value.toLowerCase());
  }
  return [...handles];
}

export function createAisListCache(handles: string[], now = Date.now()): AisListCache {
  return {
    updatedAt: now,
    handles,
    count: handles.length,
    sourceUrl: AISLIST_SOURCE_URL,
  };
}
