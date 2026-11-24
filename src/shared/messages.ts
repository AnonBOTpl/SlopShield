/**
 * Typed runtime message contracts (SPEC §5).
 *
 * Every message carries `target`. Extension pages all receive
 * `runtime.sendMessage` broadcasts, so each listener must ignore messages whose
 * `target` is not its own.
 */
import type { OffscreenStatus, Surface, Verdict } from './types';

export type MessageTarget = 'background' | 'offscreen';

export type AnalyzeImageMessage = {
  type: 'ANALYZE_IMAGE';
  target: MessageTarget;
  id: string;
  url: string;
  surface: Surface;
  skipMetadata?: boolean;
  /** Injected by background from settings; offscreen has no storage access. */
  visionOnnx?: boolean;
  threshold?: number;
};

export type AnalyzeTextMessage = {
  type: 'ANALYZE_TEXT';
  target: MessageTarget;
  id: string;
  text: string;
  langHint?: 'pl' | 'en';
  /** Injected by background from settings; offscreen has no storage access. */
  textOnnx?: boolean;
  threshold?: number;
};

export type OffscreenStatusMessage = {
  type: 'OFFSCREEN_STATUS';
  target: MessageTarget;
};

export type DownloadModelsMessage = {
  type: 'DOWNLOAD_MODELS';
  target: MessageTarget;
  targets: ('vision' | 'text')[];
};

export type ClearModelCacheMessage = {
  type: 'CLEAR_MODEL_CACHE';
  target: MessageTarget;
};

export type ForceRefreshAisListMessage = {
  type: 'FORCE_REFRESH_AISLIST';
  target: 'background';
};

export type AddWhitelistMessage = {
  type: 'ADD_WHITELIST';
  target: 'background';
  key: string;
};

export type IncrementStatsMessage = {
  type: 'INCREMENT_STATS';
  target: 'background';
  module: string;
  count?: number;
};

export type RuntimeMessage =
  | AnalyzeImageMessage
  | AnalyzeTextMessage
  | OffscreenStatusMessage
  | DownloadModelsMessage
  | ClearModelCacheMessage
  | ForceRefreshAisListMessage
  | AddWhitelistMessage
  | IncrementStatsMessage;

/** Messages `background.ts` forwards to the offscreen document. */
export type OffscreenBoundMessage =
  | AnalyzeImageMessage
  | AnalyzeTextMessage
  | OffscreenStatusMessage
  | DownloadModelsMessage
  | ClearModelCacheMessage;

export type OkResponse = { ok: boolean };
export type ForceRefreshAisListResponse = { ok: boolean; count?: number; error?: string };
export type DownloadModelsResponse = { ok: boolean; error?: string };

export type MessageResponse =
  | Verdict
  | OffscreenStatus
  | OkResponse
  | ForceRefreshAisListResponse
  | DownloadModelsResponse;

/**
 * True only when `message` is an object addressed to `target`. Listeners use
 * this to ignore broadcasts meant for another context.
 */
export function isForTarget(message: unknown, target: MessageTarget): message is RuntimeMessage {
  return (
    typeof message === 'object' &&
    message !== null &&
    (message as { target?: unknown }).target === target
  );
}
