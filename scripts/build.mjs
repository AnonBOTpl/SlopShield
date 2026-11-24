#!/usr/bin/env node
/**
 * Multi-pass build for the SlopShield MV3 extension.
 *
 * 1. Clear `dist/` and copy `public/` (manifest, `_locales/`, `wasm/`).
 * 2. Build `popup.html`, `options.html`, `offscreen.html` as standard Vite HTML
 *    entries. Each page is its own Vite root so its HTML lands at the extension
 *    root (`dist/popup.html`), which the manifest requires.
 * 3. Build one self-contained IIFE bundle per platform content script
 *    (`dist/content/<site>.js`).
 * 4. Build `src/background/background.ts` as an ES module (`dist/background.js`).
 *
 * Content scripts must be self-contained because Chrome runs them in an
 * isolated world without a module loader; the service worker is declared as a
 * module in the manifest.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, loadConfigFromFile } from 'vite';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(projectRoot, 'dist');
const CONTENT_SITES = ['youtube', 'google', 'x', 'reddit', 'facebook', 'linkedin'];
const PAGES = ['popup', 'options', 'offscreen'];

const loaded = await loadConfigFromFile(
  { command: 'build', mode: 'production' },
  path.join(projectRoot, 'vite.config.ts'),
  projectRoot,
  'warn',
);

if (!loaded) {
  throw new Error('Failed to load vite.config.ts');
}

const baseConfig = loaded.config;
const sharedBuild = {
  target: baseConfig.build?.target,
  sourcemap: false,
};

async function cleanDistAndCopyPublic() {
  await fs.rm(distDir, { recursive: true, force: true });
  await fs.cp(path.join(projectRoot, 'public'), distDir, { recursive: true });
}

const ORT_DIST = path.join(projectRoot, 'node_modules', 'onnxruntime-web', 'dist');
const ORT_RUNTIME_FILES = [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
  // Transformers.js picks these variants depending on backend/Safari support.
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
  'ort-wasm-simd-threaded.jspi.mjs',
  'ort-wasm-simd-threaded.jspi.wasm',
];

/** Copy the local ORT runtime (WASM + WebGPU JSEP) so nothing loads from a CDN. */
async function copyOrtRuntime() {
  const wasmDir = path.join(distDir, 'wasm');
  await fs.mkdir(wasmDir, { recursive: true });
  for (const file of ORT_RUNTIME_FILES) {
    await fs.copyFile(path.join(ORT_DIST, file), path.join(wasmDir, file));
  }
}

async function buildPage(page) {
  const pageRoot = path.join(projectRoot, 'src', page);

  await build({
    ...baseConfig,
    configFile: false,
    root: pageRoot,
    publicDir: false,
    logLevel: 'warn',
    build: {
      ...sharedBuild,
      outDir: distDir,
      emptyOutDir: false,
      rollupOptions: { input: path.join(pageRoot, `${page}.html`) },
    },
  });
}

async function buildContentScripts() {
  for (const site of CONTENT_SITES) {
    await build({
      ...baseConfig,
      configFile: false,
      root: projectRoot,
      publicDir: false,
      logLevel: 'warn',
      build: {
        ...sharedBuild,
        outDir: path.join(distDir, 'content'),
        emptyOutDir: false,
        lib: {
          entry: path.join(projectRoot, 'src', 'content', 'adapters', `${site}.ts`),
          formats: ['iife'],
          name: `SlopShieldContent_${site.replace(/[^a-z0-9]/gi, '_')}`,
          fileName: () => `${site}.js`,
        },
      },
    });
  }
}

async function buildBackground() {
  await build({
    ...baseConfig,
    configFile: false,
    root: projectRoot,
    publicDir: false,
    logLevel: 'warn',
    build: {
      ...sharedBuild,
      outDir: distDir,
      emptyOutDir: false,
      lib: {
        entry: path.join(projectRoot, 'src', 'background', 'background.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
    },
  });
}

await cleanDistAndCopyPublic();
await copyOrtRuntime();
for (const page of PAGES) {
  await buildPage(page);
}
await buildContentScripts();
await buildBackground();

console.log('SlopShield build complete: dist/');
