# Technical Specification — SlopShield

## 1. Chrome Manifest V3 Specification (`public/manifest.json`)

- **`manifest_version`:** `3`
- **`default_locale`:** `"en"` (supported: `public/_locales/en/messages.json`, `public/_locales/pl/messages.json`)
- **`permissions`:**
  - `"offscreen"` — run WebGPU/WASM inference inside `offscreen.html`
  - `"storage"` — settings, `aislistCache`, whitelist, stats in `chrome.storage.local`
  - `"unlimitedStorage"` — allow caching `AiSList` and model data without low quota eviction
  - `"alarms"` — 24h `AiSList` refresh and offscreen 5-minute idle timeout
- **`host_permissions`:**
  - `AiSList` source: `https://raw.githubusercontent.com/Override92/AiSList/*` *(path scope confirmed or corrected in `M2-T0`; do NOT widen to all of `raw.githubusercontent.com`)*
  - Hugging Face models & LFS redirects: `https://huggingface.co/*`, `https://*.hf.co/*`, `https://*.huggingface.co/*` *(exact redirect hosts verified during `M4-T0`)*
  - Platform image CDNs (for offscreen `credentials: 'omit'` fetch):
    - `https://i.ytimg.com/*`, `https://yt3.ggpht.com/*` (YouTube)
    - `https://pbs.twimg.com/*` (X/Twitter)
    - `https://i.redd.it/*`, `https://preview.redd.it/*`, `https://external-preview.redd.it/*` (Reddit)
    - `https://*.fbcdn.net/*` (Facebook)
    - `https://media.licdn.com/*` (LinkedIn)
    - `https://encrypted-tbn0.gstatic.com/*` (Google Search thumbnails; additional hosts verified in `M2-T0` / `M3-T0`)
- **`content_scripts`:** Separate self-contained IIFE entries per platform:
  - `content/youtube.js` → `["https://www.youtube.com/*"]`
  - `content/google.js` → `["https://www.google.com/search*", "https://www.google.pl/search*"]` *(ccTLD scope verified in `M2-T0`)*
  - `content/x.js` → `["https://x.com/*", "https://twitter.com/*"]`
  - `content/reddit.js` → `["https://www.reddit.com/*"]`
  - `content/facebook.js` → `["https://www.facebook.com/*"]`
  - `content/linkedin.js` → `["https://www.linkedin.com/*"]`
- **`background`:** `{ "service_worker": "background.js", "type": "module" }`
- **`action`:** `{ "default_popup": "popup.html" }`
- **`options_ui`:** `{ "page": "options.html", "open_in_tab": true }`
- **`content_security_policy`:**
  `{ "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" }`
- **`web_accessible_resources`:** Only `wasm/*` if needed by extension contexts (do NOT expose internal scripts broadly to arbitrary web pages).

---

## 2. Unified Verdict & Threshold Model

### 2.1 Unified Result Type (`src/shared/types.ts`)
All detection layers and runtime messages return:
```ts
export type Verdict = {
  label: 'ai' | 'human' | 'unknown';
  score: number;        // Normalized 0.00 .. 1.00
  layer: 0 | 1 | 2;
  reason: string;       // e.g. 'aislist:handle', 'metadata:comfyui', 'heuristic:pl-slop', 'onnx:vision'
};
```

### 2.2 User Sensitivity (`settings.threshold`)
- Default: **`0.80`**, allowed range: **`0.50 – 0.95`**.

### 2.3 Text Decision Funnel
Layer 1 heuristics are cheap and pure, so they run **in the content script**. Only Layer 2 requests cross to the offscreen document via `ANALYZE_TEXT`.

0. **Language & module gating:**
   - Language = `langHint` if the adapter provides one, otherwise `detectLanguage(text)` from `src/modules/language-detect.ts` (stopword/character based; returns `'pl' | 'en' | 'unknown'`). `'unknown'` follows the Polish path (Layer 1 only).
   - `textHeuristics` and `textOnnx` both off → `{ label: 'unknown', score: 0, layer: 1, reason: 'text:modules-off' }`, stop.
   - `textHeuristics` off, `textOnnx` on → skip steps 1-3. If English, `text.length >= 120` → Layer 2 decides (step 4a). Otherwise `{ label: 'unknown', score: 0, layer: 1, reason: 'text:not-eligible' }`.
