# Technical Specification — SlopShield

## 1. Chrome Manifest V3 Specification (`public/manifest.json`)

- **`manifest_version`:** `3`
- **`default_locale`:** `"en"` (supported: `public/_locales/en/messages.json`, `public/_locales/pl/messages.json`)
- **`permissions`:** `"storage"` (settings, blocklists, stats), `"alarms"` (24h `AiSList` refresh and 5-minute offscreen idle close), `"offscreen"` (Layer 1 image metadata parsing off the service worker).
- **`host_permissions`:**
  - `AiSList` source: `https://raw.githubusercontent.com/Override92/AiSList/*` (path scope verified in `M2-T0`; do NOT widen to all of `raw.githubusercontent.com`).
  - Image CDNs used by the adapters:
    - `https://pbs.twimg.com/*` (X/Twitter)
    - `https://i.redd.it/*`, `https://preview.redd.it/*`, `https://external-preview.redd.it/*` (Reddit)
    - `https://encrypted-tbn0.gstatic.com/*` (Google Search thumbnails)
- **`content_scripts`:** Separate self-contained IIFE entries per platform:
  - `content/youtube.js` → `["https://www.youtube.com/*"]`
  - `content/google.js` → `["https://www.google.com/search*", "https://www.google.pl/search*"]` (ccTLD scope verified in `M2-T0`)
  - `content/x.js` → `["https://x.com/*", "https://twitter.com/*"]`
  - `content/reddit.js` → `["https://www.reddit.com/*"]`
  - `content/facebook.js` → `["https://www.facebook.com/*"]`
- **`background`:** `{ "service_worker": "background.js", "type": "module" }`
- **`action`:** `{ "default_popup": "popup.html" }`
- **`options_ui`:** `{ "page": "options.html", "open_in_tab": true }`
- **`content_security_policy`:** `{ "extension_pages": "script-src 'self'; object-src 'self'" }`
- **`web_accessible_resources`:** none. No remote code, no bundled WASM, no ONNX runtime (see `docs/DECISIONS.md`).

---

## 2. Unified Verdict & Threshold Model

### 2.1 Unified Result Type (`src/shared/types.ts`)
All detection layers return:
```ts
export type Verdict = {
  label: 'ai' | 'human' | 'unknown';
  score: number;        // Normalized 0.00 .. 1.00
  layer: 0 | 1;
  reason: string;       // e.g. 'aislist:handle', 'manual:block', 'metadata:png-text', 'heuristic:pl-slop'
};
```

### 2.2 User Sensitivity (`settings.threshold`)
- Default: **`0.80`**, allowed range: **`0.50 – 0.95`**.

### 2.3 Text Decision Funnel
Layer 1 heuristics are pure and cheap, so they run **in the content script**. There is no Layer 2 request.

0. **Language & module gating:**
   - Language = `langHint` if the adapter provides one, otherwise `detectLanguage(text)` from `src/modules/language-detect.ts` (stopword/character based; returns `'pl' | 'en' | 'unknown'`). `'unknown'` follows the Polish path.
   - `textHeuristics` off → `{ label: 'unknown', score: 0, layer: 1, reason: 'text:modules-off' }`, stop.
1. Compute `heuristicScore` (0.00 - 1.00) in `src/modules/text-heuristics.ts`.
2. If `heuristicScore < 0.45` → `{ label: 'human', score: heuristicScore, layer: 1, reason: 'heuristic:below-floor' }` and **stop**.
3. If `heuristicScore >= Math.max(settings.threshold, 0.85)` → `{ label: 'ai', score: heuristicScore, layer: 1, reason }` and **stop**.
4. Otherwise → `heuristicScore >= settings.threshold` → `'ai'`, else `'human'` with the heuristic reason.

### 2.4 Image Decision Funnel
1. Content script skips tiny icons/avatars (`< 120x120px`), SVGs, and whitelisted items, then sends `ANALYZE_IMAGE` (with `skipMetadata: true` for Facebook or when `settings.modules.metadata === false`).
2. `offscreen` obtains bytes **once**: `data:` URLs are decoded directly; others fetched with `credentials: 'omit'`. Bytes go into a short-lived in-memory cache (max 50 items / 32 MB / 5-min TTL). On fetch failure → `{ label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' }` and negative-cache that URL for 10 minutes (no retry loop).
3. **Layer 1 (`metadata-scanner.ts`, unless `skipMetadata`):**
   - Strong AI markers (PNG chunks `parameters`/`prompt`/`workflow` from ComfyUI/A1111/NovelAI; IPTC/XMP `DigitalSourceType = trainedAlgorithmicMedia`; C2PA claim explicitly asserting AI generation) → `{ label: 'ai', score: 0.99, layer: 1, reason }`, **stop**.
   - C2PA / `caBX` / `jumb` manifest present **without** an AI generation claim (e.g. camera-signed photo) → `{ label: 'human', score: 0.05, layer: 1, reason: 'c2pa:provenance-present' }` and **stop**.
   - No markers → `{ label: 'unknown', score: 0, layer: 1, reason: 'metadata:no-markers' }`.
