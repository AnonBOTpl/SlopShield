# FINDINGS — SlopShield

Verification outputs required by `docs/PLAN.md`. Live-site sections (`M2-T0`, `M3-T0`, `M3-T8`, `M4-T0`) are filled when those tasks run; nothing below is a live-site claim.

## Dependency versions

> Historical. Layer 2 and its packages were removed on 2026-11-25 (`docs/DECISIONS.md`); `package.json` no longer lists `onnxruntime-web` or `@huggingface/transformers`, and the `mv3-onnx-check` skill referenced below was deleted on 2026-11-26.

Resolved 2026-11-23 and pinned exactly in `package.json` (no ranges).

| Package | Version | Rationale |
| --- | --- | --- |
| `@huggingface/transformers` | `4.3.2` | Current npm release. Needed for text Layer 2 in `M4-T3`; installed now so the ORT version can be aligned, not bundled yet. |
| `onnxruntime-web` | `1.31.0-dev.20260914-8d85527a0` | Exactly the version declared in `@huggingface/transformers@4.3.2`'s own dependencies (`npm view @huggingface/transformers@4.3.2 dependencies`). The pin plus a `package.json` `overrides` entry keeps one deduplicated ORT copy (AGENTS constraint 2, skill check 3). npm `latest` is `1.31.1`, but that is not the build Transformers.js 4.3.2 was compiled against. |
| `typescript` | `7.0.2` | Current npm release. `tsc --noEmit` passes with `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`. |
| `vite` | `8.3.8` | Current npm release (Rolldown-based). |
| `vitest` | `5.1.1` | Current npm release; peer range covers Vite 8. |
| `@types/chrome` | `0.3.7` | MV3 API typings. |

`npm ls onnxruntime-web` (2026-11-23):

```text
slopshield@0.1.0 C:\Users\Admin\Desktop\SlopShield
+-- @huggingface/transformers@4.3.2
| `-- onnxruntime-web@1.31.0-dev.20260914-8d85527a0 deduped
`-- onnxruntime-web@1.31.0-dev.20260914-8d85527a0 overridden
```

`npm install` reported blocked install scripts for `onnxruntime-node@1.30.0` (transitive dependency of `@huggingface/transformers`) and `protobufjs@7.6.6`. Neither package is bundled: the extension uses `onnxruntime-web` only, and no `onnxruntime-node` import exists anywhere in `src/`. Revisit only if a later task needs Node-side tooling.

## Phase 1 static build verification (2026-11-23)

Commands: `npx tsc --noEmit` (exit 0), `npm test` (6 tests, 1 file, exit 0), `npm run build` (exit 0).

`dist/` contents:

```text
dist/_locales/en/messages.json
dist/_locales/pl/messages.json
dist/assets/offscreen-*.js
dist/assets/options-*.js
dist/assets/popup-*.js
dist/background.js
dist/content/facebook.js
dist/content/google.js
dist/content/linkedin.js
dist/content/reddit.js
dist/content/x.js
dist/content/youtube.js
dist/manifest.json
dist/offscreen.html
dist/options.html
dist/popup.html
dist/wasm/.gitkeep
```

- `dist/manifest.json`: `permissions` = `offscreen`, `storage`, `unlimitedStorage`, `alarms`; 13 `host_permissions`; `content_security_policy.extension_pages` = `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`; `background` = `{ "service_worker": "background.js", "type": "module" }`; content scripts point at `content/<site>.js`.
- Content scripts are self-contained IIFE bundles, e.g. `dist/content/youtube.js` starts with `(function(){` and contains no `import`/`export`.
- `dist/background.js` is an ES module: top-level code, no IIFE wrapper, no `import` of external packages.
- `dist/*.html` reference only same-origin assets (`/assets/...`); no `http(s)://` script or stylesheet URLs.
- `npm ls onnxruntime-web`: one deduplicated version.
- No `@huggingface/transformers` or `onnxruntime` import in `src/background/` or `src/content/`.
- `src/offscreen/` contains no `chrome.storage` call (only a comment stating the restriction).
- `dist/wasm/` holds only `.gitkeep`; the ORT `.wasm`/`.mjs` files are copied in `M4-T1`, so skill check 5's wasm-file item is deferred, not satisfied.

## Phase 1 unpacked-load verification — UNVERIFIED (automated)

Attempted with headless Google Chrome `157.0.8103.79` (Windows) over CDP: launch with `--headless=new --user-data-dir=<temp> --load-extension=<abs dist>`, then read `chrome://extensions`.

Observed: Chrome rejects the flag on branded builds.

```text
[WARNING:chrome\browser\extensions\extension_service.cc:447] --disable-extensions-except is not allowed in Google Chrome, ignoring.
```

`chrome://extensions` listed only the bundled `Google Docs Offline` component extension; SlopShield never appeared. Chrome for Testing / Chromium is not installed on this machine, so no automated manifest/CSP load check or popup interaction check was possible. This is `UNVERIFIED`, not `PASS`.

Manual steps for the owner:

1. Run `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, select the `dist/` folder.
3. Confirm the SlopShield card shows no **Errors** button and the service worker appears under **Inspect views**.
4. Click the toolbar icon: popup opens in the browser UI language (PL or EN), master toggle reflects `settings.enabled` (default on).
5. Turn the toggle off, close the popup, fully quit and restart Chrome, reopen the popup: the toggle must still be off.

## M2-T0 — AiSList source and live YouTube / Google DOM (2026-11-23)

Method: GitHub REST API plus a raw fetch of the blocklist; live DOM read over the Chrome DevTools Protocol in the owner's logged-in Chrome `157.0.8103.79` (PL account UI, `hl=en` pages sampled too), window 1440x900. Sanitized dumps stay in `tests/fixtures/dom-dumps/` (gitignored).

### AiSList

- Repository `Override92/AiSList`, default branch `main`.
- Blocklist raw URL: `https://raw.githubusercontent.com/Override92/AiSList/main/AiSList/aislist_blocklist.txt` (API reports 1,201,100 B; 615,391 B transferred compressed).
- Warnlist exists at `AiSList/aislist_warnlist.txt` (22,808 B); not used in Phase 2.
- Format: one `@handle` per line, LF, no BOM, no trailing spaces. 18 header comment lines start with `!` (e.g. `! Last Modified: 2026-07-19`, `! License: CC BY-NC 4.0`, `! Homepage: https://aisloplist.com`).
- 70,807 entries; every entry starts with `@`; no spaces, commas or URLs; length 4–105; all unique after lowercasing.
- Parser must skip lines starting with `!` (not `#`), trim, lowercase, drop empties.

### YouTube (logged-in PL UI; EN sampled)

