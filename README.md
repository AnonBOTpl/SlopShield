# SlopShield

**English** | [Polski](README-pl.md)

Privacy-first Chrome extension (Manifest V3) that collapses or hides AI slop on YouTube, Google Search, X/Twitter, Reddit and Facebook. It is a blocklist plus explicit slop patterns, not general AI detection: it acts on maintainer-curated lists, user marks and a small set of obvious template patterns. Everything runs locally: no telemetry, no analytics, no account, no remote code.

<img src="docs/images/popup-en.png" alt="SlopShield popup with the master toggle, module toggles, sensitivity slider, action mode and per-module blocked counters" width="320">

*The popup (English UI): master toggle, module switches, sensitivity, action mode and blocked counters.*

## Features

- **YouTube:** matches feed, search and channel cards against the `Override92/AiSList` blocklist, plus Shorts overlays with a Skip button. A flag button in the player control bar marks the current video or its channel; marked items disappear from the page.
- **Google Search:** collapses the AI Overview block.
- **X/Twitter:** the KillSlop reply blocklist, plus weighted PL/EN text heuristics with a local whitelist ("Not AI") and manual blocks ("Mark as slop") that hide future posts from the same handle.
- **Reddit, Facebook:** weighted PL/EN text heuristics with the same whitelist and manual blocks.
- **Images:** binary metadata inspection (PNG text chunks, JPEG EXIF/XMP, WebP, IPTC/XMP `DigitalSourceType`, C2PA/JUMBF) for the images that still reach Layer 1.
- **Controls:** master toggle, per-module toggles, sensitivity threshold (0.50–0.95), collapse-with-bar or hard-hide mode, per-module blocked counters in the popup, and scanned / blocked counters plus JSON export/import of the local data in the options page.
- **UI:** Polish and English, following the browser language.

## What's new in 0.2.0

- **YouTube player flag.** A flag button in the player control bar marks the current video or the current channel as AI. Marked videos and channels disappear from feeds, search and recommendations; a marked watch page hides the player and offers "Show anyway" so the tab is never a dead end.
- **Editable manual list.** Settings → Manual blocks lists every key and now accepts new ones: `youtube:@handle`, `youtube:video:<id>`, `x:@handle`, `reddit:u/author`, `facebook:<hash>`, `hash:<sha1>`. The list scrolls inside its own box.
- **Scanned counters.** Statistics show `scanned / blocked` per module. Zero scanned items on a page full of cards means the selectors stopped matching, which is the early warning for a broken adapter.
- **Local data export/import.** Whitelist and manual blocks can be exported to JSON and merged back, so uninstalling or moving to another browser does not lose them.
- **Extension icon.** Amber shield with a dark bar, used on the toolbar and in the extensions page.
- **Fewer console errors.** Content scripts now stay silent after the extension is reloaded instead of throwing `Extension context invalidated`.

## Limitations

- Detection is best-effort pattern matching, not a general AI detector. Expect misses.
- YouTube coverage comes from the AiSList handles plus your own marks; channels outside those lists are not judged.
- The KillSlop X export currently publishes 29 accounts, 10 of them with a `@handle`; rows keyed only by numeric user id are skipped because the page DOM exposes handles, not ids. The X list therefore catches very little today.
- Most image CDNs strip provenance: of 124 live images from X, Reddit and Google, zero carried C2PA/XMP/IPTC markers, so image metadata rarely fires on feeds.
- Facebook is experimental: it relies on geometry and text hashes because its post roles render as zero-size placeholders.
- A marked YouTube channel hides feed, search and channel-tab cards. Watch-page sidebar recommendations carry no channel link, so a channel mark does not remove them; mark the individual videos instead.
- Removing a whitelist entry affects future scans only; items already collapsed stay collapsed until the page reloads. The same applies to manual blocks.

## Install

### From a release (recommended)

1. Open the [Releases](https://github.com/AnonBOTpl/SlopShield/releases) page and download `slopshield-0.2.0.zip`.
2. Unzip it anywhere permanent; the folder must keep `manifest.json` at its root.
3. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the unzipped folder.
4. Reload any open YouTube/X/Reddit tabs so the content scripts attach.

### From source (unpacked)

1. `npm install`
2. `npm run build`
3. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dist/`.

## Releases

Each release ships one asset, `slopshield-<version>.zip`, built from `dist/`: that is the extension only — manifest, background worker, content scripts, popup, options, offscreen document, locales and icons. It contains no sources, tests, docs, `node_modules` or development tooling. Install it with **Load unpacked**; the Chrome Web Store is not used.

## Privacy

- No telemetry and no browsing data leave the device.
- Outbound requests are limited to:
  - `https://raw.githubusercontent.com/Override92/AiSList/*` — blocklist sync (24 h alarm).
  - `https://api.killslop.app/api/v1/export/x-accounts.json` — X reply list sync (6 h alarm).
  - Candidate image bytes from the supported CDNs, fetched with `credentials: 'omit'` and analysed locally.
- Storage is `chrome.storage.local`: settings, blocklist cache, whitelist, manual blocks and counters. Settings → **Local data** exports them to a JSON file and merges them back on import; they are lost if the extension is uninstalled without an export.
- Permissions: `storage`, `alarms`, `offscreen`, plus the specific image/blocklist hosts. No `<all_urls>`, no remote scripts, no `wasm-unsafe-eval`.

## Development

- `npx tsc --noEmit` — typecheck.
- `npm test` — Vitest; the sealed holdout suite is excluded and runs only via `npm run test:holdout`.
- `npm run build` — Vite multi-pass build into `dist/`.

Layer 2 (ONNX text/vision models) was removed after the quality benchmark: no tested model combined acceptable recall with a low false-positive rate. See `docs/FINDINGS.md` and `docs/DEVLOG.md`.

## Licenses and attribution

- **Code:** [PolyForm Noncommercial License 1.0.0](LICENSE) (`PolyForm-Noncommercial-1.0.0`). Use, change and share for noncommercial purposes; keep the licence text and the `Required Notice:` line with any copy. Commercial use needs a separate licence from the owner.
- **Blocklist data:** [Override92/AiSList](https://github.com/Override92/AiSList), **CC BY-NC 4.0**. Fetched at runtime, never bundled.
- **X reply list data:** [KillSlop](https://killslop.app), **CC BY-SA 4.0**, attribution `KillSlop (https://killslop.app)`. Fetched at runtime, never bundled; anything derived from it must stay under the same licence.
- These data licences follow the data, not the code: redistributing a build that bundles them would add their terms.
