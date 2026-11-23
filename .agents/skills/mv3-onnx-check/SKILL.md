---
name: mv3-onnx-check
description: Verify Chrome MV3 extension build, CSP safety, single ORT bundling, local WASM config, and runtime DevTools network compliance
---

# MV3 + ONNX Verification Checklist

Run these checks whenever modifying `public/manifest.json`, `scripts/build.mjs`, `vite.config.ts`, `src/background/`, or `src/offscreen/`:

## 1. Static Build & Type Checks
1. Run `npx tsc --noEmit`, `npm test`, and `npm run build`.
2. Inspect `dist/manifest.json`:
   - Confirm `permissions` includes `"offscreen"`, `"storage"`, `"unlimitedStorage"`, and `"alarms"`.
   - Confirm `host_permissions` matches the documented hosts in `docs/SPEC.md` (GitHub raw scoped to the `Override92/AiSList` path, Hugging Face + LFS domains, and platform image CDNs).
   - Confirm `"content_security_policy.extension_pages"` contains `"script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"`.
   - Confirm content scripts are built as self-contained IIFE bundles (`dist/content/*.js`) while `dist/background.js` is an ES module.

## 2. Dependency & Runtime Isolation Checks
3. Run `npm ls onnxruntime-web` and verify only **one** deduplicated version is installed.
4. Confirm neither `@huggingface/transformers` nor `onnxruntime-web` is imported anywhere in `src/background/` or `src/content/`.
5. Inspect `src/offscreen/` to verify:
   - BOTH `ort.env.wasm.wasmPaths` and `env.backends.onnx.wasm.wasmPaths` are set to `chrome.runtime.getURL('wasm/')`.
   - `numThreads = 1` is forced on both `ort.env.wasm` and `env.backends.onnx.wasm`.
   - `dist/wasm/` contains the local `.wasm` and `.mjs` files (including `.jsep` WebGPU variants).
   - Every WebGPU session/pipeline initialization catches errors and falls back to `wasm`.
   - No `<script src="https://...">` tags exist in `dist/*.html`.
6. Confirm every runtime message type in `src/shared/messages.ts` carries a `target`, and both `background.ts` and `offscreen.ts` listeners ignore messages not addressed to them.
7. Confirm no `chrome.storage.*` call exists in `src/offscreen/` (only `chrome.runtime` is available there) and that content scripts never write `whitelist`/`stats` directly.

## 3. Runtime Network & DevTools Verification (Do NOT use naive `grep https` on JS bundles)
8. Load `dist/` unpacked in `chrome://extensions`, open the `offscreen.html` DevTools inspector + Popup inspector, enable ONNX modules, and trigger both image and text inference on test pages.
9. Check **DevTools → Network** across tab + offscreen inspectors:
   - Confirm **zero** requests go to `cdn.jsdelivr.net`, `unpkg.com`, or any external script/WASM CDN.
   - Confirm outbound requests target ONLY expected hosts (`raw.githubusercontent.com`, Hugging Face / verified LFS hosts, and platform image CDNs declared in `host_permissions`).