- Feed/home card: `yt-lockup-view-model`, which also carries `ytd-rich-item-renderer lockup` classes (21 lockups, 34 `ytd-rich-item-renderer` on PL home). Video id: `[class*="content-id-"]` → `content-id-<videoId>`.
- Channel handle: `a[href^="/@"]` inside `yt-lockup-metadata-view-model` (home and search lockups). Legacy search cards use `ytd-video-renderer` with `ytd-channel-name a[href^="/@"]`.
- Search results mix both card types; sponsored cards may have no handle link at all.
- Shorts shelves: `ytd-rich-shelf-renderer[is-shorts]`, 5 items each, links `a[href^="/shorts/"]`.
- Watch sidebar: `ytd-watch-next-secondary-results-renderer` containing `yt-lockup-view-model`; the 3 sampled cards had `yt-lockup-metadata-view-model` but **no** `a[href^="/@"]`, so sidebar matching needs a fallback (channel name text or channel URL from the metadata row) in `M2-T2`.
- "Altered or synthetic content" disclosure: absent from the DOM on sampled home, search and watch pages (`disclosureHits: []`, PL and EN). Do not rely on it in Phase 2; restrict detection to AiSList handle matching.
- Thumbnail hosts observed: `i.ytimg.com`, `yt3.ggpht.com` (avatars), `lh3.googleusercontent.com` and `www.gstatic.com` (watch page); ads load from `tpc.googlesyndication.com` and are not scanned.
- EN home keeps the same structure (39 rich items, 21 lockups, 3 shelves: 2 shorts + 1 non-shorts).

### Google Search AI Overview

- Block: outer `div[jsname="coFSxe"]`, inner `div[jsname="CS7uPe"].CKgc1d`; exactly one per page in all samples.
- Heading: `[role="heading"]`, text PL `Przegląd od AI`, EN `AI Overview` (EN wraps the label in `strong.WJFise`).
- Position: inside `section.bzXtMb`, under `div[jsname="dvXlsc"].pOOWX`; **not** inside `#rso` (`inRso: false`).
- PL disclaimer inside the block: `Odpowiedzi wygenerowane przez AI mogą zawierać błędy.` (`div.v4bSkd.pvs7oe`, inner `div.DBd2Wb.Sp063d`).
- `.SGF5Lb` matches 3 elements per page — not a container selector on its own.
- Element ids (`_9ysEa9K…`) are random per load; never use them.
- Sampled queries with AI Overview: PL `co to jest fotosynteza`, PL `co to jest blockchain`, EN `what is photosynthesis`. Availability varies by query, region and account — re-check when the adapter stops matching.
- Image hosts on results pages: `encrypted-tbn0.gstatic.com`, `lh3.google.com`.

### Not verified in M2-T0

- Shorts **feed** page (`/shorts/<id>`) structure; only home shorts shelves were inspected.
- Any surface showing the native "Altered or synthetic content" disclosure.
- Google AI Overview on the `google.pl` domain; only `google.com` with `hl=pl` was tested.

## M2-T2 addendum — Shorts feed and AiBlock comparison (2026-11-23)

Method: live DOM and Polymer data read over the Chrome DevTools Protocol in the owner's logged-in Chrome `157.0.8103.79` (PL UI), plus static inspection of the published AiBlock 1.1.6 XPI downloaded from `addons.mozilla.org` (`ai-channel-blocker-for-youtube`). The AiBlock repository `Override92/AiBlock` is empty ("Coming soon"), so the shipped bundle was the only source.

### Shorts player page (`/shorts/<id>`)

- Reel element: `ytd-reel-video-renderer` (also carries `id="reel-video-renderer"`, `class="style-scope ytd-shorts"`), computed `display: flex`.
- Channel link inside the reel: `a[href="/@handle/shorts"]` (sampled `/@kagesori/shorts`, `/@airevolutionx/shorts`). Handle is the first path segment; no page-world data needed.
- Video link: `a[href="https://www.youtube.com/shorts/<id>"]` (absolute in the DOM).
- No `ytd-channel-name a` or `#channel-name a` on this surface; no `ytd-reel-player-header-renderer` element.
- Isolated world (content-script world): `reel.data` and `reel.__data` are `undefined`, while the DOM handle link is visible. A MAIN-world script would be needed to read Polymer data.
- Main world: `ytd-reel-video-renderer.data.reelPlayerOverlayRenderer.reelPlayerHeaderSupportedRenderers.reelPlayerHeaderRenderer` holds `accessibility.accessibilityData.label` (e.g. `… @kagesori 8 days ago`) and the page JSON contains `"canonicalBaseUrl":"/@kagesori/shorts"`. Not used by the adapter.
- Hydration: the reel container appears before its channel link; a scan at container insertion finds neither id nor handle. The mutation observer must re-check `closest('ytd-reel-video-renderer')` for added descendants.

### Shorts shelf on Home

- Card: `ytm-shorts-lockup-view-model` inside `ytd-rich-item-renderer` under `ytd-rich-shelf-renderer[is-shorts]`.
- Card data keys: `entityId`, `accessibilityText`, `onTap`, `inlinePlayerData`, `menuOnTap`, `indexInCollection`, `menuOnTapA11yLabel`, `overlayMetadata`, `thumbnailViewModel`, `stackedFrameData`, `titleTruncationStyle`, `loggingDirectives`.
- No channel, byline or owner field, and no `/@` link in the card; only `/shorts/<id>` links. Shelf cards cannot be matched offline.

### AiBlock 1.1.6 behaviour (for reference, not copied)

- `processYtmShorts()` selects `ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2`, then calls `fetch(link.href)` for each `/shorts/<id>` and regexes `"ownerChannelName":"…"` and `"webCommandMetadata".*?"url":"(/@…)"` from the HTML; results are cached per URL in `shortsChannelCache`.
- Blocking uses an overlay `.ai-blocker-shorts-overlay` with `Skip to Next`, which dispatches a synthetic `ArrowDown` keydown.
- Card fast path: `extractChannelFromDataProperty()` reads `shortBylineText` / `longBylineText` / `ownerText` runs → `navigationEndpoint.browseEndpoint.canonicalBaseUrl` from Polymer `.data`.
- SlopShield does not fetch `/shorts/<id>`: that request is outside the allowed outbound list in `AGENTS.md`. The overlay pattern and the `ArrowDown` skip were reused; the fetch and the `.data` fast path were not.

### Channel tabs (`/@handle/videos`, `/@handle/shorts`) — 2026-11-23

Method: live DOM read over the Chrome DevTools Protocol in the owner's logged-in Chrome `157.0.8103.79` (PL UI) on `https://www.youtube.com/@airevolutionx/videos` and `/shorts`.

