# SlopShield

Privacy-first Chrome extension (Manifest V3) that collapses or hides AI slop on YouTube, Google Search, X/Twitter, Reddit and Facebook using a local blocklist and explicit slop patterns. It does not attempt general AI-vs-human detection. Everything runs locally: no telemetry, no analytics, no account, no remote code.

## Features

- **YouTube:** matches feed, search and channel cards against the `Override92/AiSList` blocklist, plus Shorts overlays with a Skip button.
- **Google Search:** collapses the AI Overview block.
- **X/Twitter:** the KillSlop reply blocklist, plus weighted PL/EN text heuristics with a local whitelist ("Not AI") and manual blocks ("Mark as slop") that hide future posts from the same handle.
- **Reddit, Facebook:** weighted PL/EN text heuristics with the same whitelist and manual blocks.
- **Images:** binary metadata inspection (PNG text chunks, JPEG EXIF/XMP, WebP, IPTC/XMP `DigitalSourceType`, C2PA/JUMBF) for the images that still reach Layer 1.
- **Controls:** master toggle, per-module toggles, sensitivity threshold (0.50–0.95), collapse-with-bar or hard-hide mode, blocked counters.
- **UI:** Polish and English, following the browser language.

## Limitations

- Detection is best-effort pattern matching, not a general AI detector. Expect misses.
- YouTube coverage comes from the AiSList handles only; channels outside the list are not judged.
- The KillSlop X export currently publishes 29 accounts, 10 of them with a `@handle`; rows keyed only by numeric user id are skipped because the page DOM exposes handles, not ids. The X list therefore catches very little today.
- Most image CDNs strip provenance: of 124 live images from X, Reddit and Google, zero carried C2PA/XMP/IPTC markers, so image metadata rarely fires on feeds.
- Facebook is experimental: it relies on geometry and text hashes because its post roles render as zero-size placeholders.
- Removing a whitelist entry affects future scans only; items already collapsed stay collapsed until the page reloads. The same applies to manual blocks.

## Install (unpacked)

1. `npm install`
2. `npm run build`
3. Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dist/`.

## Privacy

- No telemetry and no browsing data leave the device.
- Outbound requests are limited to:
  - `https://raw.githubusercontent.com/Override92/AiSList/*` — blocklist sync (24 h alarm).
  - `https://api.killslop.app/api/v1/export/x-accounts.json` — X reply list sync (6 h alarm).
  - Candidate image bytes from the supported CDNs, fetched with `credentials: 'omit'` and analysed locally.
- Storage is `chrome.storage.local`: settings, blocklist cache, whitelist and counters.
- Permissions: `storage`, `alarms`, `offscreen`, plus the specific image/blocklist hosts. No `<all_urls>`, no remote scripts, no `wasm-unsafe-eval`.

## Development

- `npx tsc --noEmit` — typecheck.
- `npm test` — Vitest; the sealed holdout suite is excluded and runs only via `npm run test:holdout`.
- `npm run build` — Vite multi-pass build into `dist/`.

Layer 2 (ONNX text/vision models) was removed after the quality benchmark: no tested model combined acceptable recall with a low false-positive rate. See `docs/FINDINGS.md` and `docs/DEVLOG.md`.

## Licenses and attribution

- Blocklist data: [Override92/AiSList](https://github.com/Override92/AiSList), **CC BY-NC 4.0**. This project is non-commercial.
- X reply list data: [KillSlop](https://killslop.app), **CC BY-SA 4.0**, attribution `KillSlop (https://killslop.app)`. The list is fetched at runtime and never bundled; anything derived from it must stay under the same licence.
- Project license: **TBD by the owner**.