1. Compute `heuristicScore` (0.00 - 1.00) in `src/modules/text-heuristics.ts` (Layer 1).
2. If `heuristicScore < 0.45` → `{ label: 'human', score: heuristicScore, layer: 1, reason: 'heuristic:below-floor' }` and **stop**.
3. If `heuristicScore >= Math.max(settings.threshold, 0.85)` → `{ label: 'ai', score: heuristicScore, layer: 1, reason }` and **stop**.
4. Otherwise (`0.45 <= heuristicScore < Math.max(settings.threshold, 0.85)`):
   - **4a.** If language is `en`, `text.length >= 120`, and `settings.modules.textOnnx === true` → send `ANALYZE_TEXT` to Layer 2 (`offscreen/text.ts`). Final verdict uses `layer2Score`: `>= settings.threshold` → `'ai'`, else `'human'`.
     If Layer 2 is unavailable (models missing, timeout, offscreen error) → fall back to 4b.
   - **4b.** Otherwise (Polish/unknown, `< 120` chars, `textOnnx` disabled, or Layer 2 unavailable) → Layer 1 heuristic decides: `heuristicScore >= settings.threshold` → `'ai'`, else `'human'`.

### 2.4 Image Decision Funnel
1. Content script skips tiny icons/avatars (`< 120x120px`), SVGs, and whitelisted items, then sends `ANALYZE_IMAGE` (with `skipMetadata: true` for YouTube thumbnails, Facebook, LinkedIn, or when `settings.modules.metadata === false`).
2. `offscreen` obtains bytes **once**: `data:` URLs are decoded directly; others fetched with `credentials: 'omit'`. Bytes go into a short-lived in-memory cache (e.g., max 50 items / 32 MB / 5-min TTL). On fetch failure → `{ label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' }` and negative-cache that URL for 10 minutes (no retry loop).
3. **Layer 1 (`metadata-scanner.ts`, unless `skipMetadata`):**
   - Strong AI markers (PNG chunks `parameters`/`prompt`/`workflow` from ComfyUI/A1111/NovelAI; IPTC/XMP `DigitalSourceType = trainedAlgorithmicMedia`; C2PA claim explicitly asserting AI generation) → `{ label: 'ai', score: 0.99, layer: 1, reason }`, **stop**.
   - C2PA / `caBX` / `jumb` manifest present **without** an AI generation claim (e.g., camera-signed photo) → `{ label: 'human', score: 0.05, layer: 1, reason: 'c2pa:provenance-present' }` and **stop** (Layer 2 is NOT run).
   - No markers → continue.
4. **Layer 2 (`vision.ts`)** only if `settings.modules.visionOnnx === true`:
   - Models not downloaded → `{ label: 'unknown', score: 0, layer: 2, reason: 'onnx:models-missing' }`.
   - Otherwise run ONNX vision inference on cached bytes (`ImageBitmap` -> `OffscreenCanvas`): `score >= settings.threshold` → `'ai'`, else `'human'`. Per-request timeout 15 s → `{ label: 'unknown', score: 0, layer: 2, reason: 'onnx:timeout' }`.
5. If neither layer produced a verdict (Layer 1 clean and `visionOnnx` off) → `{ label: 'unknown', score: 0, layer: 1, reason: 'metadata:no-markers' }`.
6. Content scripts take **no action** on `'unknown'` verdicts.

### 2.5 Collapse vs Hide
`settings.mode` is global (`'collapse'` default). Every `'ai'` verdict, including `AiSList` matches and Google AI Overview, follows the same mode; there are no per-source overrides. Hide happens only when `mode === 'hide'`.

---

## 3. Layer Specifications

