# DEVLOG — SlopShield

Chronological, append-only work log. New entries go at the end; existing entries are never rewritten. Verified facts belong in `docs/FINDINGS.md`, not here.

## 2026-11-23 | Phase 1 (M1-T1 … M1-T5) | commity: a3b3916, b761c99, b6e207f, 6d6186d, d7e638b, 2e1b22e, d4b886c

**Zrobiono:** Scaffolded the MV3 extension: pinned dependencies, multi-pass Vite build (`scripts/build.mjs`), manifest with CSP and 13 host permissions, PL/EN locales, service worker stub, offscreen/options pages, shared types/messages/storage helpers, adjacent Shadow DOM collapse bar, viewport queue (max 2 concurrent), localized popup with persisted master toggle. `npx tsc --noEmit` exit 0, `npm test` 6/6, `npm run build` exit 0. Acceptance criteria "unpacked `dist/` loads without errors" and "popup PL/EN + toggle survives restart" were verified manually by the owner: **PASS**.

**Decyzje i powód:** Pinned `onnxruntime-web` to `1.31.0-dev.20260914-8d85527a0` (the version `@huggingface/transformers@4.3.2` depends on) instead of npm `latest` (`1.31.1`), plus an `overrides` entry, to keep one deduplicated ORT copy for Phase 4. Content script paths follow `PLAN.md` M1-T1 (`content/<site>.js`). Each HTML page builds from its own Vite root because Vite 8 / Rolldown rejects mutating the `bundle` object in `generateBundle`. Content-script and background stubs contain real minimal code (isolated-world `globalThis.__slopshieldAdapters` marker; `isForTarget`-guarded listener) because an empty stub minifies to a 0-byte bundle. `hide` mode hides the target without a bar, since `SPEC.md` defines the bar only for `collapse`. No `web_accessible_resources` yet: nothing needs to be reachable from web pages in Phase 1.

**Odstępstwa od dokumentacji:** Manifest and build use `content/<site>.js` while `SPEC.md` §1 named `youtube.js` etc.; SPEC §1 was corrected in this session. HTML entries are per-page Vite roots instead of a single build with a rename plugin (Rolldown limitation). `AGENTS.md` gained a `## Communication` section at the owner's request. Files owned by later phases (`README.md`, `tests/fixtures/*`, `holdout.test.ts`, ONNX code) were not created.

**Problemy / pytania otwarte:** Automated unpacked-load verification was impossible: branded Chrome `157.0.8103.79` ignores `--load-extension`, and Chrome for Testing is not installed. `dist/wasm/` holds only `.gitkeep` until `M4-T1`. `npm install` blocked postinstall scripts for `onnxruntime-node@1.30.0` and `protobufjs`; neither is bundled. `SPEC.md` §5 left `OFFSCREEN_STATUS` handling ambiguous when no offscreen document exists; clarified in this session (background answers `{ ready: false, backend: 'none', loadedModels: [], downloadState: 'idle' }` without creating the document). Open question for the owner: none.

**Następny krok:** Start Phase 2 with `M2-T0` verification of the `AiSList` source and live YouTube/Google DOM.
