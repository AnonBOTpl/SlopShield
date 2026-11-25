# Implementation Plan — SlopShield

Work strictly phase by phase. Do not start Phase N+1 until every acceptance criterion of Phase N passes. Record all live verification outputs in `docs/FINDINGS.md`. Live-site verification uses CDP per `SPEC.md` §8. Facebook is optional and comes last (see `M3-T9`); LinkedIn is not implemented.

## Phase 1: MV3 Skeleton, Vite IIFE Build, Shadow DOM UI & Minimal Popup

- **M1-T1:** Initialize `package.json` (with Vitest, TypeScript, Vite, single-pinned `onnxruntime-web` override), `tsconfig.json`, and concrete multi-pass `scripts/build.mjs` + `vite.config.ts`:
  - Build each content script adapter (`youtube.ts`, `google.ts`, `x.ts`, `reddit.ts`, `facebook.ts`, `linkedin.ts`) as its own **self-contained IIFE bundle** (`dist/content/<site>.js`).
  - Build `src/background/background.ts` as an **ES module** (`dist/background.js`).
  - Build `offscreen.html`, `popup.html`, and `options.html` as standard Vite HTML entries.
  - Copy `public/manifest.json` (with `offscreen`, `storage`, `unlimitedStorage`, `alarms`, `host_permissions`, CSP `'wasm-unsafe-eval'`) and `_locales/en`, `_locales/pl`. The ORT `.wasm`/`.mjs` runtime files are copied by `scripts/build.mjs` from `node_modules/onnxruntime-web/dist` into `dist/wasm/`, not committed under `public/wasm/`.
- **M1-T2:** Create `src/shared/types.ts` (including unified `Verdict`), `src/shared/messages.ts`, and `src/shared/storage.ts` with default settings (`threshold = 0.80`). Every message type carries `target` (`SPEC.md` §5).
- **M1-T3:** Implement `src/content/ui-wrapper.ts` using **adjacent sibling Shadow DOM host** insertion + target hiding (no DOM reparenting), state tracked in a `WeakMap<Element, ElementState>`, and cleanup hook for recycled nodes. Bar displays localized reason/score + `[Show]` + `[Not AI]`.
- **M1-T4:** Implement `src/content/viewport-queue.ts` (`IntersectionObserver` + `MutationObserver`, concurrency limit = 2, deduplication cache).
- **M1-T5:** Implement minimal `src/popup/popup.html` + `src/popup/popup.ts` using `chrome.i18n` with master enable/disable toggle persisted to `chrome.storage.local`.
- **Acceptance Criteria:**
  - `npx tsc --noEmit`, `npm test`, and `npm run build` succeed cleanly.
  - Loading `dist/` unpacked in `chrome://extensions` produces zero manifest/CSP errors.
  - Popup opens in browser UI language (PL or EN), toggles master state, and state persists across browser restart.

## Phase 2: Layer 0 — YouTube `AiSList` & Google AI Overview

- **M2-T0 (Verification, `browser-use`, `SPEC.md` §8):** Inspect `Override92/AiSList` on GitHub and live YouTube + Google Search DOM in both **EN and PL** UI. Record in `docs/FINDINGS.md`:
  - Exact branch, raw URL(s), file format, and real handle count of `AiSList`.
  - Live YouTube card selectors (Home, Search, Watch sidebar, Shorts — e.g. `yt-lockup-view-model` / `ytd-*`), how `/@handle` links appear, and whether `"Altered or synthetic content"` appears on feed cards or only on the watch page.
  - Live Google Search AI Overview container selectors (language-independent structure + PL/EN fallback heading if needed) and thumbnail/image CDN hosts.
- **M2-T1:** Implement `src/modules/aislist.ts` (parser + URL config from `M2-T0`) and `background.ts` 24h `chrome.alarms` sync with exponential backoff retry on fetch failure; store `aislistCache` in `chrome.storage.local` (never committed to repo).
- **M2-T2:** Implement `src/content/adapters/youtube.ts`: load `aislistCache` directly from `chrome.storage.local` into a `Set<string>` on init and reload on `chrome.storage.onChanged`. Match feed cards in `O(1)`; detect native `"Altered or synthetic content"` disclosure strictly on the surfaces confirmed in `M2-T0`.
- **M2-T3:** Implement `src/content/adapters/google.ts` using verified selectors from `M2-T0` to collapse/hide AI Overview blocks.
- **M2-T4:** Write Vitest unit tests for `aislist.ts` parser (comments, whitespace, duplicates, case normalization).
- **Acceptance Criteria:**
  - `npm test` and `npm run build` pass.
  - `Set<string>` build from cached `aislistCache` in `youtube.ts` completes in **`< 100 ms`** (measured via `performance.now()` dev log).
  - During a 30-second continuous scroll on YouTube Home recorded in Chrome DevTools Performance, the long-task delta versus the extension disabled is measured and recorded (YouTube itself exceeds 50 ms tasks, so the criterion is the attributable delta, not a literal zero).