### Layer 0: Platform Rules & `AiSList`
- **Google Search (`google.ts`):** Collapse/hide AI Overview blocks using language-independent structural selectors verified in `M2-T0` (with PL/EN fallback heading matches only if required).
- **YouTube (`youtube.ts`):**
  - `youtube.ts` loads `aislistCache` from `chrome.storage.local` at startup into a lowercase `Set<string>` of `@handle`s (`O(1)` lookup), and reloads automatically on `chrome.storage.onChanged`. `background.ts` ONLY fetches and persists `aislistCache` via 24h `chrome.alarms` (there is NO `CHECK_AISLIST` message).
  - Exact `Override92/AiSList` branch, raw URL, line format, and live YouTube card selectors (e.g. `yt-lockup-view-model` vs `ytd-rich-item-renderer`) must be verified and recorded in `docs/FINDINGS.md` during `M2-T0`.
  - Native YouTube `"Altered or synthetic content"` disclosure is treated as unverified on feed cards; restrict detection strictly to surfaces confirmed in `M2-T0` (using language-independent attributes or PL+EN labels).
  - Cards without an `AiSList` `@handle` match fall through to Layer 2 thumbnail scanning (`skipMetadata: true`) when `visionOnnx` is enabled.

### Layer 1: Metadata Scanner & PL/EN Text Heuristics
- **Scope & Expectation:** Major social platforms (X, Facebook, LinkedIn, YouTube, and often Reddit) re-encode images and strip EXIF/PNG chunks on upload. Therefore, Layer 1 metadata scan runs **only** on direct image posts on **X**, **Reddit**, and **Google results** (`skipMetadata: true` on YouTube thumbnails, Facebook, LinkedIn), and its expected wild hit rate is low (`M3-T8` logs real hit rates in dev mode).
- **Supported Formats (`metadata-scanner.ts`):**
  - **PNG:** `tEXt`, `iTXt`, `zTXt` (`parameters`, `prompt`, `workflow`, `ComfyUI`, `Automatic1111`, `NovelAI`), and `caBX` (C2PA).
  - **JPEG:** `APP1` (EXIF/XMP) and `APP11` (JUMBF/C2PA).
  - **WebP:** RIFF `EXIF` and `XMP ` chunks (+ JUMBF/C2PA if present).
  - **XMP / IPTC:** Parse `DigitalSourceType` for `trainedAlgorithmicMedia` (`score: 0.99`).
  - **C2PA Claim Parsing:** Inspect manifest/claim payload; presence of `c2pa`/`jumb`/`caBX` alone is NOT treated as AI.
- **PL + EN Heuristics (`text-heuristics.ts`):**
  - Weighted multi-signal scoring (single common phrases like `"Podsumowując"`, `"Warto zauważyć"`, or bare Polish em-dashes `—` must NOT independently push score high; require combinations of structural tells, emoji-bullet spam, paired `**Title:**` list templates, and LLM clichés).
  - Verified against `tests/fixtures/text-pl.json` and `tests/fixtures/text-en.json` (>=30 human and >=30 AI samples per language).

### Layer 2: Offscreen AI Engine (`src/offscreen/`)
- **Lifecycle:** Single offscreen document (`offscreen.html`), `reasons: ['WORKERS']`, created lazily by `background.ts` on first AI request or explicit model download. Closed automatically after **5 minutes** of inactivity; models reload from Cache API on next demand.
- **Communication Note:** Offscreen documents have `chrome.runtime` access only (no `chrome.storage`). Cache status, download progress, active backend (`webgpu` | `wasm`), and errors must be sent via `chrome.runtime` messages.
- **Timeouts:** Every Layer 2 request has a 15-second timeout (single-threaded WASM on older CPUs can be slow). On timeout return an `'unknown'` verdict (`onnx:timeout`); the queue slot (max 2 concurrent) is released.
- **Single ORT & Local WASM Configuration:**
  - Enforce one shared `onnxruntime-web` version via `package.json` `overrides` and Vite `resolve.alias`.
  - Copy `.wasm` and `.mjs` files (including `.jsep` WebGPU variants) to `public/wasm/`.
  - Set BOTH `ort.env.wasm.wasmPaths = chrome.runtime.getURL('wasm/')` AND Transformers.js `env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL('wasm/')`.
  - Force `numThreads = 1` on both (`ort.env.wasm.numThreads = 1`, `env.backends.onnx.wasm.numThreads = 1`) to avoid COOP/COEP headers.
  - Set Transformers.js `env.allowLocalModels = false`, `env.allowRemoteModels = true`, `env.useBrowserCache = true`.