- `/videos`: 30 cards, each `ytd-rich-item-renderer` inside `ytd-rich-grid-renderer` with an inner `yt-lockup-view-model`; video id via `[class*="content-id-"]`. No `a[href^="/@"]` inside the cards.
- `/shorts`: 7 cards, each `ytd-rich-item-renderer` with an inner `ytm-shorts-lockup-view-model`; only `a[href^="/shorts/"]` links, no `content-id-*` class and no `/@` link.
- Channel header: `#channel-handle` is absent (`null`); `link[rel="canonical"]` is `https://www.youtube.com/channel/UC5l7RouTQ60oUjLjt1Nh-UQ`; the `@handle` appears only in body text.
- Adapter behaviour: the handle is taken from the URL path. A fresh load blocked 17 of 30 `/videos` cards near the viewport (viewport gating), and all 7 `/shorts` tab cards.
- `/channel/UC...` pages are not matched: no offline `UC id -> @handle` mapping is available in the page.

### Google AI Overview adapter behaviour (2026-11-23)

- A results page can render **two** `div[jsname="coFSxe"]` containers; both must be collapsed independently (the second one stayed visible when a single queue key was used).
- After collapse both blocks report `display: none`, height 0, and each has an adjacent `slopshield-host` bar.
- Bar labels and reasons follow the browser UI language (`chrome.i18n`), not the page `hl` parameter: an EN results page in a PL browser shows `Przegląd od AI`.

## Phase 2 acceptance — Long Tasks during a 30 s scroll (2026-11-23)

Method: CDP in the owner's logged-in Chrome `157.0.8103.79`, page `https://www.youtube.com/results?search_query=ai+asmr&hl=pl` (PL UI, 1440x900), `PerformanceObserver({ type: 'longtask', buffered: true })` installed in the page world, then 30 s of real `Input.dispatchMouseEvent` wheel events (`deltaY: 700` every 300 ms). Two runs: extension enabled and `settings.enabled = false`, both after a full page load.

| Run | Long tasks | > 50 ms | Max (ms) | Sum (ms) | Cards | Bars |
| --- | --- | --- | --- | --- | --- | --- |
| Enabled | 172 | 171 | 1476 | 25 669 | 110 | 67 |
| Disabled | 133 | 132 | 1411 | 23 403 | 84 | 0 |

- Delta: +39 tasks, +2 266 ms aggregate, +65 ms worst case over 30 s. Per task the extension adds ~58 ms on average and never introduces a new long-task class.
- YouTube itself produces 132 long tasks > 50 ms in 30 s without the extension, including a 1.4 s task at page load, so the literal Phase 2 criterion "no Long Tasks over 50 ms" cannot be met on this site.
- The enabled run also rendered more cards (110 vs 84), so part of the delta comes from more content being processed, not from a fixed per-card cost.
- `AiSList` `Set` build stayed at 36.9–42 ms (`< 100 ms` criterion met) and 67 bars were applied during the scroll without errors.
- Limitation: wheel events are CDP-synthesised, not a physical mouse; numbers are comparative, not absolute.

## M3-T0 — X, Reddit, Facebook, LinkedIn DOM (2026-11-23)

Method: CDP in the owner's logged-in Chrome `157.0.8103.79` (PL UI, 1440x900), each site loaded fresh, then 3–4 `Input.dispatchMouseEvent` wheel steps. Elements were marked with a temporary `data-ss-probe` attribute to detect node recycling. No DOM dumps were committed.

### X / Twitter (`https://x.com/home`)

- Post container: `article[data-testid="tweet"]` (5 posts on load); generic row `div[data-testid="cellInnerDiv"]` (10 nodes, includes non-post cells).
- Post internals: `[data-testid="tweetText"]`, author block `[data-testid="User-Name"]`, avatar `[data-testid="Tweet-User-Avatar"]`.
- Handle: `a[href="/handle"]` inside the post (exactly two path segments), e.g. `/wolski_jaros`, `/MateuszPluta02`.
- Media: `[data-testid="tweetPhoto"] img` → `https://pbs.twimg.com/media/<id>?format=jpg&name=small` (680x416 sampled); avatars on `abs.twimg.com`.
- Recycling: of 5 marked posts, 4 marked nodes survived after 3 wheel steps while the DOM held 10 posts — nodes are removed and replaced (virtualized list).
- Classes are generated atomic tokens (`css-g5y9jx r-18u37iz ...`); selectors must use `data-testid`.

### Reddit (`https://www.reddit.com/`)

- Post: `shreddit-post` (28 on load) inside `shreddit-feed`; the wrapping `article` carries `data-post-id="t3_<id>"`.
- `shreddit-post` attributes: `subreddit-prefixed-name` (`r/rust`), `author`, `content-href`, `post-type` (`image`, `gallery`), `view-type` (`cardView`); the `post-id` attribute itself is absent.
- Images: post image `preview.redd.it/...` (750x804 sampled) with `i.redd.it/<id>.jpeg` as the source; community icons on `styles.redditmedia.com` (48x48); `b.thumbs.redditmedia.com` seen in resource timing.
- No recycling observed: 55 of 55 marked posts survived scrolling; the feed keeps nodes.
- `[data-testid="post-container"]` is absent (0 nodes).

### Facebook (`https://www.facebook.com/`) — BLOCKED

- Logged-in home rendered only 2 empty `div[role="article"]` nodes with empty `innerText`, no `[role="feed"]` and no `/posts/` links after 14 s and 4 wheel steps.
- `div[role="main"]` chain ends at `div.xw7yly9.xh8yej3` with 2 children; feed never appeared in this session.
- Image hosts seen: `scontent-waw2-1.xx.fbcdn.net`, `scontent-waw2-2.xx.fbcdn.net`, `scontent.xx.fbcdn.net`, `static.xx.fbcdn.net`.
- Classes are obfuscated atomic tokens (`x9f619 x1ja2u2z ...`) valid only per build.
- Consequence: no Facebook selectors are recorded. An owner-provided HTML dump is required only if `M3-T9` is attempted.

### LinkedIn (`https://www.linkedin.com/feed/`)

- Feed container: `div[data-testid="mainFeed"]`; items `div[role="listitem"]` (10 on load).
- No `article` elements, no `.feed-shared-update-v2`, no `data-urn` attributes in the sampled DOM.
- The first listitem is the composer ("Zacznij publikację | Wideo | Zdjęcie | Napisz artykuł"); real feed items follow ("Publikacja w kanale | Polecane dla Ciebie | ...").
- Images: `media.licdn.com/dms/image/...` (avatars 96/100 px sampled), below the 120x120 scan floor.
- Classes are obfuscated (`cfskdo cfskdn ...`); use `role`/`data-testid`.

