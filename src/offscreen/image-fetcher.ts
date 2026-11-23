/**
 * Single image fetch point for the offscreen document (SPEC §2.4 step 2).
 *
 * Bytes are fetched once with `credentials: 'omit'` and cached in memory:
 * max 50 entries / 32 MB / 5 min TTL. Failed URLs are negative-cached for
 * 10 minutes so a broken image cannot cause a retry loop.
 */

const MAX_ENTRIES = 50;
const MAX_BYTES = 32 * 1024 * 1024;
const TTL_MS = 5 * 60_000;
const NEGATIVE_TTL_MS = 10 * 60_000;

type Entry = { bytes: Uint8Array; at: number };

export type FetchResult = { ok: true; bytes: Uint8Array } | { ok: false; error: string };

const cache = new Map<string, Entry>();
const negative = new Map<string, number>();
let totalBytes = 0;

function decodeDataUrl(url: string): Uint8Array {
  const comma = url.indexOf(',');
  if (comma < 0) throw new Error('invalid-data-url');

  const meta = url.slice(5, comma);
  const payload = url.slice(comma + 1);

  if (meta.endsWith(';base64')) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  return new TextEncoder().encode(decodeURIComponent(payload));
}

async function fetchRemote(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function store(url: string, bytes: Uint8Array, now: number): void {
  while ((cache.size >= MAX_ENTRIES || totalBytes + bytes.length > MAX_BYTES) && cache.size > 0) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    const entry = cache.get(oldestKey);
    if (entry) totalBytes -= entry.bytes.length;
    cache.delete(oldestKey);
  }

  cache.set(url, { bytes, at: now });
  totalBytes += bytes.length;
}

/** Returns image bytes for `url`, from the byte cache when fresh. */
export async function fetchImageBytes(url: string): Promise<FetchResult> {
  const now = Date.now();

  const failedAt = negative.get(url);
  if (failedAt !== undefined) {
    if (now - failedAt < NEGATIVE_TTL_MS) return { ok: false, error: 'negative-cache' };
    negative.delete(url);
  }

  const cached = cache.get(url);
  if (cached) {
    if (now - cached.at < TTL_MS) {
      cache.delete(url);
      cache.set(url, cached);
      return { ok: true, bytes: cached.bytes };
    }
    totalBytes -= cached.bytes.length;
    cache.delete(url);
  }

  try {
    const bytes = url.startsWith('data:') ? decodeDataUrl(url) : await fetchRemote(url);
    store(url, bytes, now);
    return { ok: true, bytes };
  } catch (error) {
    negative.set(url, now);
    return { ok: false, error: error instanceof Error ? error.message : 'fetch-failed' };
  }
}

/** Drops cached bytes; used by `CLEAR_MODEL_CACHE` before Phase 4 exists. */
export function clearImageCaches(): void {
  cache.clear();
  negative.clear();
  totalBytes = 0;
}
