# AGENTS.md — SlopShield (Chrome MV3 Anti-AI Content Extension)

## Project Goal & Distribution Target
SlopShield is a privacy-first, 100% local Chrome Extension (Manifest V3) that detects and collapses/hides AI-generated content ("AI slop") across YouTube, Google Search, X/Twitter, Reddit, Facebook, and LinkedIn using a layered cost-first funnel:
1. **Layer 0:** Platform rules + dynamic `Override92/AiSList` blocklist (`@handle` `Set<string>`)
2. **Layer 1:** Image binary metadata inspection (PNG/JPEG/WebP/IPTC/XMP/C2PA) + PL/EN text heuristics
3. **Layer 2:** Local ONNX models running in an MV3 Offscreen Document via WebGPU (with WASM fallback)

- **Distribution target:** Personal use, loaded unpacked in Chrome. Keep Chrome Web Store compliance rules intact (no remote code/scripts, explicit permissions) so publishing remains possible later, without optimizing for store listing/review submission.
- **Privacy & Zero Telemetry:** Zero telemetry, zero analytics, and zero user/browsing data leaves the device. The only allowed outbound network requests are fetching `AiSList`, downloading user-enabled ONNX model weights, and fetching visible candidate image bytes (`credentials: 'omit'`) for local inspection.
- **Licensing:** Non-commercial project (`Override92/AiSList` is `CC BY-NC 4.0`). Project license itself: **TBD by owner**.

## Communication
- Report to the owner in **Polish**. Keep code, identifiers, file names, commit messages and docs in **English**.

## Tech Stack
- **Extension:** Chrome Manifest V3, UI localized in **PL and EN** via `chrome.i18n` (`_locales/pl`, `_locales/en`; defaults to browser UI language, fallback `en`)
- **Language & Build:** TypeScript (`strict: true`), Vite + multi-pass `scripts/build.mjs` (separate self-contained IIFE bundles per content script entry, ES module for `background.ts`, standard HTML entries for `offscreen`, `popup`, `options`)
- **Testing:** Vitest (`npm test`)
- **AI Runtime:** Single deduplicated version of `onnxruntime-web` (for vision `.onnx`) + `@huggingface/transformers` (for text `.onnx`)
- **DOM Isolation:** Shadow DOM host inserted as an adjacent sibling (never reparent/wrap target elements)

## Canonical Directory Structure
```text
SlopShield/
├── AGENTS.md
├── README.md                          # Written in M5-T3
├── .gitignore                         # Must list tests/fixtures/text-pl-holdout.json
├── package.json
├── tsconfig.json
├── vite.config.ts
├── scripts/
│   └── build.mjs
├── public/
│   ├── manifest.json
│   ├── wasm/                          # Local onnxruntime-web .wasm & .mjs files
│   └── _locales/
│       ├── en/messages.json
│       └── pl/messages.json
├── src/
│   ├── shared/
│   │   ├── types.ts                   # Verdict, Settings, Whitelist, Stats types
│   │   ├── messages.ts                # Typed runtime message unions
│   │   └── storage.ts                 # chrome.storage.local typed helpers
│   ├── background/
│   │   └── background.ts              # MV3 Service Worker (alarms, AiSList sync, offscreen lifecycle, router)
│   ├── offscreen/
│   │   ├── offscreen.html
│   │   ├── offscreen.ts               # Message handler & idle coordinator
│   │   ├── image-fetcher.ts           # Single fetch point (credentials: 'omit') + byte cache
│   │   ├── vision.ts                  # Layer 2 ONNX vision inference
│   │   └── text.ts                    # Layer 2 Transformers.js text inference
│   ├── modules/
│   │   ├── aislist.ts                 # AiSList fetch/parse helpers
│   │   ├── metadata-scanner.ts        # Layer 1 binary PNG/JPEG/WebP/XMP/IPTC/C2PA parser
│   │   ├── text-heuristics.ts         # Layer 1 PL/EN weighted heuristics
│   │   └── language-detect.ts         # Lightweight PL/EN/unknown detector (stopword/character based)
│   ├── content/
│   │   ├── ui-wrapper.ts              # Adjacent Shadow DOM collapse bar + WeakMap state
│   │   ├── viewport-queue.ts          # IntersectionObserver + MutationObserver queue (max 2 concurrent)
│   │   └── adapters/
│   │       ├── shared.ts              # Common adapter utilities & recycling cleanup
│   │       ├── youtube.ts
│   │       ├── google.ts
│   │       ├── x.ts
│   │       ├── reddit.ts
│   │       ├── facebook.ts
│   │       └── linkedin.ts
│   ├── popup/
│   │   ├── popup.html
│   │   └── popup.ts
│   └── options/
│       ├── options.html
│       └── options.ts
├── tests/
│   ├── fixtures/
│   │   ├── README.md
│   │   ├── text-pl.json
│   │   ├── text-en.json
│   │   └── text-pl-holdout.json       # SEALED holdout of real PL human texts, collected by a separate agent session (gitignored; NEVER read)
│   ├── holdout.test.ts                # Run via `npm run test:holdout`; aggregate output only; skipped if file absent
│   └── *.test.ts
├── docs/
│   ├── SPEC.md
│   ├── PLAN.md
│   ├── DEVLOG.md                      # Chronological dev log, append-only
│   └── FINDINGS.md                    # Verification outputs from M2-T0, M3-T0, M3-T8, M4-T0
└── .agents/
    └── skills/
        └── mv3-onnx-check/
            └── SKILL.md
```