4. Content scripts take **no action** on `'unknown'` verdicts.

### 2.5 Collapse vs Hide
`settings.mode` is global (`'collapse'` default). Every `'ai'` verdict, including `AiSList` matches, manual blocks, and Google AI Overview, follows the same mode; there are no per-source overrides. Hide happens only when `mode === 'hide'`.

---

## 3. Layer Specifications

### Layer 0: Platform Rules, `AiSList` & Manual Blocks
- **Google Search (`google.ts`):** Collapse/hide AI Overview blocks using the structural selector verified in `M2-T0` (`div[jsname="coFSxe"]`).
- **YouTube (`youtube.ts`):**
  - Loads `aislistCache` from `chrome.storage.local` at startup into a lowercase `Set<string>` of `@handle`s (`O(1)` lookup), and reloads on `chrome.storage.onChanged`. `background.ts` ONLY fetches and persists `aislistCache` via the 24h `chrome.alarms` sync (there is NO `CHECK_AISLIST` message).
  - Matches feed/search/channel cards and Shorts reels by their `/@handle` link. Cards without a blocklist match are not judged by thumbnails.
  - Native YouTube `"Altered or synthetic content"` disclosure is unverified on feed cards; detection stays on the blocklist.
- **Manual blocks (`X`, `Reddit`, `Facebook`):** The user can press `Mark as slop` on a collapsed item. The adapter sends `ADD_MANUAL_BLOCK` with the item's namespaced key (`x:@handle`, `reddit:u/author`, or the text hash on Facebook). `background.ts` persists it in `manualBlocklist`; adapters load it into a `Set` and collapse future matches with `{ layer: 0, score: 1, reason: 'manual:block' }`. The whitelist wins over a manual block. Marks are local and per-browser.

### Layer 1: Metadata Scanner & PL/EN Text Heuristics
- **Scope & Expectation:** Major platforms re-encode images and strip EXIF/PNG chunks on upload. Metadata scanning runs only on direct images on X, Reddit and Google results (`skipMetadata: true` on Facebook); expected wild hit rate is low. Measured 0 hits on 124 live images (see `docs/FINDINGS.md`).
- **Supported Formats (`metadata-scanner.ts`):** PNG (`tEXt`, `iTXt`, `zTXt`, `caBX`), JPEG (`APP1` EXIF/XMP, `APP11` JUMBF/C2PA), WebP (`EXIF`, `XMP `), IPTC/XMP `DigitalSourceType`. A C2PA manifest without an AI claim is treated as human.
- **PL + EN Heuristics (`text-heuristics.ts`):** Weighted multi-signal scoring; a single common phrase or bare em-dash must not push the score high. Verified against `tests/fixtures/text-pl.json` / `text-en.json` and the sealed holdout (false positives only).

### Layer 2: Removed
ONNX text/vision inference was implemented, benchmarked, and deliberately removed on 2026-11-25. The evidence, consequences and return conditions are in `docs/DECISIONS.md`. Do not reintroduce a model without meeting those conditions.

---

## 4. Collapse UI, Recycling & Adapters
- **Sibling Shadow DOM (`ui-wrapper.ts`):** Never reparent or wrap host framework elements. Insert `<slopshield-host>` adjacent to the target and hide the target via inline `display`. Track state in a `WeakMap<Element, ElementState>`.
- **Bar actions:** `Show`, `Not AI` (adds a whitelist key and restores the item), and `Mark as slop` (adds a manual block; shown only on adapters that support handle/hash keys). After marking, the button becomes disabled and reads `Marked`.
- **Virtualized list recycling (`x.ts`, `reddit.ts`):** Observe recycled containers; when a node represents a new post, detach/reset its bar and stale state before rescanning.
- **Adapters (`src/content/adapters/`):** `youtube.ts`, `google.ts`, `x.ts`, `reddit.ts`, `facebook.ts`. Prefer `data-testid`, ARIA roles and structure over obfuscated classes.
- **Keys:** Namespaced: `youtube:@name`, `youtube:video:<id>`, `x:@name`, `reddit:u/name`, `facebook:<text-hash>`, `hash:<sha1>`. The same key form is used for whitelist and manual blocks.
- **YouTube manual marks:** the player flag button (`.ytp-right-controls-right`, verified 2026-11-27) writes `youtube:video:<id>` or `youtube:@handle` to `manualBlocklist`. Matching cards are removed outright, no bar; a marked watch page hides the player and metadata and shows a notice with `Show anyway`. The whitelist still wins.

