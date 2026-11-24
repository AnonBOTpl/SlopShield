/**
 * Offscreen document entry (SPEC §2.4, §5, AGENTS constraint 1).
 *
 * Layer 1 (metadata) always runs here; Layer 2 (ONNX vision) runs only when the
 * background marks the request with `visionOnnx` from settings. The offscreen
 * document has `chrome.runtime` only (no `chrome.storage`).
 */
import { scanImageMetadata } from '../modules/metadata-scanner';
import { isForTarget } from '../shared/messages';
import type {
  AnalyzeImageMessage,
  DownloadModelsResponse,
  DownloadModelsMessage,
} from '../shared/messages';
import type { OffscreenStatus, Verdict } from '../shared/types';
import { clearImageCaches, fetchImageBytes } from './image-fetcher';
import { configureOnnxRuntime } from './ort-env';
import {
  analyzeText,
  clearTextCache,
  downloadTextModel,
  getTextStatus,
} from './text';
import {
  analyzeVision,
  clearVisionCache,
  downloadVisionModel,
  getVisionStatus,
} from './vision';

configureOnnxRuntime();

const LAYER2_UNAVAILABLE: Verdict = {
  label: 'unknown',
  score: 0,
  layer: 2,
  reason: 'onnx:models-missing',
};

function currentStatus(): OffscreenStatus {
  const vision = getVisionStatus();
  const text = getTextStatus();
  const states = [vision.state, text.state];
  const downloadState = states.includes('downloading')
    ? 'downloading'
    : states.includes('error')
      ? 'error'
      : states.includes('ready')
        ? 'ready'
        : 'idle';
  const loadedModels: string[] = [];
  if (vision.loaded) loadedModels.push('vision');
  if (text.loaded) loadedModels.push('text');

  return {
    ready: true,
    backend: vision.backend ?? text.backend ?? 'none',
    loadedModels,
    downloadState,
    progress: text.state === 'downloading' ? text.progress : vision.progress,
    error: vision.error ?? text.error,
  };
}

async function analyzeImage(message: AnalyzeImageMessage): Promise<Verdict> {
  const fetched = await fetchImageBytes(message.url);
  if (!fetched.ok) {
    console.debug('[SlopShield] metadata hit', message.surface, 'fetch:failed');
    return { label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' };
  }

  let verdict: Verdict = { label: 'unknown', score: 0, layer: 1, reason: 'metadata:no-markers' };

  if (!message.skipMetadata) {
    verdict = await scanImageMetadata(fetched.bytes);
    console.debug('[SlopShield] metadata hit', message.surface, verdict.label, verdict.reason);
    if (verdict.label !== 'unknown') return verdict;
  }

  if (message.visionOnnx) {
    return analyzeVision(fetched.bytes, message.threshold ?? 0.8);
  }

  return verdict;
}

async function handleDownloadModels(message: DownloadModelsMessage): Promise<DownloadModelsResponse> {
  try {
    if (message.targets.includes('vision')) await downloadVisionModel();
    if (message.targets.includes('text')) await downloadTextModel();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'download-failed' };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isForTarget(message, 'offscreen')) return;

  switch (message.type) {
    case 'OFFSCREEN_STATUS':
      sendResponse(currentStatus());
      return;
    case 'ANALYZE_IMAGE':
      void analyzeImage(message).then(sendResponse, () => {
        sendResponse({ label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' } satisfies Verdict);
      });
      return true;
    case 'ANALYZE_TEXT':
      if (!message.textOnnx) {
        sendResponse({ ...LAYER2_UNAVAILABLE, reason: 'text:disabled' } satisfies Verdict);
        return;
      }
      void analyzeText(message.text, message.threshold ?? 0.8).then(sendResponse, () => {
        sendResponse(LAYER2_UNAVAILABLE);
      });
      return true;
    case 'DOWNLOAD_MODELS':
      void handleDownloadModels(message).then(sendResponse);
      return true;
    case 'CLEAR_MODEL_CACHE':
      void (async () => {
        clearImageCaches();
        await Promise.all([clearVisionCache(), clearTextCache()]);
        sendResponse({ ok: true });
      })();
      return true;
    default:
      return;
  }
});