## M3-T4 — Offscreen plumbing runtime check (2026-11-23)

Method: extension reloaded unpacked in the owner's Chrome `157.0.8103.79`, messages sent from `chrome-extension://<id>/popup.html` over CDP, offscreen document killed from the service-worker target.

- `OFFSCREEN_STATUS` with no document returns `{ ready: false, backend: 'none', loadedModels: [], downloadState: 'idle' }` and does not create one.
- `ANALYZE_IMAGE` with a synthetic PNG carrying `tEXt parameters` returns `{ label: 'ai', score: 0.99, layer: 1, reason: 'metadata:png-text' }`; the document is created on demand and reports `backend: 'none'` afterwards.
- `ADD_WHITELIST` persisted `{ keys: ['test:m3t4'] }`; `INCREMENT_STATS` with `count: 2` produced `{ blockedTotal: 2, blockedByModule: { 'test-module': 2 } }` after the 2 s debounce.
- `chrome.offscreen.closeDocument()` from the service worker followed by another `ANALYZE_IMAGE` recreated the document and returned the same verdict.
- Probe keys and counters were restored to their previous (empty) state afterwards.

## M3-T8 — Layer 1 image metadata hit rate (2026-11-24)

**Method:** real image URLs collected with CDP from the owner profile (X home + explore, Reddit home, Google PL queries), fetched with credentials omit and scanned by scanImageMetadata. 124 images total, 0 fetch failures.

| Surface | Sampled | ai | human | unknown |
| --- | --- | --- | --- | --- |
| X | 52 | 0 | 0 | 52 |
| Reddit | 50 | 0 | 0 | 50 |
| Google | 22 | 0 | 0 | 22 |

**Result:** 0% AI provenance hits. Every sampled CDN image had no C2PA, XMP or IPTC markers, so Layer 1 image metadata contributes nothing on these feeds and text heuristics carry Layer 1 alone. Re-measure if the platforms start preserving provenance.

## M3-T10 — Sealed PL holdout (2026-11-24)

**Method:** npm run test:holdout against the owner-supplied file, threshold 0.8, aggregates only.

**Result:** total 39, flaggedAtThreshold 0, trickyTrue [], trickyFalse []. No weights or rules were changed after this run.

## M3-T9 — Facebook feed DOM and adapter (2026-11-24)

**Structure (owner profile, CDP):** div[role="article"] = 2 nodes, 286 px tall, 0 characters. div[role="listitem"] = 7 and [aria-posinset] = 7, all 0x0 px. Visible post text lives in div[dir="auto"] blocks whose nearest sized ancestors are 657-760 px tall and carry no role, aria or data attributes.

**Adapter rule:** a text block with at least 60 characters is scored directly (line structure preserved) and its nearest ancestor of at least 150x250 px and textContent <= max(block*8, 1200) becomes the collapse target. Cards are keyed by a hash of the block text; images use *.fbcdn.net and skipMetadata true per SPEC §2.4.

**Live check:** an injected block made of three fixture AI samples produced one collapse bar, hid the card (height 0) and logged no console errors. A single sample scored 0.72 while collapsed whitespace, and 0.95 with newlines preserved, which is why normalization now keeps line breaks.

**Limitation:** some loads render no sized cards at all, so a positive test needs a rendered post to inject into. LinkedIn remains unimplemented.

## M4-T0 — ONNX models and runtime (2026-11-24)

**Vision: PatrickKillinni/clearsnap-detector** (Apache-2.0, base haywoodsloan/ai-image-detector-deploy SwinV2, sha 6e385e5, modified 2026-10-28). Resolve base: https://huggingface.co/PatrickKillinni/clearsnap-detector/resolve/main/

| File | Bytes | Output |
| --- | --- | --- |
| clearsnap_detector_v2_int8.onnx | 198,820,392 | logits [1,2] + features [1,1536] |
| clearsnap_siglip_w8.onnx | 89,027,951 | logits [1,2] + features [1,768] |
| clearsnap_clip_int8.onnx | 86,930,214 | features [1,512] |
| head_hay.json | 32,588 | Fast logistic head |
| head_hay_ate_clip.json | 61,643 | parts hay/ate/clip, clipScale 10, 2816 weights, bias 3.3736355 |
| preprocessing.json | 236 | size 256, mean [0.485,0.456,0.406], std [0.229,0.224,0.225], resample 3 (bicubic) |

- Label mapping: index 0 = artificial, index 1 = real. Input pixel_values float32 [1,3,256,256], RGB, bicubic, 0-1, ImageNet mean/std.
- SigLIP variant: 224x224 bilinear, mean/std 0.5. CLIP variant: bicubic shortest edge 224 + centre crop, CLIP mean/std.
- LFS redirect: 302 to us.aws.cdn.hf.co (xet-bridge-us), covered by the existing *.hf.co host permission.
- Decision: M4-T2 uses clearsnap_detector_v2_int8.onnx logits only; the heads need multi-model features and are out of scope.

**Text: onnx-community/tmr-ai-text-detector-ONNX** (MIT, RoBERTa-base 125M, sha b9aa251, English-only per model card). Resolve base: https://huggingface.co/onnx-community/tmr-ai-text-detector-ONNX/resolve/main/

| File | Bytes |
| --- | --- |
| onnx/model_int8.onnx | 125,855,418 |
| tokenizer.json | 3,558,741 |
| vocab.json | 798,293 |
| merges.txt | 456,318 |
| config.json | 866 |

- Label mapping: index 0 = human, index 1 = ai. max_position_embeddings 514, truncation 512. LFS redirect also 302 to us.aws.cdn.hf.co.

**onnxruntime-web 1.31.0-dev.20260914-8d85527a0 dist (single deduped install):** ort-wasm-simd-threaded.wasm 14,264,838 / .mjs 24,381; ort-wasm-simd-threaded.jsep.wasm 28,352,885 / .jsep.mjs 46,851; ort-wasm-simd-threaded.jspi.wasm 16,811,691; ort-wasm-simd-threaded.asyncify.wasm 26,861,777; ort.all.min.mjs 819,606 (extern WASM); ort.all.bundle.min.mjs 865,411 (embedded).

## M4-T2 — Vision pipeline runtime (2026-11-24)

**Setup:** build copied ORT .wasm/.mjs files into dist/wasm; offscreen document created lazily by background on the first ANALYZE_IMAGE.

**Observed (CDP, extension popup page):**
- visionOnnx false in settings: ANALYZE_IMAGE on a 1x1 PNG returned metadata:no-markers (layer 1), so Layer 2 stayed off.
- visionOnnx temporarily true, no cached model: ANALYZE_IMAGE returned { label: unknown, layer: 2, reason: onnx:models-missing }.
- OFFSCREEN_STATUS returned ready: true, backend: none, loadedModels: [], downloadState: idle.
- CLEAR_MODEL_CACHE returned { ok: true }; the temporary settings change was restored afterwards.

