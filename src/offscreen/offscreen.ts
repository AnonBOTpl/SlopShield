/**
 * Offscreen document entry (SPEC §2.4, §5, AGENTS constraint 1).
 *
 * Layer 1 (image metadata) runs here, off the service worker. There is no ONNX
 * inference: image and text layer-2 models were removed after the quality
 * benchmark (see `docs/FINDINGS.md`). The document has `chrome.runtime` only.
 */
import { scanImageMetadata } from '../modules/metadata-scanner';
import { isForTarget } from '../shared/messages';
import type { AnalyzeImageMessage } from '../shared/messages';
import type { OffscreenStatus, Verdict } from '../shared/types';
import { fetchImageBytes } from './image-fetcher';

const STATUS: OffscreenStatus = {
  ready: true,
  backend: 'none',
  loadedModels: [],
  downloadState: 'idle',
};

async function analyzeImage(message: AnalyzeImageMessage): Promise<Verdict> {
  if (message.skipMetadata) {
    return { label: 'unknown', score: 0, layer: 1, reason: 'metadata:no-markers' };
  }

  const fetched = await fetchImageBytes(message.url);
  if (!fetched.ok) {
    console.debug('[SlopShield] metadata hit', message.surface, 'fetch:failed');
    return { label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' };
  }

  const verdict = await scanImageMetadata(fetched.bytes);
  console.debug('[SlopShield] metadata hit', message.surface, verdict.label, verdict.reason);
  return verdict;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isForTarget(message, 'offscreen')) return;

  switch (message.type) {
    case 'OFFSCREEN_STATUS':
      sendResponse(STATUS);
      return;
    case 'ANALYZE_IMAGE':
      void analyzeImage(message).then(sendResponse, () => {
        sendResponse({ label: 'unknown', score: 0, layer: 1, reason: 'fetch:failed' } satisfies Verdict);
      });
      return true;
    default:
      return;
  }
});
