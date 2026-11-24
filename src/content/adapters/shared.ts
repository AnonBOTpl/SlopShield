/**
 * Shared content-adapter utilities (SPEC §2.3, §2.4, §4).
 *
 * Text runs the Layer 1 funnel locally; images go through `ANALYZE_IMAGE` to
 * the background router. Nothing here touches storage directly except reads.
 */
import { detectLanguage } from '../../modules/language-detect';
import { scoreTextHeuristics } from '../../modules/text-heuristics';
import { getSettings, getWhitelist } from '../../shared/storage';
import type {
  AddWhitelistMessage,
  AnalyzeImageMessage,
  AnalyzeTextMessage,
  IncrementStatsMessage,
} from '../../shared/messages';
import type { Settings, Surface, Verdict } from '../../shared/types';
import { cleanUpWithin } from '../ui-wrapper';

export type AdapterPlatform = 'youtube' | 'google' | 'x' | 'reddit' | 'facebook' | 'linkedin';

export type AdapterContext = {
  settings: Settings;
  whitelist: Set<string>;
};

type SlopShieldScope = typeof globalThis & {
  __slopshieldAdapters?: Set<string>;
};

export function startAdapter(platform: AdapterPlatform): void {
  const scope = globalThis as SlopShieldScope;
  (scope.__slopshieldAdapters ??= new Set<string>()).add(platform);
}

export async function loadContext(): Promise<AdapterContext> {
  const [settings, whitelist] = await Promise.all([getSettings(), getWhitelist()]);
  return { settings, whitelist: new Set(whitelist.keys) };
}

/** SPEC §2.3 text funnel, Layer 1 only (Layer 2 lands in Phase 4). */
export function evaluateText(
  text: string,
  settings: Settings,
  langHint?: 'pl' | 'en',
): Verdict {
  if (!settings.modules.textHeuristics && !settings.modules.textOnnx) {
    return { label: 'unknown', score: 0, layer: 1, reason: 'text:modules-off' };
  }

  if (!settings.modules.textHeuristics) {
    return { label: 'unknown', score: 0, layer: 1, reason: 'text:not-eligible' };
  }

  const lang = langHint ?? detectLanguage(text);
  const result = scoreTextHeuristics(text, lang);

  if (result.score < 0.45) {
    return { label: 'human', score: result.score, layer: 1, reason: 'heuristic:below-floor' };
  }

  if (result.score >= Math.max(settings.threshold, 0.85)) {
    return { label: 'ai', score: result.score, layer: 1, reason: result.reason };
  }

  return {
    label: result.score >= settings.threshold ? 'ai' : 'human',
    score: result.score,
    layer: 1,
    reason: result.reason,
  };
}

/** SPEC §2.3: Layer 1 verdict plus whether step 4a should ask Layer 2. */
export type TextPlan = {
  verdict: Verdict;
  text: string;
  tryOnnx: boolean;
};

export function planText(text: string, settings: Settings, langHint?: 'pl' | 'en'): TextPlan {
  const verdict = evaluateText(text, settings, langHint);
  const language = langHint ?? detectLanguage(text);
  const ceiling = Math.max(settings.threshold, 0.85);
  const tryOnnx =
    settings.modules.textOnnx &&
    language === 'en' &&
    text.length >= 120 &&
    verdict.label !== 'ai' &&
    verdict.score >= 0.45 &&
    verdict.score < ceiling;

  return { verdict, text, tryOnnx };
}

async function analyzeTextOnnx(text: string): Promise<Verdict | null> {
  const message: AnalyzeTextMessage = {
    type: 'ANALYZE_TEXT',
    target: 'background',
    id: `text:${text.length}:${text.slice(0, 32)}`,
    text,
  };

  try {
    return (await chrome.runtime.sendMessage(message)) as Verdict;
  } catch {
    return null;
  }
}

/** Resolves a plan: Layer 2 when eligible, otherwise the Layer 1 verdict (4b). */
export async function resolveTextPlan(plan: TextPlan): Promise<Verdict> {
  if (!plan.tryOnnx) return plan.verdict;
  const layer2 = await analyzeTextOnnx(plan.text);
  if (!layer2 || layer2.label === 'unknown') return plan.verdict;
  return layer2;
}

/** SPEC §2.4 step 1: skip icons, avatars and SVG. */
export function isScanableImage(img: HTMLImageElement): boolean {
  const url = img.currentSrc || img.src;
  if (!url || url.startsWith('data:image/svg')) return false;
  const rect = img.getBoundingClientRect();
  return rect.width >= 120 && rect.height >= 120;
}

export async function analyzeImage(
  url: string,
  surface: Surface,
  skipMetadata: boolean,
): Promise<Verdict | null> {
  const message: AnalyzeImageMessage = {
    type: 'ANALYZE_IMAGE',
    target: 'background',
    id: `${surface}:${url}`,
    url,
    surface,
    skipMetadata,
  };

  try {
    return (await chrome.runtime.sendMessage(message)) as Verdict;
  } catch {
    return null;
  }
}

export async function sha1Hex(value: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(value));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return value;
  }
}

export function requestWhitelist(key: string): void {
  const message: AddWhitelistMessage = { type: 'ADD_WHITELIST', target: 'background', key };
  void chrome.runtime.sendMessage(message).catch(() => undefined);
}

export function reportBlocked(module: string): void {
  const message: IncrementStatsMessage = {
    type: 'INCREMENT_STATS',
    target: 'background',
    module,
  };
  void chrome.runtime.sendMessage(message).catch(() => undefined);
}

/** Recycling hook: drop stale bars when a virtualized node is reused. */
export function cleanUpRecycled(root: ParentNode): void {
  cleanUpWithin(root);
}
