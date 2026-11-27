# DEVLOG — SlopShield

Chronological, append-only work log. New entries go at the end; existing entries are never rewritten. Verified facts belong in `docs/FINDINGS.md`, not here.

## 2026-11-23 | Phase 1 (M1-T1 … M1-T5) | commity: a3b3916, b761c99, b6e207f, 6d6186d, d7e638b, 2e1b22e, d4b886c

**Zrobiono:** Scaffolded the MV3 extension: pinned dependencies, multi-pass Vite build (`scripts/build.mjs`), manifest with CSP and 13 host permissions, PL/EN locales, service worker stub, offscreen/options pages, shared types/messages/storage helpers, adjacent Shadow DOM collapse bar, viewport queue (max 2 concurrent), localized popup with persisted master toggle. `npx tsc --noEmit` exit 0, `npm test` 6/6, `npm run build` exit 0. Acceptance criteria "unpacked `dist/` loads without errors" and "popup PL/EN + toggle survives restart" were verified manually by the owner: **PASS**.

**Decyzje i powód:** Pinned `onnxruntime-web` to `1.31.0-dev.20260914-8d85527a0` (the version `@huggingface/transformers@4.3.2` depends on) instead of npm `latest` (`1.31.1`), plus an `overrides` entry, to keep one deduplicated ORT copy for Phase 4. Content script paths follow `PLAN.md` M1-T1 (`content/<site>.js`). Each HTML page builds from its own Vite root because Vite 8 / Rolldown rejects mutating the `bundle` object in `generateBundle`. Content-script and background stubs contain real minimal code (isolated-world `globalThis.__slopshieldAdapters` marker; `isForTarget`-guarded listener) because an empty stub minifies to a 0-byte bundle. `hide` mode hides the target without a bar, since `SPEC.md` defines the bar only for `collapse`. No `web_accessible_resources` yet: nothing needs to be reachable from web pages in Phase 1.

**Odstępstwa od dokumentacji:** Manifest and build use `content/<site>.js` while `SPEC.md` §1 named `youtube.js` etc.; SPEC §1 was corrected in this session. HTML entries are per-page Vite roots instead of a single build with a rename plugin (Rolldown limitation). `AGENTS.md` gained a `## Communication` section at the owner's request. Files owned by later phases (`README.md`, `tests/fixtures/*`, `holdout.test.ts`, ONNX code) were not created.

**Problemy / pytania otwarte:** Automated unpacked-load verification was impossible: branded Chrome `157.0.8103.79` ignores `--load-extension`, and Chrome for Testing is not installed. `dist/wasm/` holds only `.gitkeep` until `M4-T1`. `npm install` blocked postinstall scripts for `onnxruntime-node@1.30.0` and `protobufjs`; neither is bundled. `SPEC.md` §5 left `OFFSCREEN_STATUS` handling ambiguous when no offscreen document exists; clarified in this session (background answers `{ ready: false, backend: 'none', loadedModels: [], downloadState: 'idle' }` without creating the document). Open question for the owner: none.

**Następny krok:** Start Phase 2 with `M2-T0` verification of the `AiSList` source and live YouTube/Google DOM.

## 2026-11-23 | M2-T0 (verification) | commity: c1db62b

**Zrobiono:** Verified the AiSList source (branch `main`, blocklist 70,807 `@handle` entries, `!` comment lines, LF, no BOM) and the live DOM of YouTube (home, search, watch sidebar, shorts shelves) and Google AI Overview in PL and EN. Selectors, hosts and disclosure findings are recorded in `docs/FINDINGS.md`; sanitized dumps stay in the gitignored `tests/fixtures/dom-dumps/`.

**Decyzje i powód:** Read the DOM over CDP in the owner's logged-in Chrome instead of `browser-use` (not installed); the owner logged in once and the profile keeps sessions. Probed text matches and walked ancestor chains instead of guessing class names. The probe script was temporary and deleted after use.

**Odstępstwa od dokumentacji:** `SPEC.md` §8 names `browser-use`; CDP substitutes it. The Shorts feed page, the native "Altered or synthetic content" disclosure and `google.pl` were not observed; recorded as not verified rather than assumed.

**Problemy / pytania otwarte:** YouTube watch-sidebar cards expose no `a[href^="/@"]` in the sample, so `M2-T2` needs a fallback. Google AI Overview was sampled on three queries only; availability varies. No owner action needed.

**Następny krok:** Implement `M2-T1` (`aislist.ts` parser plus 24h sync in `background.ts`).

## 2026-11-23 | M2-T1 | commity: af5b0bd

**Zrobiono:** Added `src/modules/aislist.ts` (M2-T0 source URL, `!`-comment-aware parser, cache builder, backoff table 15m/1h/6h/24h) and the background sync: 24h `aislist-sync` alarm, one-shot `aislist-retry` alarm on failure, `FORCE_REFRESH_AISLIST` handler, and an initial/stale sync guarded by a pending retry. `writeAisListCache` added as the background-only writer.

**Decyzje i powód:** The retry attempt counter lives in memory; the pending retry alarm is the persisted guard, so a worker restart restarts backoff at 15 min instead of adding a storage key outside SPEC §6. Failed fetches keep existing handles and only set `lastError`. An empty parse result (`empty-list`) is treated as a failure so a truncated or HTML error page never wipes the cache.

**Odstępstwa od dokumentacji:** None in behaviour. Parser unit tests stay in `M2-T4` as planned; the parser was checked against the live list (70 807 handles, all `@`, lowercased, unique) and a synthetic sample.

**Problemy / pytania otwarte:** The unpacked extension in `.chrome-profile/` still runs the Phase 1 build; reload it in `chrome://extensions` before browser-level checks. Backoff resets when the service worker restarts (documented limitation).

**Następny krok:** `M2-T2` — `youtube.ts` adapter with the `Set<string>` built from `aislistCache`.

## 2026-11-23 | M2-T2 | commity: 15ff8ab

**Zrobiono:** Implemented `src/content/adapters/youtube.ts`: builds a lowercased `Set` from `aislistCache` (logged with `performance.now()`), matches `yt-lockup-view-model` and `ytd-video-renderer` cards by their `/@handle` link, collapses matched cards through the viewport queue and Shadow DOM bar, reloads the set and whitelist on `chrome.storage.onChanged`, and re-scans when the cache arrives after page load.

**Decyzje i powód:** Match key is the video id (`content-id-*` class, falling back to the `watch?v=` link), so several videos from one channel each get their own bar. Hiding targets the nearest grid/video renderer, not the inner lockup. Shorts shelves and the watch sidebar are skipped because `M2-T0` found no `/@` link there. `Not AI` sends `ADD_WHITELIST`; the background handler lands in `M3-T4`, so the click is not persisted yet. AiSList matches use score `1.0`, layer `0`, reason `aislist:handle`.

**Odstępstwa od dokumentacji:** `SPEC.md` §3 mentions the native "Altered or synthetic content" disclosure; `M2-T0` found none, so only blocklist matching is implemented. Whitelist persistence deferred to `M3-T4` as planned.

**Problemy / pytania otwarte:** Runtime check in the owner's Chrome after an extension reload: cache synced (`count` 70 807, no `lastError`), `AiSList set built (70807) in 39.00 ms` (acceptance `< 100 ms`), PL bars show `SlopShield: Prawdopodobnie AI (100%)`, and bars grow 2 → 12 while scrolling an `ai asmr` search (viewport gating works). Long-task measurement on a 30 s home scroll is still pending; it needs the Phase 2 acceptance run.

**Następny krok:** `M2-T3` — `google.ts` collapses the AI Overview block via `div[jsname="coFSxe"]`.

## 2026-11-23 | M2-T2 (Shorts) | commity: c5f734c

**Zrobiono:** Added Shorts support to `youtube.ts`: `ytd-reel-video-renderer` is matched through its `/@handle/shorts` DOM link and painted with a Shadow DOM overlay (`applyOverlay` in `ui-wrapper.ts`) carrying a localized `Skip` button that dispatches `ArrowDown`, plus `Not AI`. Added `barSkip` to both locales and re-check ancestors in the mutation observer because YouTube hydrates cards and reels in several passes.