## Critical Engineering Constraints (DO NOT VIOLATE)
1. **No AI in Service Worker:** MV3 Service Workers do NOT support WebGPU and terminate after ~30s idle. All ONNX / Transformers.js inference MUST run inside `src/offscreen/offscreen.ts` (`chrome.offscreen`, reason `WORKERS`, 5-minute idle auto-close).
2. **No Remote Code / CDN:** Never load JS or `.wasm` from remote CDNs. Bundle a single `onnxruntime-web` version, copy `.wasm`/`.mjs` (including `.jsep` WebGPU files) to `public/wasm/`, set BOTH `ort.env.wasm.wasmPaths` and Transformers.js `env.backends.onnx.wasm.wasmPaths` to `chrome.runtime.getURL('wasm/')`, and configure `"content_security_policy": { "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" }`.
3. **WebGPU Compatibility (incl. GTX 1060) & Single-Thread WASM:** Prefer `int8`/`q8` or `fp32` ONNX models over `q4f16`. Always wrap WebGPU initialization with automatic fallback to `wasm`. Force `numThreads = 1` on both `ort.env.wasm` and `env.backends.onnx.wasm` (do not use COOP/COEP headers).
4. **Performance & CPU Budget:** Never scan the entire DOM on load. Use `IntersectionObserver` + `MutationObserver` to process only items near the viewport, max 2 concurrent AI tasks, with an in-memory/per-session cache keyed by text hash or image URL. Never reparent/wrap host framework DOM nodes.
5. **Non-Destructive Default UX:** The default mode is `collapse` for ALL sources (including Google AI Overview and `AiSList` matches). Hard hide happens only when the global `settings.mode` is `'hide'` (no per-source overrides). In collapse mode, insert a Shadow DOM collapse bar as a sibling and hide the target node: `[SlopShield: Likely AI (XX%)] [Show] [Not AI]`. Clicking `Not AI` adds a namespaced key (`platform:handle` or `hash:<sha1>`) to the local whitelist.
6. **AiSList License (`CC BY-NC 4.0`):** Do NOT commit the raw `AiSList` dataset into the repository. Fetch it dynamically in `background.ts` to `chrome.storage.local` (24h alarm), load it into a `Set<string>` inside `youtube.ts` (reloading via `chrome.storage.onChanged`), and credit `Override92/AiSList` in `options.html` and `README.md`. Keep the project non-commercial.
7. **Lazy Model Downloads:** Do NOT download ONNX models on extension install. Download and cache them (via Cache API) only when the user enables an ONNX module or clicks "Download models" in the popup.
8. **Message Routing & Write Ownership:** Every runtime message carries a `target` (`'background'` | `'offscreen'`); each listener ignores messages not addressed to it (extension pages all receive `runtime.sendMessage` broadcasts). Only `background.ts` writes `whitelist` and `stats` to `chrome.storage.local` (content scripts send `ADD_WHITELIST` / `INCREMENT_STATS`); content scripts treat storage as read-only. The offscreen document has `chrome.runtime` only: no `chrome.storage`.

