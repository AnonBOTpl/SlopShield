/**
 * ONNX runtime configuration for the offscreen document (SPEC §2.4, AGENTS 2-3).
 *
 * Both ORT and Transformers.js must resolve WASM/WebGPU binaries from
 * `chrome-extension://<id>/wasm/`; nothing may come from a CDN. Single-thread
 * WASM is forced because the extension does not ship COOP/COEP headers.
 */
import { env } from '@huggingface/transformers';
import * as ort from 'onnxruntime-web';

let configured = false;

export function configureOnnxRuntime(): void {
  if (configured) return;
  configured = true;

  const wasmPath = chrome.runtime.getURL('wasm/');

  ort.env.wasm.wasmPaths = wasmPath;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;

  const transformerWasm = env.backends.onnx.wasm;
  if (transformerWasm) {
    transformerWasm.wasmPaths = wasmPath;
    transformerWasm.numThreads = 1;
  }

  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.useBrowserCache = true;
  env.useWasmCache = false;
}