**Not yet verified:** the 190 MB model download with progress, WebGPU session creation and real inference on an image, and the 15 s timeout path. These need a full download and are deferred to the M4-T4 runtime pass.

## M4-T3 — Text pipeline runtime (2026-11-24)

**Observed (CDP, extension popup page):**
- OFFSCREEN_STATUS before any request: ready false, backend none, loadedModels [], downloadState idle.
- ANALYZE_TEXT with textOnnx false (default settings): { label: unknown, layer: 2, reason: text:disabled }.
- CLEAR_MODEL_CACHE: { ok: true }; OFFSCREEN_STATUS afterwards: ready true, backend none, loadedModels [], downloadState idle.
- No offscreen or SlopShield console errors.

**Not yet verified:** the 125 MB q8 model download with progress, WebGPU/WASM pipeline creation, real English text inference and the 15 s timeout path. These require a full model download and belong to the M4-T4 runtime pass.

## M4-T4 — Layer 2 runtime pass (2026-11-24)

**Adapters:** x/reddit/facebook build a text plan and call ANALYZE_TEXT only for English text >= 120 chars whose Layer 1 score sits between 0.45 and max(threshold, 0.85); Layer 2 'unknown' falls back to the Layer 1 verdict. YouTube thumbnails call ANALYZE_IMAGE with skipMetadata true when visionOnnx is enabled. Google/X/Reddit image calls were already routed; background gates them with settings.visionOnnx.

**Runtime (CDP, owner profile, both modules enabled):**
- DOWNLOAD_MODELS ['vision','text'] returned { ok: true }; OFFSCREEN_STATUS then reported ready, backend webgpu, loadedModels [vision, text], downloadState ready, progress 1.
- ANALYZE_TEXT with a text-en AI fixture returned { label: ai, score: 0.9865, layer: 2, reason: onnx:text:webgpu }.
- ANALYZE_IMAGE on a 1x1 PNG returned { label: human, score: 0.3139, layer: 2, reason: onnx:vision:webgpu }.
- Offscreen Network hosts during download/inference: huggingface.co, us.aws.cdn.hf.co and the extension origin for wasm files. No jsdelivr, unpkg or other CDN.
- CLEAR_MODEL_CACHE returned { ok: true }; settings were restored to their previous value afterwards.

**Issue found and fixed:** the first attempt failed with "Failed to fetch dynamically imported module .../wasm/ort-wasm-simd-threaded.asyncify.mjs". Transformers.js requests asyncify (and jspi) variants, so the build now copies all four ORT WASM variants.

**Not verified:** simulated WebGPU failure falling back to WASM, and the 15 s timeout verdict; both need fault injection.
## Pre-Phase 5 verification (2026-11-25)

### A. Phase 4 fault injection

- **A1 WebGPU -> WASM: PASS.** Deleted `Navigator.prototype.gpu` inside the offscreen document (verified `hasGpu: false`), then ran real inference. `ANALYZE_TEXT` returned `{ label: 'ai', score: 0.9865, reason: 'onnx:text:wasm' }`; `ANALYZE_IMAGE` returned `{ label: 'human', score: 0.1114, reason: 'onnx:vision:wasm' }`; `OFFSCREEN_STATUS.backend` became `wasm`. The temporary CDP override was not committed. Vision scores differ slightly between backends on the same 1x1 PNG (0.3139 WebGPU vs 0.1114 WASM); both stay `human`.
- **A2 15 s timeout: PASS.** A temporary hook (not committed) added a 20 s delay inside the timed inference promise. `ANALYZE_TEXT` returned `{ label: 'unknown', score: 0, layer: 2, reason: 'onnx:timeout' }` after 16.7 s; `ANALYZE_IMAGE` returned the same verdict after 22.2 s (session setup included). With the hook removed, the next `ANALYZE_TEXT` returned `ai` in 0.7 s, so the offscreen slot was not stuck. The content-side `ViewportQueue` always decrements `running` in `finally`, but the max-2 queue itself was not instrumented in this pass (code-verified only).
- **A3 Cache after restart: PASS.** Downloaded both models, closed Chrome through `Browser.close`, relaunched the same profile and port, then ran both models without `DOWNLOAD_MODELS`. Both returned Layer 2 verdicts on `webgpu`; offscreen Network hosts contained only the extension origin (`pbneenhibnnlmnfbkcjmdkohdjmdckoe`) for wasm files. No `huggingface.co` or `us.aws.cdn.hf.co` traffic.
- **A4 Fresh defaults: PASS.** `CLEAR_MODEL_CACHE` then removed `settings` (defaults: `visionOnnx: false`, `textOnnx: false`). `ANALYZE_IMAGE` returned `{ label: 'unknown', layer: 1, reason: 'metadata:no-markers' }`, `ANALYZE_TEXT` returned `{ label: 'unknown', layer: 2, reason: 'text:disabled' }`, `OFFSCREEN_STATUS` reported `backend: 'none'`, `loadedModels: []`, and the offscreen Network log was empty (no Hugging Face traffic).

### B. Quality measurement on real data (FAIL)

No thresholds or weights were changed. All scores are the verdict `score`, i.e. P(artificial).

**Vision (640 px thumbnails, `visionOnnx` on).** 8 AI-generated files from Wikimedia Commons and 8 pre-2022 photographs.

