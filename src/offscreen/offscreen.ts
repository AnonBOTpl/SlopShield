/**
 * Offscreen document entry (SPEC §5, AGENTS constraint 1).
 *
 * Phase 3 runs Layer 1 only: image bytes are fetched here, parsed by
 * `metadata-scanner`, and returned as a Verdict. No ONNX or Transformers.js
 * import exists yet. The offscreen document has `chrome.runtime` only.
 */
import { scanImageMetadata } from '../modules/metadata-scanner';
import { isForTarget } from '../shared/messages';
import type { AnalyzeImageMessage, DownloadModelsResponse } from '../shared/messages';
import type { OffscreenStatus, Verdict } from '../shared/types';
import { clearImageCaches, fetchImageBytes } from './image-fetcher';
import { configureOnnxRuntime } from './ort-env';

configureOnnxRuntime();

const IDLE_STATUS: OffscreenStatus = {
  ready: true,
  backend: 'none',
  loadedModels: [],
  downloadState: 'idle',
};

const LAYER2_UNAVAILABLE: Verdict = {
  label: 'unknown',
  score: 0,
  layer: 2,
  reason: 'onnx:models-missing',
};

async function analyzeImage(message: AnalyzeImageMessage): Promise<Verdict> {
  const fetched = await fetchImageBytes(message.url);
  if (!fetched.ok) {
    console.debug('[SlopShield] metadata hit', message.surface, 'fetch:failed');
    return { label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' };
  }
  if (message.skipMetadata) return { label: 'unknown', score: 0, layer: 1, reason: 'metadata:no-markers' };

  const verdict = await scanImageMetadata(fetched.bytes);
  console.debug('[SlopShield] metadata hit', message.surface, verdict.label, verdict.reason);
  return verdict;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isForTarget(message, 'offscreen')) return;

  switch (message.type) {
    case 'OFFSCREEN_STATUS':
      sendResponse(IDLE_STATUS);
      return;
    case 'ANALYZE_IMAGE':
      void analyzeImage(message).then(sendResponse, () => {
        sendResponse({ label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' } satisfies Verdict);
      });
      return true;
    case 'ANALYZE_TEXT':
      // Layer 2 only; the model runtime arrives in Phase 4.
      sendResponse(LAYER2_UNAVAILABLE);
      return;
    case 'DOWNLOAD_MODELS':
      sendResponse({ ok: false, error: 'phase-4' } satisfies DownloadModelsResponse);
      return;
    case 'CLEAR_MODEL_CACHE':
      clearImageCaches();
      sendResponse({ ok: true });
      return;
    default:
      return;
  }
});