---

## 5. Message Contracts & Routing (`src/shared/messages.ts`)

Every message carries `target: 'background' | 'offscreen'`. Content scripts, popup and options send `target: 'background'`; `background.ts` forwards `ANALYZE_IMAGE` and `OFFSCREEN_STATUS` to the offscreen document with `target: 'offscreen'`, creating it lazily. Each listener ignores messages whose `target` is not its own.

- `ANALYZE_IMAGE`: `{ type, target, id, url, surface, skipMetadata? }` → `Verdict` (Layer 1 only).
- `OFFSCREEN_STATUS`: `{ type, target }` → `{ ready, backend: 'none' }`. `background.ts` answers directly when no offscreen document exists and does not create one just to answer.
- `FORCE_REFRESH_AISLIST`: → `{ ok, count?, error? }`
- `ADD_WHITELIST` / `REMOVE_WHITELIST`: `{ key }` → `{ ok }`
- `ADD_MANUAL_BLOCK` / `REMOVE_MANUAL_BLOCK`: `{ key }` → `{ ok }`
- `INCREMENT_STATS`: `{ module, count?, kind?: 'blocked' | 'scanned' }` → `{ ok }` (background batches writes, 2 s debounce; `blocked` is the default)
- `RESET_STATS`: → `{ ok }` (drops queued increments before writing zeros)
- `IMPORT_DATA`: `{ whitelist: string[], manualBlocklist: string[] }` → `{ ok, addedWhitelist, addedManualBlocklist, error? }`. The background sanitizes keys against the namespaced forms, dedupes and merges; it never removes existing keys.

---

## 6. Storage Schema (`chrome.storage.local`)

- `settings`: `{ enabled: boolean, threshold: number, mode: 'collapse' | 'hide', modules: { youtubeAiSList, xBlocklist, googleAiOverview, metadata, textHeuristics } }`
- `aislistCache`: `{ updatedAt: number, handles: string[], count: number, sourceUrl: string, lastError?: string }`
- `xslopCache`: `{ updatedAt: number, handles: string[], count: number, sourceUrl: string, license: string, attribution: string, lastError?: string }`
- `whitelist`: `{ keys: string[] }` — keys the user marked as not AI.
- `manualBlocklist`: `{ keys: string[] }` — keys the user marked as slop.
- `stats`: `{ blockedTotal, blockedByModule, scannedTotal, scannedByModule }`, all numbers keyed by the same module names. `scanned*` counts items that reached a verdict (blocked or not); a module with zero scans means its adapter sees no items.
- **Write ownership:** only `background.ts` writes `whitelist`, `manualBlocklist`, `stats` and `aislistCache`. Content scripts read storage and mutate via messages. Settings are written by popup/options, with serialized read-modify-write cycles.

---

## 7. Error Handling & Resilience

- **Failed `AiSList` fetch:** Keep the existing cache, record `lastError`, schedule retry with exponential backoff (15m → 1h → 6h → 24h).
- **Image fetch failure:** Return `unknown` with `fetch:failed`; negative-cache the URL for 10 minutes.
- **Offscreen document crash / disconnect:** Recreate `offscreen.html` once and retry; if the retry fails, return `unknown` with `offscreen:unavailable`.
- **Storage write races:** All read-modify-write cycles for settings, whitelist, manual blocks and stats are serialized.

---

## 8. Live Verification Method (`M2-T0`, `M3-T0`)

- Live checks run over the **Chrome DevTools Protocol** against the owner's Chrome profile (`--remote-debugging-port`). The profile is read-only: no posts, reactions or account changes.
- Check both **EN and PL** UI languages for YouTube and Google.
- Record in `docs/FINDINGS.md`: date, URL pattern, selector(s), fallback(s), and a trimmed `outerHTML` sample with names, handles of private persons, tokens and cookies stripped.
- Prefer `data-*`, ARIA and structure over class names. Note selectors that depend on localized text.
- If a surface cannot be reached, mark it **`BLOCKED`** and ask the owner for HTML dumps; never guess.