## Workflow & Verification Commands
- Work strictly phase by phase following `docs/PLAN.md`. Reference task IDs (e.g., `M2-T0`, `M4-T1`).
- Never invent live DOM selectors, `AiSList` URLs/counts, or model config values—complete the corresponding verification task (`M2-T0`, `M3-T0`, `M4-T0`) and document facts in `docs/FINDINGS.md`. Live-site verification is done with `browser-use` following `docs/SPEC.md` §8. If a surface cannot be reached (login wall, blocked, no UI language available), mark it `BLOCKED` in `docs/FINDINGS.md` and ask the owner for HTML dumps; never fill the gap from memory.
- **Sealed holdout:** `tests/fixtures/text-pl-holdout.json` is a measurement set collected independently. Never open, read, print, grep, copy, summarize, or quote its contents, and never tune weights, rules, or thresholds against it. The only allowed access is `npm run test:holdout` (`tests/holdout.test.ts`), which must print aggregates only: sample count, number flagged at the current threshold, and the `id`s of flagged samples, split by `tricky` true/false, never any sample text. `npm test` must exclude it. If you need to debug a flagged id, ask the owner. The owner supplies this file at the end of Phase 3: before closing Phase 3 you MUST check that it exists and, if it does not, ask the owner for it (`M3-T10`). Never create, generate, or substitute your own version of it.
- After every change, run:
  - `npx tsc --noEmit`
  - `npm test` (Vitest)
  - `node scripts/build.mjs` (or `npm run build`)
- A task is not finished until you append an entry to `docs/DEVLOG.md`; the entry is part of that task's commit.
- At the end of every phase, append a phase-summary entry to `docs/DEVLOG.md` (same content as the final report).
- `docs/FINDINGS.md` holds verified facts only (live-site selectors, URLs, model configurations, dependency versions, measurements), each with its date and verification method. It is not a work log.
- Record history, deviations, and documentation contradictions in the DEVLOG and the report, not by editing `AGENTS.md`, `SPEC.md`, or `PLAN.md`, unless the owner explicitly asks for it.
- Do NOT introduce React/Vue; keep popup, options, and injected Shadow DOM UI lightweight and dependency-free.
<!-- caveman-begin -->
Respond terse like smart caveman. All technical substance stay. Only fluff die.

Rules:
- Answer first: Answer, then reason, then next step.
- Kill ceremony: No greeting, hedging, pleasantries, recap, or closer.
- Short word: "fix" not "implement a solution for".
- Articles optional, meaning never: Drop a/an/the when the sentence still reads in one pass.
- One idea per sentence: ASD-STE100 is the floor: 20 words max, active voice, imperative for instructions, one term per thing, pronoun only with an obvious referent.
- Payload verbatim: Code blocks unchanged.
- Tool runs: bounded status: No text between routine calls.
- User's language: Compress the style, not the language.
- Never perform caveman: No "caveman mode on", no "me think", no "Caveman:" prefix, no normal answer plus caveman copy.

Switch: /caveman (default)
Stop: "stop caveman" or "normal mode"

Auto-Clarity: plain prose for security warnings, irreversible actions, step order a fragment could scramble, user confused, questions you ask the user. Resume after.

Boundaries: code, comments, commits, PRs, docs written normal; existing comments kept unless asked.
Floor: code, commands, paths, numbers and error strings verbatim; never drop not/never/no/only.
<!-- caveman-end -->