- **Models (exact URLs, sizes, licenses, and tensor configs verified in `M4-T0`):**
  - **Vision (`vision.ts`):** Target `PatrickKillinni/clearsnap-detector` (`clearsnap_siglip_w8.onnx` or `M4-T0`-verified INT8/FP32 file). Input dimensions, `mean`/`std` normalization, and output label index mapping MUST be read from model config during `M4-T0` and recorded in `docs/FINDINGS.md` (do not assume ImageNet stats).
  - **Text (`text.ts`):** Target `onnx-community/tmr-ai-text-detector-ONNX` via `@huggingface/transformers` with `dtype: 'q8'` (int8) and `{ device: 'webgpu' }` → `'wasm'` fallback.

---

## 4. Collapse UI, Recycling & Adapters
- **Sibling Shadow DOM (`ui-wrapper.ts`):** Never reparent or wrap host framework elements. Insert a Shadow DOM host (`<slopshield-host>`) adjacent to the target element and hide the target via CSS/class. Track target state in a `WeakMap<Element, ElementState>`.
- **Virtualized List Recycling (`x.ts`, `reddit.ts`):** Observe recycled containers (via `MutationObserver` on identity attributes/hrefs/text digest). When a recycled node represents a new post, detach/reset its sibling Shadow DOM bar and clear stale state before re-scanning.
- **Per-Platform Adapters (`src/content/adapters/`):** Separate files for `youtube.ts`, `google.ts`, `x.ts`, `reddit.ts`, `facebook.ts`, `linkedin.ts`. Prefer `data-testid`, ARIA `role`, semantic structure, and attributes over obfuscated CSS classes (especially Facebook).
- **Whitelist Keys:** Always namespaced: `platform:handle` (e.g. `youtube:@name`, `x:@name`, `reddit:u/name`, `facebook:id`, `linkedin:slug`) or `hash:<sha1>`.

---

## 5. Message Contracts & Routing (`src/shared/messages.ts`)

Typed discriminated unions. **Every message carries `target: 'background' | 'offscreen'`.**

Routing rules:
- Content scripts, popup, and options send with `target: 'background'`.
- `background.ts` handles its own messages and forwards offscreen-bound ones (`ANALYZE_IMAGE`, `ANALYZE_TEXT`, `DOWNLOAD_MODELS`, `CLEAR_MODEL_CACHE`, `OFFSCREEN_STATUS`) to the offscreen document with `target: 'offscreen'`, creating it lazily.
  - `OFFSCREEN_STATUS` exception: if the offscreen document does not exist yet, `background.ts` answers directly with `{ ready: false, backend: 'none', loadedModels: [], downloadState: 'idle' }` and does NOT create the offscreen document just to answer the popup. If the offscreen document exists, the query is forwarded to it.
- Each `chrome.runtime.onMessage` listener ignores messages whose `target` is not its own (all extension pages receive broadcasts). Async handlers return `true`.
- A unit test covers the router: a message with a foreign `target` is ignored.

Messages:
- `ANALYZE_IMAGE`: `{ type: 'ANALYZE_IMAGE', target, id: string, url: string, surface: 'youtube-thumb' | 'x' | 'reddit' | 'google' | 'facebook' | 'linkedin', skipMetadata?: boolean, visionOnnx?: boolean, threshold?: number }` → `Verdict` (runs Layer 1 then Layer 2 per §2.4). `visionOnnx` and `threshold` are optional transport fields injected by `background.ts` from `settings` before forwarding, because the offscreen document has no `chrome.storage` access.
- `ANALYZE_TEXT`: `{ type: 'ANALYZE_TEXT', target, id: string, text: string, langHint?: 'pl' | 'en', textOnnx?: boolean, threshold?: number }` → `Verdict` (**Layer 2 only**; Layer 1 heuristics run in the content script). `textOnnx` and `threshold` are injected by `background.ts` the same way.
- `OFFSCREEN_STATUS`: `{ type: 'OFFSCREEN_STATUS', target }` → `{ ready: boolean, backend: 'webgpu' | 'wasm' | 'none', loadedModels: string[], downloadState: 'idle' | 'downloading' | 'ready' | 'error', progress?: number, error?: string }` (popup polls this)
- `DOWNLOAD_MODELS`: `{ type: 'DOWNLOAD_MODELS', target, targets: ('vision' | 'text')[] }` → `{ ok: boolean, error?: string }`
- `CLEAR_MODEL_CACHE`: `{ type: 'CLEAR_MODEL_CACHE', target }` → `{ ok: boolean }`
- `FORCE_REFRESH_AISLIST`: `{ type: 'FORCE_REFRESH_AISLIST', target: 'background' }` → `{ ok: boolean, count?: number, error?: string }`
- `ADD_WHITELIST`: `{ type: 'ADD_WHITELIST', target: 'background', key: string }` → `{ ok: boolean }`
- `INCREMENT_STATS`: `{ type: 'INCREMENT_STATS', target: 'background', module: string, count?: number }` → `{ ok: boolean }` (background batches and serializes writes, e.g., 2 s debounce, to avoid cross-tab lost updates)