## Phase 3: Layer 1 — Metadata Scanner, PL/EN Heuristics, Offscreen Plumbing & Social Adapters

- **M3-T0 (Verification, `browser-use`, `SPEC.md` §8):** Inspect live DOM of X/Twitter and Reddit (and Facebook/LinkedIn if `M3-T9` is attempted): `data-testid`/ARIA/structural selectors, virtualized-list node recycling on X/Reddit, Facebook obfuscated-class workarounds, and exact image CDN hostnames. Record in `docs/FINDINGS.md`.
- **M3-T1:** Implement `src/modules/metadata-scanner.ts` parsing PNG (`tEXt`, `iTXt`, `zTXt`, `caBX`), JPEG (`APP1` EXIF/XMP, `APP11` JUMBF/C2PA), WebP (`EXIF`, `XMP ` RIFF chunks), and IPTC/XMP `DigitalSourceType = trainedAlgorithmicMedia` (`0.99`). C2PA manifest presence without an AI claim returns `'human'` (`score: 0.05`, `reason: 'c2pa:provenance-present'`).
- **M3-T2:** Implement `src/modules/language-detect.ts` (PL/EN/unknown) and `src/modules/text-heuristics.ts` with weighted multi-signal PL and EN rules aligned with `SPEC.md` §2.3 (no standalone high penalties for Polish em-dashes or isolated common phrases).
- **M3-T3:** Create fixtures `tests/fixtures/text-pl.json` and `tests/fixtures/text-en.json` (**>= 30 human and >= 30 AI samples per language**, marked in `tests/fixtures/README.md` as synthetic/author-curated, extensible by the owner) and Vitest tests for `metadata-scanner.ts` (PNG, JPEG, WebP, C2PA camera vs AI claim), `language-detect.ts`, and `text-heuristics.ts`. Do NOT create `text-pl-holdout.json`: it is a sealed set of real, dated Polish human texts collected by a separate session and placed by the owner. Instead create `tests/holdout.test.ts` + `npm run test:holdout` (excluded from `npm test`, skipped if the file is absent) that prints aggregates only (see `AGENTS.md` sealed-holdout rule) and add `tests/fixtures/text-pl-holdout.json` to `.gitignore`.
- **M3-T4 (Offscreen plumbing, no ONNX):** In `background.ts` implement the lazy offscreen lifecycle (`reasons: ['WORKERS']`, 5-minute idle auto-close via `chrome.alarms`, crash detection + single recreate/retry) and the `target`-based message router (`SPEC.md` §5), including `INCREMENT_STATS` with serialized writes. In `src/offscreen/` implement `offscreen.ts` (router + `OFFSCREEN_STATUS` with `backend: 'none'`) and `image-fetcher.ts` (single fetch, `credentials: 'omit'`, `data:` URLs, byte cache, 10-minute negative cache). `ANALYZE_IMAGE` runs Layer 1 per `SPEC.md` §2.4 (Layer 2 steps return `'unknown'` until Phase 4). No ONNX/Transformers imports yet.
- **M3-T5:** Implement `src/content/adapters/shared.ts` and `x.ts` (text via Layer 1 funnel, images via `ANALYZE_IMAGE`), with namespaced whitelist keys (`platform:handle` / `hash:<sha1>`) and recycling cleanup.
- **M3-T6:** Implement `reddit.ts` (same pattern as `x.ts`).
- **M3-T7:** Extend `google.ts` so Google results images use `ANALYZE_IMAGE` (`surface: 'google'`).
- **M3-T8 (Measurement, `browser-use`):** Add dev-mode hit-rate logging for Layer 1 image metadata; test on >= 20 real posts each for X, Reddit, and Google results and record actual hit rates in `docs/FINDINGS.md`.
- **M3-T9 (Optional, do last):** Implement `facebook.ts` (text heuristics + whitelist; `skipMetadata: true`). LinkedIn is not implemented. May be deferred without blocking Phase 4.
- **M3-T10 (Holdout gate, owner action, do last):** After `M3-T1`...`M3-T8` (and `M3-T9` if attempted) are done and BEFORE declaring Phase 3 complete, check whether `tests/fixtures/text-pl-holdout.json` exists (existence only; do not open it). If it is missing, STOP: do not start Phase 4 and do not mark Phase 3 complete. Put this at the very top of your report: "I NEED FROM THE OWNER: copy `text-pl-holdout.json` into `tests/fixtures/`" and ask the owner to supply it. Once it exists, run `npm run test:holdout` and report the aggregates only. Proceed without it ONLY if the owner explicitly says to waive it; then record "holdout waived by owner" in `docs/FINDINGS.md`.
- **Acceptance Criteria:**
  - `npm test` passes; mock PNG/JPEG/WebP generator markers score `0.99`; mock camera C2PA without AI claim scores `0.05` (`label: 'human'`).
  - Heuristics on fixtures at default `threshold = 0.80`: **0** human samples flagged `'ai'` and **>= 95%** of human samples score `< 0.45`; **>= 60%** of AI samples are flagged by Layer 1 alone (per language); the rest route per `SPEC.md` §2.3.
  - `npm run test:holdout`, when the file exists: **0** samples flagged at `0.80`, reported separately for `tricky: true` and `tricky: false` (report only; never tune against it). Phase 3 is NOT complete until this has run; if the file is absent follow `M3-T10` (ask the owner; never silently skip).
  - Router unit test: a message with a foreign `target` is ignored by both listeners.
  - `ANALYZE_IMAGE` on a local mock image returns a Layer 1 `Verdict` without loading any ONNX code; killing the offscreen document triggers exactly one recreate + retry.