| AI image | Date | Label | Score |
| --- | --- | --- | --- |
| [Algorithmically-generated AI-generated artwork of a futuristic city left in destruction.png](https://commons.wikimedia.org/wiki/File:Algorithmically-generated_AI-generated_artwork_of_a_futuristic_city_left_in_destruction.png) | 2022-10-03 | human | 0.3412 |
| [AI generated Logo experiment.jpg](https://commons.wikimedia.org/wiki/File:AI_generated_Logo_experiment.jpg) | 2023-08-30 | human | 0.3467 |
| [AI generated Logo experiment 18a.jpg](https://commons.wikimedia.org/wiki/File:AI_generated_Logo_experiment_18a.jpg) | 2023-08-30 | human | 0.3371 |
| [AI golem waiting for tasks and providing advice.jpg](https://commons.wikimedia.org/wiki/File:AI_golem_waiting_for_tasks_and_providing_advice.jpg) | 2023-09-14 | human | 0.3411 |

Four other AI files were caught earlier by Layer 1 (`metadata:png-text`, 0.99): the three "Algorithmically-generated landscape artwork..." PNGs (2022-09-29) and "2023-03 AI images ZvD 01.png" (2023-03-09).

| Real photo | Date | Label | Score |
| --- | --- | --- | --- |
| [Dülmen, Umland, Sonnenaufgang -- 2012 -- 8084.jpg](https://commons.wikimedia.org/wiki/File:D%C3%BClmen,_Umland,_Sonnenaufgang_--_2012_--_8084.jpg) | 2012 | human | 0.3229 |
| [Ganzenveer bedekt met dauw. (d.j.b.) 02.jpg](https://commons.wikimedia.org/wiki/File:Ganzenveer_bedekt_met_dauw._(d.j.b.)_02.jpg) | 2018 | human | 0.3144 |
| [04-09-12-Schaupflügen-Fahrenwalde-RalfR-IMG 1232.jpg](https://commons.wikimedia.org/wiki/File:04-09-12-Schaupfl%C3%BCgen-Fahrenwalde-RalfR-IMG_1232.jpg) | 2004 | human | 0.3079 |
| [A smoky day at the Sugar Bowl--Hupa.jpg](https://commons.wikimedia.org/wiki/File:A_smoky_day_at_the_Sugar_Bowl--Hupa.jpg) | 1923 | human | 0.3296 |
| [CANADAMIKE.jpg](https://commons.wikimedia.org/wiki/File:CANADAMIKE.jpg) | 2009 | human | 0.3196 |
| [A touareg at the Festival au Desert near Timbuktu, Mali 2012.jpg](https://commons.wikimedia.org/wiki/File:A_touareg_at_the_Festival_au_Desert_near_Timbuktu,_Mali_2012.jpg) | 2012 | human | 0.3158 |
| [Capri - 7224.jpg](https://commons.wikimedia.org/wiki/File:Capri_-_7224.jpg) | 2008 | human | 0.3297 |
| [Albert Reiss LOC ggbain-25651.jpg](https://commons.wikimedia.org/wiki/File:Albert_Reiss_LOC_ggbain-25651.jpg) | 1901-1919 | human | 0.3302 |

Direction is not reversed: photographs score low (P(artificial) 0.31-0.33) and AI art is not scored high. But the model does not separate the two sets at all (AI 0.337-0.347 vs real 0.308-0.330), so all four AI images that reached Layer 2 were missed. **0/8 real photos would be flagged at `threshold = 0.80`.** Layer 1 caught half of the AI set by metadata alone.

**Text (`textOnnx` on, truncation 512).** 5 dated Wikipedia talk-page paragraphs (2021), 5 dated Hacker News comments (2015), 5 AI fixtures from `text-en.json`, plus 5 clean Wikipedia article paragraphs as a control.

| Human text | Date | Label | Score |
| --- | --- | --- | --- |
| [Talk:Main Page](https://en.wikipedia.org/w/index.php?title=Talk%3AMain_Page&oldid=1026205180) | 2021-05-31 | ai | 0.9396 |
| [Talk:Python (programming language)](https://en.wikipedia.org/w/index.php?title=Talk%3APython%20(programming%20language)&oldid=1024963827) | 2021-05-25 | ai | 0.9195 |
| [Talk:Bitcoin](https://en.wikipedia.org/w/index.php?title=Talk%3ABitcoin&oldid=1025655899) | 2021-05-28 | ai | 0.9463 |
| [Talk:Climate change](https://en.wikipedia.org/w/index.php?title=Talk%3AClimate%20change&oldid=1025695887) | 2021-05-29 | ai | 0.8013 |
| [Talk:Association football](https://en.wikipedia.org/w/index.php?title=Talk%3AAssociation%20football&oldid=1026052170) | 2021-05-31 | ai | 0.9856 |
| [HN comment 9999999](https://news.ycombinator.com/item?id=9999999) | 2015-08-03 | ai | 0.9090 |
| [HN comment 9999998](https://news.ycombinator.com/item?id=9999998) | 2015-08-03 | human | 0.5853 |
| [HN comment 9999997](https://news.ycombinator.com/item?id=9999997) | 2015-08-03 | ai | 0.9718 |
| [HN comment 9999989](https://news.ycombinator.com/item?id=9999989) | 2015-08-03 | ai | 0.9678 |
| [HN comment 9999987](https://news.ycombinator.com/item?id=9999987) | 2015-08-03 | ai | 0.9830 |

AI fixtures: 5/5 `ai`, scores 0.9859-0.9868. Clean 2021 article prose (Bitcoin, Python, Climate change, Association football, Capri): 5/5 `human`, score 0.0 (the pipeline reports 0 when the winning label is not AI). Removing wiki markup from the talk paragraphs did not help (still 0.88-0.98 `ai`). **4/5 Hacker News comments and 5/5 Wikipedia discussions would be flagged at `threshold = 0.80`**, so the text model is not usable for informal comment text in its current form.
### C. Static audit (PASS)

- **Network:** `fetch` calls exist only in `background.ts` (AiSList), `offscreen/image-fetcher.ts` (candidate images, `credentials: 'omit'`), `offscreen/vision.ts` (model download) and Transformers.js internals (model files, `useBrowserCache`). `src/content/ui-wrapper.ts:33` matches the word `fetch` only as a reason label (`reasonFetch`). No `XMLHttpRequest`, `WebSocket` or `sendBeacon` anywhere in `src/`.
- **Manifest:** permissions are `offscreen`, `storage`, `unlimitedStorage`, `alarms`; no `<all_urls>`. `host_permissions` are `https://raw.githubusercontent.com/Override92/AiSList/*`, Hugging Face (`huggingface.co`, `*.hf.co`, `*.huggingface.co`), `i.ytimg.com`, `yt3.ggpht.com`, `pbs.twimg.com`, `i.redd.it`, `preview.redd.it`, `external-preview.redd.it`, `*.fbcdn.net`, `media.licdn.com`, `encrypted-tbn0.gstatic.com`. `media.licdn.com` is unused because LinkedIn is not implemented.
- **Messaging:** every message type in `src/shared/messages.ts` carries `target`; `isForTarget` guards both listeners. `src/offscreen/` has no `chrome.storage` call (only a comment). `writeWhitelist`, `writeStats`, `writeAisListCache` are called only from `background.ts`.
- **AiBlock provenance:** `git grep` for `ai-blocker`, `shortsChannelCache`, `ai-blocker-shorts-overlay`, `ownerChannelName` matches only `docs/DEVLOG.md` and `docs/FINDINGS.md`, where AiBlock behaviour is recorded for comparison. No AiBlock code, class names or cache names exist in `src/`.
- **Repo hygiene:** `git ls-files` contains no `.chrome-profile`, no `text-pl-holdout.json` and no `dom-dumps/`; `git log --all --stat` for those paths is empty. No `sessionid`/`cookie`/`bearer`/`api_key` values. Docs contain only public creator handles (`@airevolutionx`, `@kagesori`) from live verification; commit identity is `SlopShield Dev <dev@localhost>`.

### D. Documentation corrections

`docs/SPEC.md` §5 now lists the optional `visionOnnx`/`threshold` (image) and `textOnnx`/`threshold` (text) transport fields injected by background. §8 replaces `browser-use` with CDP against the owner profile. `docs/PLAN.md` now states that ORT files are copied from `node_modules` into `dist/wasm`, the Phase 2 long-task criterion is a delta versus the extension disabled, and `M3-T9` covers Facebook only (LinkedIn not implemented).
## Model candidate benchmark (2026-11-25)

Same 16 Wikimedia images (8 AI, 8 real) and 15 texts (5 Wikipedia 2021, 5 Hacker News 2015, 5 AI fixtures) as section B. Candidate models ran on WebGPU in a temporary extension page (`dist/bench/`, not committed). Baselines are the current models from section B.

**Vision** (224 px, ImageNet normalization; `aiScore` = P(artificial) after label mapping):

| Candidate | int8 size | AI mean | Real mean | AI flagged at 0.80 | Real flagged at 0.80 |
| --- | --- | --- | --- | --- | --- |
| current `clearsnap` | 189.6 MB | 0.34 | 0.32 | 0/4 reaching Layer 2 | 0/8 |
| `onnx-community/ai-image-detection-ONNX` | 83.3 MB | 0.558 | 0.536 | 0/8 | 0/8 |
| `onnx-community/SMOGY-Ai-images-detector-ONNX` | 88.9 MB | 0.991 | 0.994 | 8/8 | 8/8 |
| `onnx-community/ai-image-detect-distilled-ONNX` | 14.6 MB | 0.465 | 0.474 | 0/8 | 0/8 |
| `Organika/sdxl-detector` (fp32) | 337.3 MB | 0.753 | 0.031 | **6/8** | **0/8** |

Only Organika separates the classes: AI images score 0.983-1.000 except "2023-03 AI images ZvD 01.png" (0.000) and "AI generated Logo experiment.jpg" (0.074); real photos score 0.000-0.220. Threshold sweep 0.50-0.90 gives the same 6/8 AI and 0/8 real. The model is Swin, 224 px, CC-BY-NC-3.0, and has no int8 ONNX in the repository (only fp32 337.3 MB).

**Text** (`aiScore` = P(AI) from the top label and its score):

| Candidate | int8 size | AI mean | Human mean | AI flagged at 0.80 | Human flagged at 0.80 |
| --- | --- | --- | --- | --- | --- |
| current `tmr` | 120.0 MB | 0.986 | 0.93 (wiki), 0.89 (HN) | 5/5 | 9/10 |
| `onnx-community/chatgpt-detector-roberta-ONNX` | 120.0 MB | 0.005 | 0.036 | 0/5 | 0/10 |
| `onnx-community/roberta-base-openai-detector-ONNX` | 120.0 MB | 0.007 | 0.027 | 0/5 | 0/10 |

Both text candidates are safe on human comments but detect none of the AI fixtures (highest 0.030), so they are not usable as detectors. No tested text model combines low false positives with any AI recall.

**Conclusion:** no text replacement exists among the tested candidates; the only working vision candidate is Organika at 337.3 MB fp32 (no int8 build available, and self-quantized files cannot be served from Hugging Face).
### Correction to the vision benchmark (2026-11-25)

The Organika row above is wrong. Re-running Organika alone in a clean page and through the extension gives different numbers than the multi-model benchmark page, so the earlier "6/8 AI, 0/8 real" result is invalid (the multi-model page most likely mixed WebGPU sessions). Corrected single-model results on the same 16 images:

| AI image | Score |
| --- | --- |
| Algorithmically-generated landscape artwork of forest with Shinto shrine.png | 1.000 |
| ...using negative prompt for green trees.png | 1.000 |
| ...using negative prompt for round stones.png | 1.000 |
| Algorithmically-generated AI-generated artwork of a futuristic city left in destruction.png | 0.997 |
| 2023-03 AI images ZvD 01.png | 0.000 |
| AI generated Logo experiment.jpg | 0.752 |
| AI generated Logo experiment 18a.jpg | 0.996 |
| AI golem waiting for tasks and providing advice.jpg | 1.000 |

| Real photo | Score |
| --- | --- |
| Dülmen, Umland, Sonnenaufgang -- 2012 -- 8084.jpg | 0.995 |
| Ganzenveer bedekt met dauw. (d.j.b.) 02.jpg | 0.000 |
| 04-09-12-Schaupflügen-Fahrenwalde-RalfR-IMG 1232.jpg | 0.000 |
| A smoky day at the Sugar Bowl--Hupa.jpg | 0.034 |
| CANADAMIKE.jpg | 0.918 |
| A touareg at the Festival au Desert near Timbuktu, Mali 2012.jpg | 0.000 |
| Capri - 7224.jpg | 0.935 |
| Albert Reiss LOC ggbain-25651.jpg | 1.000 |

At `threshold = 0.80`: 6/8 AI flagged, **4/8 real photos flagged**. At 0.99: 6/8 AI, 2/8 real. The extension runtime reproduces the same scores (city 0.997, logo 0.752, Dülmen 0.995, Sugar Bowl 0.034), so this is the real model behaviour, not a harness artefact.

Conclusion: Organika catches AI art but produces too many false positives on real photographs, and the other three candidates do not separate the classes at all. No tested vision model is acceptable.

## Layer 2 removal (2026-11-25)

Owner decision after the benchmark corrections: remove ONNX inference entirely. Both text candidates had no AI recall (0/5 fixtures), the current text model flagged 9/10 human comments, and the only working vision candidate (Organika) flagged 4/8 real photos. The extension now uses Layer 0 (`AiSList`) + Layer 1 (image metadata, PL/EN text heuristics). `dist/` dropped from ~86 MB of ORT runtime to 111 KB.

The offscreen document remains for Layer 1 metadata scanning. `docs/SPEC.md` and `docs/PLAN.md` still describe Phase 4 Layer 2 and were not edited (no owner authorisation for those sections).
## Phase 5 — popup, options, README (2026-11-25)

**Popup** (PL UI, rebuilt extension over CDP): heading and status localized, module checkboxes reflect stored settings, threshold shows 0.80, mode `collapse`, blocked counter reads stats, no console exceptions. Changing the slider to 0.90 and disabling text heuristics in one burst persisted both values after `setSettings` was serialized (`threshold: 0.9`, `textHeuristics: false`); before the fix the second write overwrote the first.

**Options**: blocklist info shows `Handle: 70941` and the refresh timestamp, whitelist renders empty, stats show the blocked total, attribution links to `https://github.com/Override92/AiSList`; no console exceptions.

**Manifest**: permissions are now `offscreen`, `storage`, `alarms`; hosts are AiSList plus the X/Reddit/Google image CDNs. Removed the Hugging Face hosts, YouTube image hosts, Facebook/LinkedIn hosts, `unlimitedStorage`, the `wasm-unsafe-eval` CSP token and the LinkedIn content script. `dist/` is 117 KB.

## Phase 5 completion — whitelist removal, stats reset, dependency cleanup (2026-11-26)

Options runtime check (PL UI, reloaded `dist/` over CDP): adding `test:smoke` through the input persisted it and rendered a per-entry `Usuń` button; clicking it removed the key and re-showed the empty state. Writing `{blockedTotal: 7, blockedByModule: {youtube: 7}}` and clicking `Wyzeruj liczniki` left `{blockedTotal: 0, blockedByModule: {}}` and the status `Liczniki wyzerowane.`; no console exceptions.

Dependencies after Layer 2 removal: `onnxruntime-web`, `@huggingface/transformers`, the Vite ORT alias/condition and the pinned override are gone. `@types/node` is now an explicit dev dependency because `tsc` no longer receives Node globals transitively. `node_modules` is 73 MB (was ~1.5 GB with ORT/Transformers), `dist/` 121 KB.

## Manual blocklist — runtime check (2026-11-26)

Injected a synthetic X post (handle `/sloptesthandle`, an AI fixture scoring 0.87) into `x.com/home` with the tab in the foreground. The adapter painted `SlopShield: Prawdopodobnie AI (87%)` / `heurystyki tekstu` with `Pokaż`, `To nie AI` and `Oznacz jako slop`. Clicking the mark button changed it to `Oznaczono` and wrote `x:@sloptesthandle` to `manualBlocklist`; options listed the key with `Usuń`, and removal restored the empty state with `Usunięto.`. A later post from the same handle with a distinct status id collapsed as `(100%)` / `oznaczone ręcznie`. No console exceptions.

Note: the CDP tab must be foreground; a background tab did not run `IntersectionObserver` callbacks, so the queue never painted.

## Public blocklist landscape (2026-11-26)

**Method:** searched and read the project pages/repositories on 2026-11-26. Counts are as published by each project; none were downloaded or re-counted here.

| Source | Scope | Size / format | License | Activity / notes |
| --- | --- | --- | --- | --- |
| `Override92/AiSList` | YouTube `@handle` list | 70,941 handles in our cache; plain text | CC BY-NC 4.0 | 27k commits; used by AiBlock; the website advertises 12,826 channels, so treat the live count as authoritative |
| Blocked for AI Reply (`blockedforaireply.com`) | X accounts that post AI replies | 3,440 accounts on 2026-11-25; JSON API + username/ID exports; `api/ids.txt`, `api/usernames.txt`, `api/accounts.json`, `api/removed.json` | no explicit data licence found on the page; the third-party userscript is MIT but covers script code only | continuously updated; per-account evidence; maintainer reports 4 false positives in ~4,000 accounts and calls flags opinions; page states the list is "provided as is" |
| `heyitsR1/killslop` | X accounts, YouTube channels, LinkedIn authors | exports at `api.killslop.app/api/v1/export/{x-accounts,youtube-channels,linkedin-authors}.json`; `api/v1/x-spam.json` for the extension; worker rebuilt every 30 min | exports CC BY-SA 4.0; code GPL-3.0 | launched 2026-09; merges levelsio, Clankwall and reviewed marks; the live X export on 2026-11-26 held 29 accounts (10 handles, 19 numeric ids) |
| `alvi-se/ai-ublock-blacklist` | AI content-farm domains and paths in search results | 2,636 uBO rules (kiwisearch count, 2026-11-12) | GPL-3.0 | manual curation, 345 commits, 665 stars |
| `popcar2/BadWebsiteBlocklist` | AI spam / misleading sites | 418 rules, 204 of them section-level | CC0 | small, permissive |
| `laylavish/uBlockOrigin-HUGE-AI-Blocklist` | Sites with AI-generated imagery in image search | 1,000+ sites, uBO/uBlacklist/hosts | CC0 | original inactive since Nov 2025; `just_a_husk` fork maintains it |
| `Stevoisiak/Stevos-AI-Blocklist` | Hides AI features and AI-labelled content (Google AI Overview, YouTube AI buttons, X Grok, Reddit Answers) | uBO/AdGuard filter syntax | MIT | 2,156 commits; selectors, not a handle/domain dataset |
| `agsimmons/ai-content-blocklist` | AI-generated news/answer sites | uBlacklist format | CC0 | 52 commits, narrower focus |
| `lumiworx/HPT-AI-Blocklist` | AI sites and content | ~1,100 hosts entries | not checked | DNS/hosts level, not usable for in-page collapse |

**Blocked for AI Reply userscript (checked 2026-11-26):** `greasyfork.org/en/scripts/606296-blocked-for-ai-reply` by glaurossi, v1.4.3 on the info page (v1.4.5 in the code header), MIT. It does not embed data: it downloads `blockedforaireply.com/api/ids.txt` (numeric X user IDs, one per line), resolves each ID through X's `UserByRestId` GraphQL call, then blocks by ID. So MIT covers the script, not the list. For SlopShield the IDs are rename-safe but the X adapter only sees handles in the DOM (`a[href="/handle"]`), so `api/usernames.txt` or the JSON API is the usable input; `api/ids.txt` would need an ID-to-handle map.

**KillSlop X export check (2026-11-26):** `curl` against `export/x-accounts.json` returned 4,481 bytes with `license: "CC-BY-SA-4.0"`, `attribution: "KillSlop (https://killslop.app)"` and 29 `accounts` rows: 10 use `x:@handle`, 19 use `x:u:<numeric id>`. `api/v1/x-spam.json` also returned 29 rows, all flagged `k`, while its `sources.levelsio.total` said 2,117; the levelsio rows are not in that file, so the downloadable list is small today. `?all=1` and `?scope=all` do not change the export.

**Fit for SlopShield:** X handle lists are the direct complement to AiSList. Domain lists would need a new rule parser and a Google-results collapse path. KillSlop's YouTube export overlaps AiSList and would need de-duplication. Filter-syntax lists (Stevo) are not a portable data source. Licences differ: CC0 is easiest, CC BY-SA requires attribution and share-alike on derived lists, GPL data needs a licence review before bundling, and the levelsio list has no explicit data licence.
