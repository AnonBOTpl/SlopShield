/**
 * Offscreen document entry. All ONNX / Transformers.js inference runs here,
 * never in the MV3 service worker (AGENTS constraint 1).
 *
 * The offscreen document has `chrome.runtime` only: no `chrome.storage`.
 */
// TODO(phase-3): target-based message router, idle coordinator, OFFSCREEN_STATUS
//                with `backend: 'none'` (M3-T4).
// TODO(phase-4): vision/text ONNX inference with local wasm paths (M4-T2, M4-T3).
export {};