**Decyzje i powód:** Owner chose the no-network variant: read the channel from the DOM first. `M2-T0` plus this session's probe show the reel exposes `a[href="/@handle/shorts"]`, and the isolated world cannot read the page's Polymer `.data` (`typeof reel.data === 'undefined'`), so no MAIN-world script is needed. AiBlock (AiSList's extension) instead fetches each `/shorts/<id>` HTML and parses `ownerChannelName` / `webCommandMetadata.url`; that request is outside SlopShield's allowed outbound list, so it was not copied. Shorts shelf cards on Home expose only `entityId`, `accessibilityText` and `onTap` (no channel), so they stay unblocked until opened.

**Odstępstwa od dokumentacji:** In the Shorts feed the verdict is an overlay, not the collapse bar: hiding a reel breaks the swipe feed. `settings.mode = 'hide'` therefore still uses the overlay for reels. Documented in `FINDINGS.md`.

**Problemy / pytania otwarte:** Runtime check in the owner's Chrome after an extension reload: `/shorts/D1IvmRjOTr8` (`@airevolutionx`) shows `SlopShield: Prawdopodobnie AI (100%)` / `trafienie na liście blokad`, `Skip` moves to `/shorts/UtS6efra_Sk` and the next overlay appears. No exceptions in the console. `npm test` 6/6, `tsc` and build clean.

**Następny krok:** `M2-T3` — `google.ts` collapses the AI Overview block via `div[jsname="coFSxe"]`.

## 2026-11-23 | M2-T2 (channel tabs) | commity: d34507a

**Zrobiono:** `youtube.ts` now matches channel tabs: on `/@handle/videos` and `/@handle/shorts` the handle from `location.pathname` decides the verdict, and every `ytd-rich-item-renderer` / `ytd-grid-video-renderer` card is collapsed through the normal queue. Video id comes from `content-id-*`, the watch link, or the `/shorts/<id>` link. The mutation observer re-checks `closest()` for channel cards as well.

**Decyzje i powód:** Channel grids carry no per-card channel link (verified live), so the page handle is the only offline signal. `/channel/UC...` URLs are not matched: the canonical link exposes only the `UC` id and no offline mapping to a handle exists. No network request was added.

**Odstępstwa od dokumentacji:** None beyond the earlier Shorts overlay note.

**Problemy / pytania otwarte:** Runtime check after extension reload on `@airevolutionx`: `/videos` loaded 30 cards, 17 bars/hidden near the viewport (viewport gating, grows with scroll); `/shorts` tab 7 cards, 7 bars, 7 hidden. PL labels correct. `npm test` 6/6, `tsc` and build clean.

**Następny krok:** `M2-T3` — `google.ts` collapses the AI Overview block via `div[jsname="coFSxe"]`.

## 2026-11-23 | M2-T3 | commity: 394f913

**Zrobiono:** Implemented `src/content/adapters/google.ts`: collapses every `div[jsname="coFSxe"]` block through the viewport queue, one key per block, with the standard Shadow DOM bar. Added a `platform:ai-overview` reason mapped to `reasonAiOverview` (PL `Przegląd od AI`, EN `AI Overview`). Settings and whitelist changes are observed; `Not AI` writes `google:ai-overview`.

**Decyzje i powód:** Structural `jsname` selector only, as verified in `M2-T0`; no PL/EN heading matching is needed, so the heading text is not a selector. Each block gets its own queue key because Google renders two `coFSxe` containers on a results page; a single key left the second one visible.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Runtime check after extension reload: PL query `co to jest fotosynteza` and EN `what is photosynthesis` each rendered 2 blocks, both `display: none`, height 0, 2 bars with `Przegląd od AI`. Labels stay in the browser UI language (PL), not the page language, per `chrome.i18n`. `tsc`, `npm test` 6/6 and build clean. Availability of AI Overview still varies per query and account.

**Następny krok:** `M2-T4` — Vitest coverage for `parseAisList`, then Phase 2 acceptance.

## 2026-11-23 | M2-T4 | commity: c273f8d

**Zrobiono:** Added `tests/aislist.test.ts` with 11 cases: `!` comments and blank lines, whitespace trimming, lowercasing, duplicate removal with first-seen order, CRLF, lines without a leading `@`, empty/comment-only input, `createAisListCache` count/source/timestamp, and the 15m / 1h / 6h / 24h backoff including caps, negatives and fractional attempts.

**Decyzje i powód:** Tests exercise the exported module directly, matching the existing `tests/shared.test.ts` style; no new fixtures were needed, so the sealed holdout is untouched.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** `npx tsc --noEmit` clean, `npm test` 17/17 (6 shared + 11 new), `npm run build` clean. Phase 2 acceptance (Set build under 100 ms, 30 s scroll without Long Tasks over 50 ms) is still open and needs a browser session with the reloaded extension.

**Następny krok:** Phase 2 acceptance run, then Phase 3 (`M3-T0`).

## 2026-11-23 | Phase 2 acceptance | commity: brak (pomiar, bez zmian w kodzie)

**Zrobiono:** Ran the Phase 2 acceptance measurement in the owner's Chrome over CDP: 30 s of wheel scrolling on a YouTube search page with the extension enabled and disabled, `longtask` PerformanceObserver installed in the page world. Numbers recorded in `docs/FINDINGS.md`.

**Decyzje i powód:** Measured an A/B baseline instead of only the enabled run, because YouTube itself fires 132 long tasks > 50 ms per 30 s, so the literal criterion needed a reference point.

**Odstępstwa od dokumentacji:** The literal "no Long Tasks over 50 ms during a 30 s scroll" is not achievable on YouTube; the recorded result is the delta against the disabled run (+39 tasks, +2.3 s aggregate, +65 ms max over 30 s).

**Problemy / pytania otwarte:** `AiSList` `Set` build 36.9–42 ms meets the `< 100 ms` criterion. Whether the measured delta is acceptable for Phase 2 closure is an owner decision; no further optimisation was attempted.

**Następny krok:** Owner decision on the acceptance delta, then Phase 3 (`M3-T0`).

## 2026-11-23 | Phase 2 closure | commity: brak (decyzja właściciela)

**Zrobiono:** Owner accepted the Phase 2 acceptance delta (`+39 long tasks`, `+2.3 s` aggregate over a 30 s scroll) as acceptable on the FX-8300 machine, so Phase 2 is closed.

**Decyzje i powód:** The literal "zero Long Tasks > 50 ms" criterion was replaced by the measured delta; YouTube alone fires 132 such tasks per 30 s.

**Odstępstwa od dokumentacji:** Acceptance criterion recorded as delta-based in `FINDINGS.md`.

**Problemy / pytania otwarte:** None.

**Następny krok:** Phase 3, starting with `M3-T0` verification.

## 2026-11-23 | M3-T0 | commity: brak (weryfikacja, bez zmian w kodzie)

**Zrobiono:** Probed live X, Reddit, Facebook and LinkedIn DOM over CDP in the owner's logged-in Chrome (PL UI), including post containers, identity attributes, image hosts and node recycling after wheel scrolling. Facts recorded in `docs/FINDINGS.md`.

**Decyzje i powód:** Facebook is marked `BLOCKED`: the logged-in home rendered only 2 empty `role="article"` nodes and no feed, so no selector can be recorded without guessing. X/Reddit/LinkedIn selectors are recorded for `M3-T5`–`M3-T7`.

**Odstępstwa od dokumentacji:** `browser-use` replaced by CDP again (not installed).

**Problemy / pytania otwarte:** Need an owner-provided Facebook HTML dump only if `M3-T9` is attempted; it does not block Phase 3.

**Następny krok:** `M3-T1` — `metadata-scanner.ts` (PNG/JPEG/WebP, IPTC/XMP, C2PA).

## 2026-11-23 | M3-T1 | commity: 1d66ae7

**Zrobiono:** Added `src/modules/metadata-scanner.ts` (`scanImageMetadata(bytes)`): PNG `tEXt` / `zTXt` / `iTXt` / `caBX`, JPEG `APP1` (EXIF + XMP), `APP11`/`APP13` (JUMBF/C2PA) and WebP `EXIF` / `XMP ` / `caBX` parsing. Strong markers return `{ ai, 0.99 }` (`metadata:png-text`, `metadata:exif-text`, `metadata:xmp-trained-algorithmic`, `metadata:c2pa-ai-claim`), a C2PA manifest without an AI claim returns `{ human, 0.05, 'c2pa:provenance-present' }`, otherwise `{ unknown, 0, 'metadata:no-markers' }`.

**Decyzje i powód:** `DecompressionStream('deflate')` handles compressed `zTXt` / `iTXt` text, so the scanner is async. Format detection uses magic bytes only. JPEG/WebP/C2PA payloads are scanned as latin1 because the AI-claim strings are ASCII. Chunk keyword matches (`parameters`, `prompt`, `workflow`) are combined with a text pattern (ComfyUI, A1111, NovelAI, sampler/CFG lines) to avoid flagging ordinary camera EXIF.

**Odstępstwa od dokumentacji:** `tests/metadata-scanner.test.ts` (8 cases with synthetic PNG/JPEG/WebP builders) lands here as verification, ahead of the full `M3-T3` fixture work.

**Problemy / pytania otwarte:** First run failed the JPEG XMP case because the segment header was truncated to 12 chars; fixed to 40. Final: `tsc` clean, `npm test` 25/25, build clean. No real-world hit rate measured yet — that is `M3-T8`.

**Następny krok:** `M3-T2` — `language-detect.ts` and `text-heuristics.ts`.

## 2026-11-23 | M3-T2 | commity: e160f2f

**Zrobiono:** Added `src/modules/language-detect.ts` (PL/EN stopwords + Polish diacritics, `unknown` for short or mixed input) and `src/modules/text-heuristics.ts` with weighted signals: LLM clichés (0.10 each, cap 0.40), `**Label:**` templates (0.20), emoji/bullet spam (0.15 / 0.22), numbered lists (0.12), uniform sentence length (0.15), transition stacking (0.12), markdown headings (0.08), em-dash density (0.05) and colon density (0.06). Score is clamped to 0.95.

**Decyzje i powód:** Every signal is weak on purpose so one cliché (`Podsumowując`), one `Warto zauważyć` or a bare em-dash stays below the 0.45 floor, as SPEC §3 requires. Em-dash and colon signals need volume plus text length before they count.

**Odstępstwa od dokumentacji:** `tests/text-heuristics.test.ts` (6 cases) added here as verification; full fixture corpora remain `M3-T3`.

**Problemy / pytania otwarte:** The first run missed `**Label:**` templates because the colon sits inside the bold span; the pattern now accepts both `**x:**` and `**x**:`, and the AI fixture gained real bullet lines. Final: `tsc` clean, `npm test` 31/31, build clean.

**Następny krok:** `M3-T3` — `tests/fixtures/text-pl.json` / `text-en.json` (30+30 per language), expanded tests and the `test:holdout` harness.

## 2026-11-23 | M3-T3 | commity: 939df75

**Zrobiono:** Added `tests/fixtures/text-pl.json` and `text-en.json` (30 `human` + 30 `ai` per language, synthetic/author-curated, schema documented in `tests/fixtures/README.md`), `tests/fixtures.test.ts` with the Phase 3 thresholds (0 human flagged at 0.80, >=95% human below 0.45, >=60% AI flagged at 0.80, language detection on >=80% of samples), and `tests/holdout.test.ts` + `npm run test:holdout` printing only totals and flagged ids split by `tricky`. `npm test` skips the holdout suite through `npm_lifecycle_event`.

**Decyzje i powód:** The holdout harness accepts an array or `{ samples }` with `text`/`content`/`body` fields and optional `id`/`tricky`, because the file format is owner-supplied and must not be inspected. English clichés gained `comprehensive approach` and `key takeaways`: EN samples sat at 0.77, just under 0.80, while the equivalent PL slop already crossed it. Calibration used only the synthetic fixtures.

**Odstępstwa od dokumentacji:** None. `tests/fixtures/text-pl-holdout.json` exists now but was not opened or read; it is used only at `M3-T10`.

**Problemy / pytania otwarte:** Final: `tsc` clean, `npm test` 41 passed + 1 skipped (holdout), build clean.

**Następny krok:** `M3-T4` — offscreen lifecycle, message router, `image-fetcher.ts`, stats/whitelist writers.

## 2026-11-23 | M3-T4 | commity: 18fb80d

**Zrobiono:** Implemented the offscreen plumbing: `background.ts` creates the offscreen document lazily (`reasons: ['WORKERS']`), checks it via `chrome.runtime.getContexts`, closes it after 5 idle minutes through the `offscreen-idle` alarm, and retries a forward once after recreating it. The router handles `FORCE_REFRESH_AISLIST`, `ADD_WHITELIST`, `INCREMENT_STATS` and forwards the offscreen-bound messages; `OFFSCREEN_STATUS` answers `{ ready: false, backend: 'none' }` without creating a document. `offscreen.ts` routes messages, returns `backend: 'none'` status, and runs Layer 1 `ANALYZE_IMAGE`; `ANALYZE_TEXT` returns `onnx:models-missing`. `image-fetcher.ts` is the single fetch point (`credentials: 'omit'`, `data:` decoding, 50 entries / 32 MB / 5 min byte cache, 10 min negative cache). `storage.ts` gained `writeWhitelist` / `writeStats`.

**Decyzje i powód:** Stats writes are debounced 2 s and serialized through a promise chain, whitelist writes are serialized the same way to avoid lost updates across tabs. A failed forward closes and recreates the document exactly once before retrying. No ONNX import exists yet.

**Odstępstwa od dokumentacji:** None. `CLEAR_MODEL_CACHE` currently clears only the image byte caches and returns `{ ok: true }`.

**Problemy / pytania otwarte:** Runtime check after reload: `OFFSCREEN_STATUS` before any request returned `ready: false`; `ANALYZE_IMAGE` with a synthetic PNG returned `{ ai, 0.99, metadata:png-text }`; status then `ready: true, backend: 'none'`; `ADD_WHITELIST` and debounced `INCREMENT_STATS` persisted and were restored afterwards. Killing the document from the service worker and re-sending `ANALYZE_IMAGE` recreated it and returned the same verdict. `tsc` clean, `npm test` 41 passed + 1 skipped, build clean.

**Następny krok:** `M3-T5` — `shared.ts` + `x.ts` adapter.

## 2026-11-23 | M3-T5 | commity: 392c9c0

**Zrobiono:** `shared.ts` now exports the adapter toolkit: `loadContext`, the SPEC §2.3 `evaluateText` funnel (Layer 1 only), `isScanableImage` (>= 120x120, no SVG), `analyzeImage` (`ANALYZE_IMAGE` with surface + `skipMetadata`), `requestWhitelist`, `reportBlocked` and `cleanUpRecycled`. `x.ts` matches `article[data-testid="tweet"]`, reads text from `[data-testid="tweetText"]`, derives `x:@handle` from the first one-segment `a[href="/handle"]` (reserved routes skipped), keys posts by status id when present, and reuses `cleanUpWithin` when a recycled node gets a new key. Text and images share one queue task per post; text wins, images are tried only when text is not `ai`.

**Decyzje i powód:** Whitelist keys follow the SPEC example `x:@name`; stats increment under module `x`. `skipMetadata` follows `settings.modules.metadata`, so a disabled metadata module still allows Layer 2 later. The queue key is `x:@handle:<statusId>` to survive node recycling.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Runtime smoke check after reload on `x.com/home`: 4 posts, 4 photos, 0 bars (the sampled feed is human), no `SlopShield`/`content/x.js` console errors. `tsc` clean, `npm test` 41 passed + 1 skipped, build clean. No AI-slop post was available to confirm a positive bar live.

**Następny krok:** `M3-T6` — `reddit.ts`.

## 2026-11-23 | M3-T6 | commity: 7da5d2f

**Zrobiono:** `reddit.ts` matches `shreddit-post`, keys posts by `id="t3_..."` (falling back to the permalink), reads `[slot="title"]` and `[slot="text-body"]`, and uses `post-language` as a `pl`/`en` hint. Images are restricted to `preview.redd.it`, `i.redd.it` and `external-preview.redd.it` plus the 120x120 floor; community icons (`styles.redditmedia.com`), emoji (`emoji.redditmedia.com`) and `b.thumbs.redditmedia.com` are excluded by host. Whitelist keys are `reddit:u/<author>`, stats use module `reddit`, and recycled nodes clear their bar when the `t3` id changes.

**Decyzje i powód:** The M3-T6 probe confirmed `id`, `post-title`, `post-language`, `author` and `permalink` on `shreddit-post`, so no obfuscated classes are used. Metadata scanning stays enabled for Reddit direct images per SPEC §3.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Runtime smoke check after reload: posts rendered, no `SlopShield`/`content/reddit.js` console errors; the sampled feed was human, so 0 bars is the expected result. `tsc` clean, `npm test` 41 passed + 1 skipped, build clean.

**Następny krok:** `M3-T7` — extend `google.ts` with `ANALYZE_IMAGE` for result images.

## 2026-11-23 | M3-T7 | commity: 39b4b41

**Zrobiono:** `google.ts` now also scans result images: `img` elements on the M3-T0 hosts `encrypted-tbn0.gstatic.com` and `lh3.google.com`, at least 120x120, are queued per URL and sent through `ANALYZE_IMAGE` with `surface: 'google'` and `skipMetadata` following `settings.modules.metadata`. An `ai` verdict collapses the image and adds `hash:<sha1(url)>` to the whitelist from `Not AI`. `shared.ts` gained `sha1Hex`.

**Decyzje i powód:** Only the two hosts verified in M3-T0 are allowed; other Google image hosts stay untouched rather than guessed. The image itself is the collapse target because no stable result-container selector was verified.

**Odstępstwa od dokumentacji:** Image whitelist keys are not checked before scanning (they need an async digest); `Not AI` still records them for later removal in the options page.

**Problemy / pytania otwarte:** Runtime smoke check after reload on the PL photosynthesis query: AI Overview still collapsed, allowed-host images found, no `SlopShield`/`content/google.js` console errors, no false bars (Google strips metadata). `tsc` clean, `npm test` 41 passed + 1 skipped, build clean.

**Następny krok:** `M3-T8` — dev-mode metadata hit-rate measurement on real posts.

## 2026-11-24 | M3-T8 | commity: 1cfa21f

**Zrobiono:** offscreen analyzeImage now logs surface, verdict label and reason with console.debug, so metadata outcomes are visible in the offscreen DevTools. A temporary harness (CDP URL collection plus a throwaway Vitest file) scanned 124 real images and was deleted after the run.

**Decyzje i powód:** Images were fetched with credentials omit, matching the extension fetcher. X needed home plus explore scrolling to pass 20 images; Google needed four PL queries.

**Odstępstwa od dokumentacji:** The measurement harness is not committed, since it depends on a live logged-in profile.

**Problemy / pytania otwarte:** 0 ai, 0 human, 124 unknown: all sampled CDNs strip provenance. No false positives, but also no Layer 1 image signal. tsc clean, npm test 41 passed + 1 skipped, build clean.

**Następny krok:** M3-T9 stays deferred because Facebook is BLOCKED (no feed); M3-T10 closes Phase 3.

## 2026-11-24 | M3-T10 | commity: 1cfa21f

**Zrobiono:** confirmed tests/fixtures/text-pl-holdout.json exists, then ran npm run test:holdout. Aggregate output: total 39, flaggedAtThreshold 0, threshold 0.8, trickyTrue [], trickyFalse [].

**Decyzje i powód:** The holdout was used once, after M3-T8, and no thresholds or weights were touched afterwards. Phase 3 is closed; M3-T9 remains optional and BLOCKED on Facebook HTML.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Holdout has 39 samples and no tricky flags, so it only proves no false positives at 0.8 on this set. tsc clean, npm test 41 passed + 1 skipped, build clean.

**Następny krok:** Phase 4 (Layer 2 ONNX runtime) per docs/PLAN.md.

## 2026-11-24 | M3-T9 | commity: bc64843

**Zrobiono:** facebook.ts anchors on div[dir="auto"] text blocks (>= 60 chars), walks up to the nearest sized card (>= 150x250), keys cards by a text hash and collapses the card on an ai verdict. Images use fbcdn.net with skipMetadata true. Whitelist keys are facebook:<hash>, stats use module facebook.

**Decyzje i powód:** role="article" and role="listitem" are zero-size placeholders on the live build, so geometry is the only stable anchor. Text is scored without collapsing whitespace because bullets, headings and colon density are signals: the same fixture text scored 0.72 collapsed and 0.95 raw.

**Odstępstwa od dokumentacji:** LinkedIn part of M3-T9 stays unimplemented (out of scope for this request). Whitelist keys use a text hash instead of facebook:id because the placeholder nodes carry no post id.

**Problemy / pytania otwarte:** Some page loads render no sized cards, so the positive check needs an injected block; the injected block produced one bar and hid the card. tsc clean, npm test 41 passed + 1 skipped, build clean.

**Następny krok:** Phase 4, starting with M4-T0 model verification.

## 2026-11-24 | M4-T0 | commity: 86a11a7

**Zrobiono:** verified both Hugging Face repositories through the API: file lists with byte sizes, licenses, LFS redirect host, vision preprocessing (256x256, ImageNet mean/std, bicubic), label indices and text tokenizer files. ORT dist filenames and sizes recorded too.

**Decyzje i powód:** Vision uses clearsnap_detector_v2_int8.onnx logits (0 artificial, 1 real) because it is one self-contained file; the logistic heads need SwinV2 + SigLIP + CLIP features. Text model is English-only, matching SPEC §2.3 (PL text stays on Layer 1).

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Model downloads are large (190 MB vision, 126 MB text int8); lazy opt-in stays mandatory.

**Następny krok:** M4-T1 bundling and runtime paths.

## 2026-11-24 | M4-T1 | commity: 86a11a7

**Zrobiono:** scripts/build.mjs copies ort-wasm-simd-threaded .mjs/.wasm and .jsep .mjs/.wasm from node_modules into dist/wasm. vite.config.ts aliases onnxruntime-web to its all build with the onnxruntime-web-use-extern-wasm condition. src/offscreen/ort-env.ts sets ort.env.wasm.wasmPaths and env.backends.onnx.wasm.wasmPaths to chrome.runtime.getURL('wasm/'), forces numThreads 1 on both, proxy false, allowLocalModels false, allowRemoteModels true, useBrowserCache true, useWasmCache false.

**Decyzje i powód:** Runtime binaries are copied at build time instead of committed to public/wasm, keeping ~43 MB of binaries out of git while dist/wasm still ships locally. The alias uses the package subpath because a direct dist path is blocked by the exports field.

**Odstępstwa od dokumentacji:** PLAN says bundle into public/wasm; the build now produces dist/wasm from node_modules.

**Problemy / pytania otwarte:** The offscreen bundle is 1.30 MB and still contains the Transformers.js jsdelivr fallback string, which is guarded by the wasmPaths we set; runtime Network check lands in M4-T2. tsc clean, npm test 41 passed + 1 skipped, build clean, dist/wasm has 4 files, npm ls shows one deduped ORT.

**Następny krok:** M4-T2 — vision.ts with WebGPU to WASM fallback.

## 2026-11-24 | M4-T2 | commity: afb9cd5

**Zrobiono:** vision.ts downloads clearsnap_detector_v2_int8.onnx into Cache API only on demand with progress, creates a session with WebGPU then WASM fallback, preprocesses to float32 [1,3,256,256] with ImageNet mean/std, softmaxes logits (0 artificial, 1 real), enforces a 15 s inference timeout (30 s session creation) and returns onnx:models-missing / onnx:timeout verdicts. offscreen.ts runs Layer 1 first, then Layer 2 only when background marks the request. background.ts injects visionOnnx and threshold from settings because offscreen cannot read chrome.storage. DOWNLOAD_MODELS handles vision and reports text-model-pending; CLEAR_MODEL_CACHE clears image bytes and the model cache; OFFSCREEN_STATUS reports backend, loadedModels, downloadState and progress.

**Decyzje i powód:** ANALYZE_IMAGE gained optional visionOnnx/threshold fields set by background; SPEC §5 does not carry them, but offscreen has no storage access and gating must follow settings.

**Odstępstwa od dokumentacji:** Message shape extension above. Canvas high-quality resize approximates the model card's PIL bicubic resize.

**Problemy / pytania otwarte:** Model download, WebGPU inference and timeout were not exercised yet; only the gate, models-missing, status and clear-cache paths were. tsc clean, npm test 41 passed + 1 skipped, build clean.

**Następny krok:** M4-T3 — text.ts with Transformers.js q8.

## 2026-11-24 | M4-T3 | commity: 8d6555c

**Zrobiono:** text.ts builds a Transformers.js text-classification pipeline for onnx-community/tmr-ai-text-detector-ONNX with dtype q8, tries WebGPU then WASM, maps label ai/LABEL_1 to a score and compares it with settings.threshold, truncates to 512 tokens, uses a 15 s inference timeout (120 s first load) and exposes download progress through progress_callback. DOWNLOAD_MODELS now warms the text pipeline; CLEAR_MODEL_CACHE disposes the pipeline and deletes the Transformers cache. OFFSCREEN_STATUS merges vision and text state and lists loaded models. Background injects textOnnx and threshold for ANALYZE_TEXT.

**Decyzje i powód:** Text gating moved into offscreen because background already injects settings for images; a disabled module returns text:disabled without touching the model. First load gets 120 s because a 125 MB download cannot fit the 15 s per-request budget; inference itself keeps 15 s.

**Odstępstwa od dokumentacji:** ANALYZE_TEXT gained optional textOnnx/threshold fields (same reason as M4-T2). SPEC §2.3 4a assumes the content script decides; adapters still do that in M4-T4.

**Problemy / pytania otwarte:** Download, pipeline creation and inference were not exercised yet; only the gate, status and clear paths were. tsc clean, npm test 41 passed + 1 skipped, build clean, offscreen bundle 1.31 MB.

**Następny krok:** M4-T4 — wire adapters to Layer 2 and run the full runtime pass.

## 2026-11-24 | M4-T4 | commity: 57c5981

**Zrobiono:** shared.ts adds planText/resolveTextPlan (SPEC 2.3 4a) and x/reddit/facebook use it, so English mid-band text reaches ANALYZE_TEXT and falls back to Layer 1 when Layer 2 is unknown. youtube.ts scans i.ytimg.com thumbnails through ANALYZE_IMAGE with skipMetadata true when visionOnnx is on. The build copies asyncify and jspi ORT variants after the first runtime attempt showed Transformers.js requesting ort-wasm-simd-threaded.asyncify.mjs.

**Decyzje i powód:** Layer 2 eligibility is computed once per post before enqueueing, keeping the queue decision synchronous; the async resolution happens inside the queued task so the max-2 concurrency still applies. Thumbnail whitelist keys use youtube:thumb:<videoId>.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Full pass succeeded on WebGPU: text 0.9865 ai, vision 0.3139 human on a 1x1 PNG, hosts limited to huggingface.co, us.aws.cdn.hf.co and the extension origin. Simulated WebGPU failure and the 15 s timeout were not exercised. tsc clean, npm test 41 passed + 1 skipped, build clean.

**Następny krok:** Phase 5 — popup/options/README.
## 2026-11-25 | M3-T10 correction | commity: brak (docs)

**Zrobiono:** Corrected the earlier M3-T10 reading. Empty `trickyTrue`/`trickyFalse` lists in the holdout output mean that no samples were flagged in those groups, not that the file lacks tricky samples. The holdout only measures whether samples are flagged at 0.80; it is not a recall measurement.

**Decyzje i powód:** The output format never printed group sizes, so the empty lists were misread. No test or fixture was changed.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** None.

**Następny krok:** Phase 4 closure entry.

## 2026-11-25 | Phase 4 closure | commity: brak (docs)

**Zrobiono:** Completed the Phase 4 acceptance pass. PASS: WebGPU failure falls back to WASM for both models (text 0.9865 ai, vision 0.1114 human, backend wasm); the 15 s timeout returns `unknown` with `onnx:timeout` for both models and a following request succeeds in 0.7 s; cached models infer after a Chrome restart with no Hugging Face traffic (only extension-origin wasm requests); fresh defaults with an empty cache produce no network traffic and Layer 1/`text:disabled` verdicts. Static audit PASS: network calls are limited to AiSList, image fetching and model downloads; no `<all_urls>`; AiSList host is narrowed; no AiBlock code; no secrets or sealed files in git. Documentation exceptions applied to SPEC §5/§8 and PLAN (dist/wasm, Phase 2 delta, M3-T9 without LinkedIn).

**Decyzje i powód:** FAIL on quality measurement B: the text model flags 5/5 dated Wikipedia discussions and 4/5 dated Hacker News comments as AI (0.80-0.99), while clean article prose scores 0.0 human; the vision model puts 4/4 AI artwork/logo images at 0.337-0.347 and 8/8 real photos at 0.308-0.330, so it does not separate the classes. Label direction is correct (score = P(artificial)); no thresholds or weights were changed. Phase 5 was not started because this is a model-quality blocker, not a tuning task.

**Odstępstwa od dokumentacji:** The max-2 `ViewportQueue` slot release is code-verified only (`finally` always decrements); the offscreen recovery after timeout was measured. Vision was exercised with 640 px Wikimedia thumbnails through data URLs, so host permissions were not part of that test.

**Problemy / pytania otwarte:** Owner decision needed: keep ONNX text opt-in and documented as unsuitable for comment text, replace the text model, or raise the text Layer 2 gate. Vision needs a model that detects AI artwork, not only photographs. URLs and scores are in `docs/FINDINGS.md`.

**Następny krok:** Wait for the owner's decision before Phase 5.
## 2026-11-25 | Model candidate benchmark | commity: brak (docs)

**Zrobiono:** Benchmarked 4 vision and 2 text ONNX candidates on the same 16 images and 15 texts as the failed quality pass, using a temporary extension page and WebGPU. Results are in `docs/FINDINGS.md`.

**Decyzje i powód:** No text candidate works: HC3 and roberta-openai-detector flag 0/5 AI fixtures and 0/10 human texts, while the current model flags 9/10 humans. Vision: ai-image-detection (83 MB), SMOGY (89 MB) and distilled (15 MB) show no separation (SMOGY flags everything); only Organika/sdxl-detector separates (6/8 AI, 0/8 real) but ships only as fp32 337.3 MB. No model files or thresholds were changed in the extension.

**Odstępstwa od dokumentacji:** The benchmark page lives in `dist/bench/` and is not committed; candidate files were fetched directly from Hugging Face.

**Problemy / pytania otwarte:** Owner decision: switch vision to Organika (+147 MB, works on AI art), drop text Layer 2, or keep the current text model behind a warning.

**Następny krok:** Implement the chosen option, then Phase 5.

## 2026-11-25 | Vision benchmark correction | commity: brak (docs)

**Zrobiono:** Re-ran Organika/sdxl-detector alone in a clean extension page and through the extension runtime. Corrected numbers are in `docs/FINDINGS.md`: 6/8 AI flagged, but 4/8 real photos flagged at 0.80 (2/8 at 0.99).

**Decyzje i powód:** The earlier multi-model benchmark page reported 0/8 real photos, which the extension runtime contradicted. A single-model rerun matches the runtime exactly, so the multi-model page was unreliable (likely WebGPU session interference). The earlier table is marked wrong rather than deleted.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** No tested vision model is acceptable. Text ONNX removal is implemented but uncommitted; the Organika swap is also uncommitted pending the owner's decision.

**Następny krok:** Owner decision: drop ONNX vision as well, or keep it opt-in with documented false positives.

## 2026-11-25 | Layer 2 removal | commity: cbe0343

**Zrobiono:** Removed `src/offscreen/text.ts`, `vision.ts`, `ort-env.ts`, the `ANALYZE_TEXT`/`DOWNLOAD_MODELS`/`CLEAR_MODEL_CACHE` messages, `textOnnx`/`visionOnnx` settings, YouTube thumbnail scanning, and the ORT wasm copy step. The offscreen document now only runs Layer 1 metadata scanning and reports `backend: 'none'`.

**Decyzje i powód:** No tested model passed the quality bar: text candidates had 0/5 AI recall, `tmr` flagged 9/10 humans, and Organika flagged 4/8 real photos (2/8 at 0.99). Keeping a feature that hides real content is worse than dropping it. Layer 0 and Layer 1 stay.

**Odstępstwa od dokumentacji:** SPEC §2.3/§2.4/§5 and PLAN Phase 4 still describe ONNX; not edited without owner authorisation. `package.json` still lists `onnxruntime-web` and `@huggingface/transformers`; no code imports them.

**Problemy / pytania otwarte:** Optional cleanup: remove the unused dependencies and the Vite ORT alias. The 16-image benchmark is small; the decision is based on a clear false-positive signal, not a precise accuracy estimate.

**Następny krok:** Phase 5 — popup without model controls, options page, README.
## 2026-11-25 | M5-T1 | commity: 5072e21

**Zrobiono:** Full popup: module toggles (`youtubeAiSList`, `googleAiOverview`, `metadata`, `textHeuristics`), threshold slider 0.50–0.95 with live value, collapse/hide radios, blocked counter, options link. No model controls remain after Layer 2 removal.

**Decyzje i powód:** Settings writes are serialized in `storage.ts`; the first runtime check lost a threshold change when a module toggle wrote a stale snapshot, so `setSettings` now chains read-modify-write cycles.

**Odstępstwa od dokumentacji:** `M5-T1` lists a WebGPU/WASM badge and model download/progress UI; both are gone with ONNX, so the popup shows local status only.

**Problemy / pytania otwarte:** None.

**Następny krok:** M5-T2 options.

## 2026-11-25 | M5-T2 | commity: 5072e21

**Zrobiono:** Options page with AiSList count/update time/last error and a force-refresh button, whitelist list plus manual add, blocked stats, and the AiSList CC BY-NC 4.0 attribution link. All strings localized in PL/EN.

**Decyzje i powód:** Removal of whitelist entries and a stats reset would need new background messages; left out to keep the write-ownership surface unchanged.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** None.

**Następny krok:** M5-T3 README.

## 2026-11-25 | M5-T3 | commity: 5072e21

**Zrobiono:** README with features, unpacked install, privacy/network list, permissions, dev commands, Layer 2 removal note and the AiSList CC BY-NC 4.0 attribution. Manifest trimmed to the permissions the remaining layers use.

**Decyzje i powód:** Removed Hugging Face, YouTube image, Facebook/LinkedIn hosts, `unlimitedStorage`, `wasm-unsafe-eval` and the LinkedIn adapter stub because nothing uses them now.

**Odstępstwa od dokumentacji:** SPEC/PLAN still describe Layer 2; untouched without owner authorisation.

**Problemy / pytania otwarte:** `package.json` still lists `onnxruntime-web` and `@huggingface/transformers` with no imports; optional cleanup. Popup/options restart persistence rides on `chrome.storage.local` and was not separately re-tested after a browser restart.

**Następny krok:** Owner review; optional dependency cleanup and SPEC/PLAN alignment.
## 2026-11-26 | M5-T2 (whitelist removal, stats reset) | commity: 6b3e1b2

**Zrobiono:** `REMOVE_WHITELIST` and `RESET_STATS` background handlers, serialized on the existing whitelist/stats chains. Options lists a per-key remove button and a reset-counters button with localized status text in both locales.

**Decyzje i powód:** `RESET_STATS` clears queued `INCREMENT_STATS` batches and their debounce timer before writing zeros, so an increment from the last 2 s cannot reappear after the reset. Both writers stay in `background.ts` per SPEC §6.

**Odstępstwa od dokumentacji:** None; this closes the M5-T2 items left out in the first pass.

**Problemy / pytania otwarte:** Removing a whitelist key does not un-collapse items already painted on open pages; they clear on the next page load or rescan.

**Następny krok:** Dependency cleanup.

## 2026-11-26 | Dependency cleanup | commity: d624aae

**Zrobiono:** Removed `onnxruntime-web`, `@huggingface/transformers`, the `onnxruntime-web` override and the Vite ORT alias/conditions. Added `@types/node` as an explicit dev dependency. `npm install` pruned `node_modules` from ~1.5 GB to 73 MB; `dist/` is 121 KB.

**Decyzje i powód:** Nothing imports either package after Layer 2 removal. The first `tsc` run after pruning failed on `node:fs`/`process` in the tests, so `@types/node` is now declared instead of relying on a transitive install.

**Odstępstwa od dokumentacji:** `AGENTS.md` still lists ORT/Transformers and `public/wasm/` in the stack; not edited without owner authorisation.

**Problemy / pytania otwarte:** SPEC/PLAN still describe Phase 4 ONNX; owner authorisation needed to align them.

**Następny krok:** Owner review; optional SPEC/PLAN alignment and a live positive check on real AI content.
## 2026-11-26 | Manual slop blocks | commity: e8bbfe2

**Zrobiono:** `manualBlocklist` storage key and background-only `ADD_MANUAL_BLOCK` / `REMOVE_MANUAL_BLOCK` handlers. The collapse bar on X, Reddit and Facebook gains `Mark as slop`; the adapter checks the list before heuristics and collapses matches with `{ layer: 0, score: 1, reason: 'manual:block' }`. Options lists the keys with a remove button; PL/EN strings added. Whitelist still wins over a manual block.

**Decyzje i powód:** The key is the same namespaced form as the whitelist (`x:@handle`, `reddit:u/author`, `facebook:<hash>`), so one lookup covers both. A mark hides future posts from the handle, not just the clicked status; the clicked post is already collapsed. Writes stay in `background.ts` per SPEC §6. On a blocklist change, adapters re-scan the page so non-collapsed posts from the newly blocked key are picked up.

**Odstępstwa od dokumentacji:** SPEC §4 now includes the third bar button and DECISIONS records the manual layer; both edited with owner approval.

**Problemy / pytania otwarte:** Facebook has no stable author id, so a mark there is a text-hash block and hides only identical text. A CDP smoke test needs a foreground tab because `IntersectionObserver` does not fire in a background tab.

**Następny krok:** Public blocklist survey.

## 2026-11-26 | Documentation alignment | commity: 8406bff

**Zrobiono:** Rewrote `docs/SPEC.md` and `docs/PLAN.md` and patched `AGENTS.md`: Layer 2, ONNX/Transformers, `public/wasm`, model downloads/settings, Hugging Face and image hosts, `unlimitedStorage`, `wasm-unsafe-eval` and LinkedIn are gone. Phase 4 is recorded as removed with a pointer to `DECISIONS.md`; manual blocks and the current manifest are documented.

**Decyzje i powód:** Future sessions read these files first; leaving Phase 4 intact invited a rebuild of a feature that failed quality. `layer2-last-working` keeps the old implementation reachable.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** `.agents/skills/mv3-onnx-check/` still exists as a skill file; it is not required by the Phase 5 acceptance criteria anymore.

**Następny krok:** Survey other public blocklists.

## 2026-11-26 | Public blocklist survey | commity: brak (docs)

**Zrobiono:** Surveyed public AI-slop blocklists and recorded scope, size, licence and activity in `FINDINGS.md`: levelsio's Blocked for AI Reply (~3,440 X accounts), KillSlop exports (X/YouTube/LinkedIn, CC BY-SA 4.0), AI uBlock Blacklist (2,636 domain rules, GPL-3.0), BadWebsiteBlocklist (418, CC0), laylavish/just_a_husk image-site lists (CC0), Stevo's filter list (MIT, uBO syntax) and smaller projects.

**Decyzje i powód:** No list was integrated. Each candidate needs a new host permission, a parser and a licence/attribution decision; the X handle lists are the best fit because the X adapter already derives `x:@handle`.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** levelsio's list has no explicit data licence; CC BY-SA and GPL lists need attribution/share-alike or legal review. Counts are as published, not independently measured.

**Następny krok:** Owner chooses one source; then add a sync path and an X Layer 0 lookup.

## 2026-11-26 | Reveal dismisses the bar | commity: 55a6d67

**Zrobiono:** "Show" now restores the collapsed target, removes the Shadow DOM bar and clears the element state, so the bar does not linger next to a revealed item. On YouTube grids the bar used to occupy a cell of the hidden card, which left the restored thumbnail squeezed. Also restyled the bar, popup and options with one palette and `prefers-color-scheme: dark` support.

**Decyzje i powód:** The report came from a live YouTube session: after "Show" the bar stayed with its own buttons and the thumbnail rendered undersized. Clearing the state means a recycled node can still be collapsed for a different item; the viewport queue's handled key prevents the same item from collapsing again in the session.

**Odstępstwa od dokumentacji:** None; the bar still offers Show / Not AI / Mark as slop per SPEC §4.

**Problemy / pytania otwarte:** The fix was not re-run in a browser in this session; `tsc`, `npm test` (41 passed, 1 skipped) and `npm run build` passed. A page reload still re-collapses the item, because reveal state is memory-only.

**Następny krok:** Owner reloads the unpacked extension and confirms the bar disappears and the thumbnail fills its cell.

## 2026-11-26 | Blocked for AI Reply licence check | commity: brak (docs)

**Zrobiono:** Read the Greasy Fork userscript `606296-blocked-for-ai-reply` and the `blockedforaireply.com` page. Confirmed it is the same list we already recorded, that its MIT licence covers glaurossi's script code only, and that the script downloads `api/ids.txt` (numeric X user IDs) instead of embedding the data. Details in `FINDINGS.md`.

**Decyzje i powód:** The owner asked whether the found MIT licence changes the earlier "no explicit data licence" note. It does not: MIT on the script says nothing about the list, and the site offers no data licence. Recorded the ID-versus-handle point because our X adapter only reads handles.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Still unresolved whether the owner accepts an unlicensed data source for personal use. The X adapter would consume `api/usernames.txt`; IDs would need a mapping table.

**Następny krok:** Owner decides between this list and the CC BY-SA KillSlop X export.

## 2026-11-26 | KillSlop X blocklist | commity: 5bb1130

**Zrobiono:** Added `src/modules/xslop.ts`: fetch `api.killslop.app/api/v1/export/x-accounts.json`, refuse a payload whose `license` is not `CC-BY-SA-4.0`, keep `x:@handle` rows and skip `x:u:` ids. `background.ts` syncs it on install/startup and a 6-hour alarm into `xslopCache`; `x.ts` matches the handle before text heuristics with reason `xslop:handle`, whitelist first and manual marks before the list. New `modules.xBlocklist` toggle, options section with count/date/licence/refresh, PL/EN strings, host permission, attribution in README, 7 parser tests.

**Decyzje i powód:** Owner asked for the option that stays safe if the project is published. KillSlop's export is explicitly CC BY-SA 4.0; the levelsio list has no data licence. See `DECISIONS.md`.

**Odstępstwa od dokumentacji:** `docs/SPEC.md` §3/§7 and the `AGENTS.md` directory tree do not yet mention this source; editing them needs owner approval. Recorded the live sizes in `FINDINGS.md`.

**Problemy / pytania otwarte:** The export is small (29 accounts, 10 handles), so the X list barely fires; the 19 numeric-id rows stay unused because the DOM exposes handles. Not exercised in a browser this session.

**Następny krok:** Reload the unpacked build, check options shows the count and that a listed handle collapses as `lista odpowiedzi AI na X`.

## 2026-11-26 | Working block counters | commity: 124e154

**Zrobiono:** The statistics section stayed at zero because the YouTube adapter never sent `INCREMENT_STATS` and the Google adapter reported only image hits, not the AI Overview collapse. Both now report on every collapse. Added `src/shared/stats-display.ts`: localized module names, fixed order, zero counters hidden. The popup shows a total plus a per-module list; options shows the same split with an empty state. Two tests for the ordering helper.

**Decyzje i powód:** The owner reads the counters to judge whether the extension does anything, so a permanently zero panel is worse than no panel. Counters stay aggregate, with no per-item history, to keep the privacy claim.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Totals are debounced 2 s and flushed by the service worker, so a kill inside that window can drop increments. Counters were already persisted before this change; no migration needed. Not exercised in a browser this session.

**Następny krok:** Reload the unpacked build and confirm YouTube collapses raise the YouTube counter.

## 2026-11-26 | Popup fits without a scrollbar | commity: a347e0b

**Zrobiono:** The per-module breakdown added in the previous commit made the popup taller than Chrome's 600 px popup limit, so the browser drew a scrollbar. The stats block is now a plain row (label + total) with the module counts as an inline wrapped list at 11 px, and the popup padding/gap were trimmed (14/16 px, 10 px).

**Decyzje i powód:** The owner wants no scrollbar. Keeping the breakdown but removing the bordered fieldset, the legend and one-row-per-module saves roughly 80 px; the measured content height is about 530 px in the EN fallback, which leaves headroom for the longer PL strings.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Height was not re-measured in a real popup window this session; the estimate comes from the CSS box sizes. A very long PL badge could still wrap one extra line, which the 70 px headroom covers.

**Następny krok:** Owner opens the popup once to confirm there is no scrollbar.

## 2026-11-26 | ONNX leftovers removed | commity: 3bb790b

**Zrobiono:** Removed the deleted `mv3-onnx-check` skill from git, the unused `popupBlockedTotal` string in both locales, the stale `onnx:vision` example in `Verdict.reason`, and a stray `src/content/ui-wrapper.ts.txt` copy (byte-identical to the real file). Marked the ONNX dependency table in `docs/FINDINGS.md` as historical and removed the empty `@huggingface` and `@protobufjs` folders left in `node_modules` after Layer 2 was deleted.

**Decyzje i powód:** Findings history stays: it records what was measured before the removal and the removal itself is documented in `docs/DECISIONS.md`.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Two stale spots need owner approval because they live in `AGENTS.md`/`SPEC.md`: the `AGENTS.md` tree still lists the `mv3-onnx-check` skill (and lacks `src/modules/xslop.ts` and `src/shared/stats-display.ts`), and `OffscreenStatus.backend` still allows `'webgpu' | 'wasm'` although only `'none'` is produced. `npm ls` is clean and `tsc`, `npm test` (50 passed + 1 skipped) and `npm run build` pass after the cleanup.

**Następny krok:** Owner decides on the `AGENTS.md`/`SPEC.md` edits.

## 2026-11-26 | AGENTS/SPEC aligned with code | commity: f5997ef

**Zrobiono:** With the owner's approval, the `AGENTS.md` tree now matches the repository: `src/modules/xslop.ts`, `src/shared/stats-display.ts`, `docs/DECISIONS.md` and `.agents/` (`mcp.json`, `caveman` skill) replaced the deleted `mv3-onnx-check` entry, and the stale `README.md` comment was corrected. In `docs/SPEC.md`, `Verdict.layer` is `0 | 1`, `OFFSCREEN_STATUS` returns `{ ready, backend: 'none' }`, and the storage schema lists `modules.xBlocklist` and `xslopCache`. The matching code dropped the dead model fields from `OffscreenStatus`, `background.ts` and `offscreen.ts`.

**Decyzje i powód:** The status shape was carried by the removed Layer 2; keeping `webgpu`/`wasm`/`loadedModels` kept a promise the extension can no longer make. `layer: 2` was unreachable in `src/` and `tests/`.

**Odstępstwa od dokumentacji:** None; every edit went to the approved files, plus the matching types and status constants.

**Problemy / pytania otwarte:** None. `tsc`, `npm test` (50 passed + 1 skipped) and `npm run build` pass after the narrowing.

**Następny krok:** Owner reloads the unpacked build once and confirms the popup still opens.

## 2026-11-26 | Scanned counters, export/import, licence | commity: 3b3dae3

**Zrobiono:** `Stats` gained `scannedTotal` / `scannedByModule`; `INCREMENT_STATS` carries `kind: 'blocked' | 'scanned'`; every adapter reports a scan when a queued item reaches its verdict, and the options page prints `module: scanned / blocked` with a scanned total. Options has a **Local data** section: export writes `{ app, version, exportedAt, whitelist, manualBlocklist }` to `slopshield-data-YYYY-MM-DD.json`, import posts `IMPORT_DATA` and the background sanitizes keys against the namespaced forms, dedupes and merges. Chose **PolyForm Noncommercial 1.0.0** for the code (`LICENSE`, `package.json`, README, AGENTS), and said plainly in the README that this is a blocklist plus explicit slop patterns, not general AI detection. Tagged `v0.1.0`.

**Decyzje i powód:** A scanned counter is the cheap early-warning signal for a broken adapter: zero scans means the selectors see nothing. Import merges instead of replacing, so a partial file can never wipe local marks. The licence is noncommercial to match the project's stated scope and the AiSList terms; data licences stay with the data, which is fetched and never bundled.

**Odstępstwa od dokumentacji:** Update SPEC §5/§6 and AGENTS tree/licensing line with owner approval.

**Problemy / pytania otwarte:** Export/import and the scanned counters were not exercised in Chrome this session; `tsc`, `npm test` (52 passed + 1 skipped) and `npm run build` pass. The tag is local; nothing was pushed. `tests/shared.test.ts` covers the merge/order helper only, not the background import path.

**Następny krok:** Owner reloads, opens options, exports once and re-imports the same file (expect `+0`), then watches the scanned counters for a day.

## 2026-11-26 | Scan counter fixed for YouTube | commity: ecec0a0

**Zrobiono:** The live check showed YouTube never incremented `scanned*`. Cause: the report sat inside the queued task, and YouTube only enqueues a card after the AiSList handle matches, so scanned always equalled blocked. Each adapter now reports one scan per distinct key as soon as it recognises a card or post, before blocklist, whitelist and heuristic filters. YouTube keys come from the video id, Shorts from the reel id, X from the status id, Reddit from the post id, Facebook from the text hash.

**Decyzje i powód:** Keep the scan counter for YouTube instead of hiding it, because the counter exists to reveal a dead adapter. `scanned` now means "item looked at", `blocked` means "item collapsed"; zero scanned on a page full of cards is a real defect signal.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Not verified in a browser after the change. A key is counted once per page life, so scrolling back does not inflate the number, and a recycled X/Reddit node with a new status id counts again.

**Następny krok:** Reload and open the YouTube home page: scanned should rise while blocked stays flat until an AiSList channel appears.

## 2026-11-26 | YouTube flag button and editable manual list | commity: 1dd16b1

**Zrobiono:** Verified live on a watch page (`#movie_player`, `.ytp-right-controls-right`, `#owner a[href^="/@"]`) and added a flag button to the player bar. It opens a Shadow DOM panel with two actions: `This video` writes `youtube:video:<id>`, `This channel` writes `youtube:@handle`. YouTube now reads `manualBlocklist`: matching feed/search/channel cards are removed with `display: none` and no bar, Shorts get the manual-reason overlay, and a marked watch page hides `#player` and `ytd-watch-metadata` and shows a notice with `Show anyway`. Manual marks load even when the AiSList cache is empty. Options gained a key input with validation; the background now validates `ADD_MANUAL_BLOCK` and accepts `youtube:video:` on import.

**Decyzje i powód:** Two separate actions because a channel mark generalises and a video mark stays narrow; no combined menu. Hard removal matches the owner's "completely disappear" requirement, while the watch page keeps a reveal button so a marked video cannot dead-end the tab. Scanned counting stays as before; a manual hide counts once into `blockedByModule.youtube`.

**Odstępstwa od dokumentacji:** SPEC §4 keys and YouTube manual marks updated; README features and limitations updated.

**Problemy / pytania otwarte:** Live pass confirmed the flag renders (PL tooltip), the panel lists both actions, marking the current video hides player and metadata, the notice appears, `Show anyway` restores the player, the key persists in `manualBlocklist`, options lists it with a remove button, and `REMOVE_MANUAL_BLOCK` cleans up. Listing-path hiding was not observed live: after a reload the test profile got `google.com/sorry` (automation captcha), so the card path is code-verified only. Watch-page sidebar recommendations carry no channel link, so a channel mark does not remove them.

**Następny krok:** Owner reloads and marks a real video and a real channel from the player flag, then checks the entries in options.

## 2026-11-26 | Manual list scrolls | commity: 90760eb

**Zrobiono:** `#manual-list` in the options page now has `max-height: 280px` and `overflow-y: auto`, so a long list of marked videos and channels scrolls inside its own box instead of pushing the statistics and licence sections down the page.

**Decyzje i powód:** The owner prefers an inner scrollbar. 280 px shows about eight entries, which keeps the section compact on a laptop screen.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** The whitelist list still grows with its content; it was not part of the request and can get the same cap if wanted. Not checked in a browser after the change.

**Następny krok:** None.

## 2026-11-26 | Extension context invalidated | commity: 3baa8a6

**Zrobiono:** Every content-side `chrome.runtime.sendMessage` now goes through one `post()` helper in `adapters/shared.ts`, which returns early when `chrome.runtime.id` is gone and wraps the call in `try/catch` because an orphaned context throws synchronously instead of rejecting. `analyzeImage` follows the same pattern, adapter `start()` calls handle their rejection, and both i18n helpers (`ui-wrapper.ts`, `youtube-flag.ts`) fall back to built-in strings when `chrome.i18n` is unavailable.

**Decyzje i powód:** The reported `Uncaught Error: Extension context invalidated` came from calling Chrome APIs after the extension was reloaded, not from a logic bug. A `.catch()` on the returned promise cannot intercept a synchronous throw, hence the wrapper. The content script keeps running as an orphan until the page reloads; it now does nothing instead of erroring.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Not reproduced live after the fix (it needs a reload of the unpacked extension while a YouTube tab stays open, then an action on the old script). The extensions page error list keeps old entries until "Clear all".

**Następny krok:** Owner reloads the extension, refreshes YouTube, clears the old errors, and confirms the list stays empty.

## 2026-11-26 | Extension icon | commity: 1e7f7d2

**Zrobiono:** Drew `public/icons/icon.svg` (amber shield, dark diagonal bar, dark outline for contrast on light and dark toolbars) and rasterised it to 16/32/48/128 PNGs with headless Chrome at the exact pixel sizes. `manifest.json` now declares both `icons` and `action.default_icon`; the build copies the folder to `dist/icons/`.

**Decyzje i powód:** Own SVG instead of a generated raster: Chrome needs PNG, and rendering from vector at each size keeps the 16 px toolbar icon crisp. The bar reads as "blocked" and survives the size reduction better than a letter or a sparkle.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** Rendered PNGs inspected at 48 and 128; the 16 px version was checked visually only at its native size. The popup header has no icon, only text.

**Następny krok:** Owner reloads the extension and confirms the toolbar icon and the extensions-page tile.

## 2026-11-27 | Public repo and 0.2.0 release | commity: 3145409

**Zrobiono:** Bumped the manifest and package to 0.2.0, documented what is new in both READMEs, added `README-pl.md` and linked it from the English README, and described what the release archive contains. Created the public repository `AnonBOTpl/SlopShield`, pushed `master`, tagged `v0.2.0`, and published the release with `slopshield-0.2.0.zip` (60,132 bytes, 20 files, extension only). Topics: chrome-extension, manifest-v3, privacy, youtube, reddit, twitter, ai-slop.

**Decyzje i powód:** One release asset built straight from `dist/` so the download is installable without Node. Version 0.2.0 rather than another 0.1.0 because the YouTube flag, editable manual list and statistics are user-visible additions; the existing `v0.1.0` tag stays where it was.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** The release workflow is manual: build, zip `dist/` contents, `gh release create`. There is no CI, so the asset is only as fresh as the last local build. Verified the asset size, digest and file list from the GitHub API, not by installing the downloaded zip.

**Następny krok:** Owner downloads the release zip on a clean profile and installs it with Load unpacked.

## 2026-11-27 | Popup screenshot in the README | commity: brak (docs)

**Zrobiono:** Captured the popup at 320×564 CSS px, 2× scale, from the loaded extension with `--lang=en-US` so the UI is English, and saved it as `docs/images/popup-en.png` (640×1128). Added it under the intro of both READMEs with a caption; the Polish page reuses the English screenshot and says so in the caption.

**Decyzje i powód:** A real capture instead of a mock: it shows the actual counters and spacing, and the numbers are the owner's own local statistics, which contain no browsing history beyond totals per module.

**Odstępstwa od dokumentacji:** None.

**Problemy / pytania otwarte:** The screenshot will age with the UI; it is a plain PNG with no regeneration script, so it has to be recaptured by hand after a layout change.

**Następny krok:** None.
