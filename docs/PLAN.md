# Implementation Plan — SlopShield

Work strictly phase by phase. Do not start Phase N+1 until every acceptance criterion of Phase N passes. Record all live verification outputs in `docs/FINDINGS.md`. Live-site verification uses CDP per `SPEC.md` §8. Facebook is optional and comes last (`M3-T9`); LinkedIn is not implemented.

## Phase 1: MV3 Skeleton, Vite IIFE Build, Shadow DOM UI & Minimal Popup

- **M1-T1:** Initialize `package.json` (Vitest, TypeScript, Vite), `tsconfig.json`, and the multi-pass `scripts/build.mjs` + `vite.config.ts`:
  - Each content script adapter (`youtube.ts`, `google.ts`, `x.ts`, `reddit.ts`, `facebook.ts`) as its own **self-contained IIFE bundle** (`dist/content/<site>.js`).
  - `src/background/background.ts` as an ES module (`dist/background.js`).
  - `offscreen.html`, `popup.html` and `options.html` as standard Vite HTML entries.
  - Copy `public/manifest.json` and `_locales/en`, `_locales/pl`.
- **M1-T2:** Create `src/shared/types.ts` (unified `Verdict`), `src/shared/messages.ts`, and `src/shared/storage.ts` with default settings (`threshold = 0.80`). Every message carries `target` (`SPEC.md` §5).
- **M1-T3:** Implement `src/content/ui-wrapper.ts` using **adjacent sibling Shadow DOM host** insertion + target hiding (no reparenting), state in a `WeakMap<Element, ElementState>`, and cleanup for recycled nodes. Bar displays reason/score + `Show` + `Not AI`.
- **M1-T4:** Implement `src/content/viewport-queue.ts` (`IntersectionObserver` + `MutationObserver`, concurrency limit = 2, deduplication cache).
- **M1-T5:** Implement minimal `src/popup/popup.html` + `popup.ts` with a master toggle persisted to `chrome.storage.local`, localized via `chrome.i18n`.
- **Acceptance Criteria:**
  - `npx tsc --noEmit`, `npm test`, `npm run build` succeed.
  - Loading `dist/` unpacked produces zero manifest/CSP errors.
  - Popup opens in browser language, toggles master state, and the state persists.

## Phase 2: Layer 0 — YouTube `AiSList` & Google AI Overview

- **M2-T0 (Verification):** Inspect `Override92/AiSList` and live YouTube + Google Search DOM in EN and PL. Record exact source URL/format/count and verified selectors in `docs/FINDINGS.md`.
- **M2-T1:** Implement `src/modules/aislist.ts` (parser + URL config) and the 24h `chrome.alarms` sync with exponential backoff; store `aislistCache` in `chrome.storage.local` (never committed).
- **M2-T2:** Implement `youtube.ts`: load the cache into a `Set<string>`, reload on `storage.onChanged`, match cards by `/@handle`, collapse via the viewport queue, support Shorts overlays and channel tabs.
- **M2-T3:** Implement `google.ts` using the verified AI Overview selector.
- **M2-T4:** Vitest coverage for the parser and backoff.
- **Acceptance Criteria:**
  - Tests and build pass.
  - `Set` build from cache is `< 100 ms` (measured).
  - Long-task delta against the extension disabled is measured and recorded (YouTube alone exceeds 50 ms tasks).

## Phase 3: Layer 1 — Metadata Scanner, PL/EN Heuristics, Offscreen Plumbing & Social Adapters

- **M3-T0 (Verification):** Inspect live X, Reddit, Facebook DOM and image CDN hosts; record selectors and recycling behaviour in `docs/FINDINGS.md`.
- **M3-T1:** Implement `metadata-scanner.ts` for PNG/JPEG/WebP, IPTC/XMP and C2PA.
- **M3-T2:** Implement `language-detect.ts` and `text-heuristics.ts` with weak, combinable PL/EN signals.
- **M3-T3:** Create fixtures (30 human + 30 AI per language), tests, `tests/holdout.test.ts` and `npm run test:holdout` (aggregates only; excluded from `npm test`). Never create the sealed holdout.
- **M3-T4:** Offscreen lifecycle (`reasons: ['WORKERS']`, 5-minute idle close, crash retry), `target` router, `INCREMENT_STATS` serialization, `offscreen.ts` Layer 1 handler, and `image-fetcher.ts` (`credentials: 'omit'`, byte cache, negative cache). No ONNX imports.
- **M3-T5–T7:** `shared.ts` + `x.ts`, `reddit.ts`, and Google result images.
- **M3-T8 (Measurement):** Log Layer 1 image hit rates in dev mode on >= 20 real posts per surface.
- **M3-T9 (Optional, last):** Facebook adapter (text heuristics + whitelist, `skipMetadata: true`). LinkedIn is not implemented.
- **M3-T10 (Holdout gate):** Check that `tests/fixtures/text-pl-holdout.json` exists (existence only) and run `npm run test:holdout`; report aggregates. If missing, stop and ask the owner; never fabricate it.
- **Acceptance Criteria:**
  - `npm test` passes; metadata mocks score 0.99 (AI marker) and 0.05 (camera C2PA).
  - Heuristics on fixtures at 0.80: 0 human flagged, >= 95% human below 0.45, >= 60% AI flagged per language.
  - Holdout: 0 flagged at 0.80, reported by `tricky`.
  - Foreign-`target` messages are ignored.
  - `ANALYZE_IMAGE` returns a Layer 1 verdict without loading any model code; killing offscreen triggers one recreate + retry.

## Phase 4: Layer 2 — REMOVED

Layer 2 (ONNX vision/text) was implemented, passed fault injection, then failed the quality benchmark and was deleted on 2026-11-25. Evidence and return conditions: `docs/DECISIONS.md`. The last working implementation is tagged `layer2-last-working`. Do not rebuild it without meeting those conditions.

## Phase 5: Complete Popup, Options Page, Whitelist & Documentation

- **M5-T1:** Full popup: module toggles, threshold slider (`0.50–0.95`, default `0.80`), global collapse vs hide, blocked counter, options link. No model controls or backend badge.
- **M5-T2:** Options: view/remove whitelist entries, view/remove manual blocks, force-refresh `AiSList` with status/error, reset stats, `CC BY-NC 4.0` attribution.
- **M5-T3:** `README.md`: architecture, unpacked install, zero-telemetry guarantee, honest scope, non-commercial notice, AiSList attribution, project license (`TBD by owner`).
- **Manual blocks:** `Mark as slop` on a collapsed item writes a namespaced key to `manualBlocklist`; future matches collapse with `manual:block`. Whitelist wins. Removal is available in options.
- **Acceptance Criteria:**
  - `npx tsc --noEmit`, `npm test`, `npm run build` pass.
  - Popup and options work in PL and EN; settings persist; whitelist removal, manual block removal and stats reset work in the loaded `dist/`.
  - Manifest contains only the permissions and hosts listed in `SPEC.md` §1.
