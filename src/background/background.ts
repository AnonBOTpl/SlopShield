/**
 * SlopShield MV3 service worker.
 *
 * No AI code may run here (AGENTS constraint 1). Phase 1 only installs the
 * target-based listener so broadcasts addressed to the offscreen document are
 * ignored; the full router lands in M3-T4.
 */
import { isForTarget } from '../shared/messages';

// TODO(phase-2): AiSList fetch + 24h chrome.alarms sync with backoff (M2-T1).
// TODO(phase-3): offscreen document lifecycle (reasons: ['WORKERS'], 5-minute idle
//                close) and message forwarding to the offscreen document (M3-T4).
// TODO(phase-4): forward ANALYZE_IMAGE / ANALYZE_TEXT to the offscreen document.

chrome.runtime.onMessage.addListener((message: unknown) => {
  if (!isForTarget(message, 'background')) return;

  // TODO(phase-3): handle ADD_WHITELIST / INCREMENT_STATS / FORCE_REFRESH_AISLIST.
  console.debug('[SlopShield] unhandled background message', message.type);
});
