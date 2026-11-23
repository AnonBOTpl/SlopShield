# FINDINGS — SlopShield

Verification outputs required by `docs/PLAN.md`. Live-site sections (`M2-T0`, `M3-T0`, `M3-T8`, `M4-T0`) are filled when those tasks run; nothing below is a live-site claim.

## Dependency versions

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