## Phase 4: Layer 2 — ONNX WebGPU + Transformers.js in the Offscreen Document

- **M4-T0 (Verification):** Inspect Hugging Face repositories `PatrickKillinni/clearsnap-detector` and `onnx-community/tmr-ai-text-detector-ONNX` plus exact `onnxruntime-web` `dist/` `.wasm`/`.mjs` filenames. Record in `docs/FINDINGS.md`: exact file URLs, sizes, licenses, redirect CDN hosts, vision input resolution, pixel normalization (`mean`/`std`), and output label index mapping.
- **M4-T1:** Bundle a single `onnxruntime-web` `.wasm`/`.mjs` set (incl. `.jsep`, `.asyncify`, `.jspi` WebGPU/WASM variants) by copying it from `node_modules` into `dist/wasm/` during the build, configure Vite `resolve.alias`, set BOTH `ort.env.wasm.wasmPaths` and `env.backends.onnx.wasm.wasmPaths` to `chrome.runtime.getURL('wasm/')`, force `numThreads = 1`, and set `allowLocalModels = false`, `allowRemoteModels = true`, `useBrowserCache = true`.
- **M4-T2:** Implement `src/offscreen/vision.ts` (verified `M4-T0` preprocessing/labels, `webgpu` -> `wasm` fallback, lazy Cache API download with progress, 15 s timeout) and plug it into the existing `ANALYZE_IMAGE` pipeline after Layer 1 (`SPEC.md` §2.4). Handle `DOWNLOAD_MODELS` / `CLEAR_MODEL_CACHE` for the vision model and report real backend via `OFFSCREEN_STATUS`.
- **M4-T3:** Implement `src/offscreen/text.ts` using `@huggingface/transformers` with `onnx-community/tmr-ai-text-detector-ONNX`, `dtype: 'q8'`, `webgpu` -> `wasm` fallback, lazy Cache API download, 15 s timeout, and handle `ANALYZE_TEXT`.
- **M4-T4:** Connect adapters (`youtube.ts` thumbnails, `x.ts`, `reddit.ts`, `google.ts`, plus `facebook.ts`/`linkedin.ts` if implemented) to Layer 2 per the `SPEC.md` funnels when ONNX modules are enabled. `'unknown'` verdicts cause no action; text Layer 2 failure falls back to the Layer 1 decision (`SPEC.md` §2.3, 4b).
- **Acceptance Criteria:**
  - Models do NOT download on fresh install; downloading starts only on user opt-in/trigger and persists across browser restarts in Cache API.
  - DevTools Network check confirms zero requests to `cdn.jsdelivr.net` or unapproved hosts.
  - Simulated WebGPU failure cleanly falls back to single-threaded `wasm` and updates `OFFSCREEN_STATUS` without crashing.
  - A Layer 2 request exceeding 15 s returns `'unknown'` (`onnx:timeout`), frees its queue slot, and (for text) falls back to the Layer 1 decision.

## Phase 5: Complete Popup, Options Page, Whitelist & Documentation

- **M5-T1:** Expand `src/popup/` with full module toggles, `settings.threshold` slider (`0.50–0.95`, default `0.80`), global collapse vs hide mode selector (no per-source overrides), active backend badge (`WebGPU` / `WASM` / `Idle`), model download/progress/retry UI, clear-cache button, and blocked counters.
- **M5-T2:** Implement `src/options/options.html` + `options.ts`: view/remove namespaced whitelist entries (`platform:handle`, `hash:<sha1>`), force-refresh `AiSList` + show `aislistCache` status/error, reset stats, and display explicit `CC BY-NC 4.0` attribution for `Override92/AiSList` plus model license notices from `M4-T0`.
- **M5-T3:** Write `README.md` covering architecture, local unpacked installation, zero-telemetry guarantee, non-commercial notice, `Override92/AiSList` `CC BY-NC 4.0` attribution, model attributions, and project license (`TBD by owner`).
- **Acceptance Criteria:**
  - `npx tsc --noEmit`, `npm test`, and `npm run build` pass with zero errors.
  - All checks in `.agents/skills/mv3-onnx-check/SKILL.md` pass on `dist/` loaded unpacked in Chrome.