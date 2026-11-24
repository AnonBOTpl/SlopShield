import { defineConfig } from 'vitest/config';

/**
 * Shared Vite settings. `scripts/build.mjs` loads this config and runs three
 * passes with it: one per HTML page (each page is its own Vite root so the HTML
 * lands at the extension root), one per content script (IIFE), and one for the
 * service worker (ES module).
 */
export default defineConfig({
  publicDir: 'public',
  resolve: {
    // Single ORT build with WebGPU + WASM; runtime files are copied to dist/wasm.
    alias: [{ find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/all' }],
    // Pick the extern-WASM build so binaries load from dist/wasm, not a CDN.
    conditions: ['onnxruntime-web-use-extern-wasm'],
  },
  base: '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome120',
    sourcemap: false,
    modulePreload: { polyfill: false },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
