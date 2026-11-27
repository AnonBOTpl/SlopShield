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
};

export type OffscreenStatusMessage = {
  type: 'OFFSCREEN_STATUS';
  target: MessageTarget;
};

export type ForceRefreshAisListMessage = {
  type: 'FORCE_REFRESH_AISLIST';
  target: 'background';
};

export type ForceRefreshXSlopMessage = {
  type: 'FORCE_REFRESH_XSLOP';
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
  /** `blocked` (default) counts collapsed items, `scanned` counts evaluated ones. */
  kind?: 'blocked' | 'scanned';
};

export type AddManualBlockMessage = {
  type: 'ADD_MANUAL_BLOCK';
  target: 'background';
  key: string;
};

export type RemoveManualBlockMessage = {
  type: 'REMOVE_MANUAL_BLOCK';
  target: 'background';
  key: string;
};

export type RemoveWhitelistMessage = {
  type: 'REMOVE_WHITELIST';
  target: 'background';
  key: string;
};

export type ResetStatsMessage = {
  type: 'RESET_STATS';
  target: 'background';
};

/** Merge previously exported whitelist and manual-block keys (background-only write). */
export type ImportDataMessage = {
  type: 'IMPORT_DATA';
  target: 'background';
  whitelist: string[];
  manualBlocklist: string[];
};

export type RuntimeMessage =
  | AnalyzeImageMessage
  | OffscreenStatusMessage
  | ForceRefreshAisListMessage
  | ForceRefreshXSlopMessage
  | AddWhitelistMessage
  | RemoveWhitelistMessage
  | AddManualBlockMessage
  | RemoveManualBlockMessage
  | IncrementStatsMessage
  | ResetStatsMessage
  | ImportDataMessage;

/** Messages `background.ts` forwards to the offscreen document. */
export type OffscreenBoundMessage =
  | AnalyzeImageMessage
  | OffscreenStatusMessage;

export type OkResponse = { ok: boolean };
export type ForceRefreshAisListResponse = { ok: boolean; count?: number; error?: string };
export type ForceRefreshXSlopResponse = { ok: boolean; count?: number; error?: string };
export type ImportDataResponse = {
  ok: boolean;
  addedWhitelist: number;
  addedManualBlocklist: number;
  error?: string;
};
export type MessageResponse =
  | Verdict
  | OffscreenStatus
  | OkResponse
  | ForceRefreshAisListResponse
  | ForceRefreshXSlopResponse
  | ImportDataResponse;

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