---

## 6. Storage Schema (`chrome.storage.local`)

- `settings`:
  ```ts
  {
    enabled: boolean,       // default: true
    threshold: number,      // default: 0.80, range: 0.50 .. 0.95
    mode: 'collapse' | 'hide', // default: 'collapse'
    modules: {
      youtubeAiSList: boolean,   // default: true
      googleAiOverview: boolean, // default: true
      metadata: boolean,         // default: true
      textHeuristics: boolean,   // default: true
      visionOnnx: boolean,       // default: false (lazy model opt-in)
      textOnnx: boolean          // default: false (lazy model opt-in)
    }
  }
  ```
- `aislistCache`: `{ updatedAt: number, handles: string[], count: number, sourceUrl: string, lastError?: string }`
- `whitelist`: `{ keys: string[] }` *(e.g. `youtube:@name`, `x:@name`, `hash:<sha1>`)*
- `stats`: `{ blockedTotal: number, blockedByModule: Record<string, number> }`
- **Write ownership:** only `background.ts` writes `whitelist`, `stats`, and `aislistCache`. Content scripts and the popup read storage and mutate via messages (`ADD_WHITELIST`, `INCREMENT_STATS`, `FORCE_REFRESH_AISLIST`). Settings are written by popup/options.

---

## 7. Error Handling & Resilience

- **Failed `AiSList` fetch:** Keep existing `aislistCache` intact, record `lastError`, and schedule retry with exponential backoff via `chrome.alarms` (e.g., 15m → 1h → 6h, capped at 24h).
- **Failed or partial model download:** Catch fetch/Cache API failures, discard partial/corrupted Cache API entries, report `'error'` state with message to Popup (`OFFSCREEN_STATUS`), and allow manual retry or cache clear.
- **WebGPU initialization failure:** Catch adapter/session creation errors in `vision.ts` / `text.ts`, fall back automatically to `wasm` (`numThreads = 1`), and surface active backend (`WebGPU` vs `WASM`) in Popup badge.
- **Offscreen document crash / disconnect:** If `background.ts` receives a channel-closed / receiving-end-does-not-exist error during `ANALYZE_IMAGE` or `ANALYZE_TEXT`, recreate `offscreen.html` once and retry the request once; if retry fails, return `{ label: 'unknown', score: 0, layer: 2, reason: 'offscreen:unavailable' }`.

---

## 8. Live Verification Method (`M2-T0`, `M3-T0`, `M4-T0`)

- Live-site checks are performed by the implementing agent over the **Chrome DevTools Protocol** (CDP) against the owner's Chrome profile (`--remote-debugging-port`), where login is required (X, Facebook, LinkedIn; Reddit as needed). The profile is read-only: no posts, reactions, or account changes.
- Check both **EN and PL** browser/site UI languages for YouTube and Google (labels and headings differ).
- For every surface record in `docs/FINDINGS.md`: date, URL pattern, selector(s) chosen, fallback selector(s), and a trimmed `outerHTML` sample (strip names, handles of private persons, tokens, and cookies).
- Prefer `data-*` attributes, ARIA roles, and structure over class names. Note any selector that depends on localized text.
- If a surface cannot be reached (login wall, anti-bot, UI language unavailable), mark it **`BLOCKED`** in `docs/FINDINGS.md` and ask the owner for HTML dumps. Never fill the gap from memory.
- Re-run the relevant verification task if an adapter stops matching after a site update.
