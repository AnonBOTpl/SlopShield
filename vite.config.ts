import { defineConfig } from 'vitest/config';

/**
 * Shared Vite settings. `scripts/build.mjs` loads this config and runs three
 * passes with it: one per HTML page (each page is its own Vite root so the HTML
 * lands at the extension root), one per content script (IIFE), and one for the
 * service worker (ES module).
 */
export default defineConfig({
  publicDir: 'public',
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
