/**
 * YouTube adapter (SPEC §3 Layer 0).
 *
 * Matches feed/search cards against the locally cached `AiSList` blocklist
 * (`@handle` set). Only surfaces whose handle links were confirmed live in
 * `M2-T0` are matched: `yt-lockup-view-model` (home, search) and
 * `ytd-video-renderer` (legacy search). Shorts shelves and the watch sidebar
 * expose no `/@` link in the sampled DOM, so they are skipped rather than
 * guessed at.
 */
import type { AddWhitelistMessage } from '../../shared/messages';
import { STORAGE_KEYS, getAisListCache, getSettings, getWhitelist } from '../../shared/storage';
import type { Settings, Verdict } from '../../shared/types';
import { applyOverlay, applyVerdict, cleanUpWithin } from '../ui-wrapper';
import { ViewportQueue } from '../viewport-queue';
import { analyzeImage, isScanableImage, startAdapter } from './shared';

const CARD_SELECTOR = 'yt-lockup-view-model, ytd-video-renderer';
const HANDLE_SELECTOR = 'a[href^="/@"]';
const THUMB_SELECTOR = 'img[src*="ytimg.com"]';
const TARGET_SELECTOR = 'ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model';
const CONTENT_ID_PREFIX = 'content-id-';
const WHITELIST_PREFIX = 'youtube:';
const SHORTS_REEL_SELECTOR = 'ytd-reel-video-renderer';
const SHORTS_ID_PATTERN = /\/shorts\/([^/?#]+)/;
const CHANNEL_CARD_SELECTOR = 'ytd-rich-item-renderer, ytd-grid-video-renderer';
const CHANNEL_TARGET_SELECTOR =
  'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, yt-lockup-view-model';
const CHANNEL_HANDLE_PATTERN = /^\/(@[^/?#]+)/;

const AISLIST_VERDICT = {
  label: 'ai',
  score: 1,
  layer: 0,
  reason: 'aislist:handle',
} as const satisfies Verdict;

let queue: ViewportQueue | null = null;
let handles = new Set<string>();
let whitelist = new Set<string>();
let settings: Settings | null = null;
let starting = false;

function handleFromHref(href: string | null): string | null {
  if (!href) return null;
  const match = /^\/@([^/?#]+)/.exec(href);
  if (!match || !match[1]) return null;
  const raw = match[1];
  try {
    return `@${decodeURIComponent(raw).toLowerCase()}`;
  } catch {
    return `@${raw.toLowerCase()}`;
  }
}

function videoIdOf(card: HTMLElement): string | null {
  const nodes = [card, ...card.querySelectorAll<HTMLElement>('[class*="content-id-"]')];
  for (const node of nodes) {
    for (const className of node.classList) {
      if (className.startsWith(CONTENT_ID_PREFIX)) return className.slice(CONTENT_ID_PREFIX.length);
    }
  }

  const link = card.querySelector<HTMLAnchorElement>('a[href*="/watch?v="]');
  if (link) {
    const id = new URL(link.href, location.href).searchParams.get('v');
    if (id) return id;
  }

  const shortsLink = card.querySelector<HTMLAnchorElement>('a[href*="/shorts/"]');
  const shortsId = shortsLink
    ? SHORTS_ID_PATTERN.exec(shortsLink.getAttribute('href') ?? '')?.[1]
    : undefined;
  return shortsId ?? null;
}

function targetOf(card: HTMLElement): HTMLElement {
  return card.closest<HTMLElement>(TARGET_SELECTOR) ?? card;
}

function requestWhitelist(handle: string): void {
  const message: AddWhitelistMessage = {
    type: 'ADD_WHITELIST',
    target: 'background',
    key: `${WHITELIST_PREFIX}${handle}`,
  };
  void chrome.runtime.sendMessage(message).catch(() => undefined);
}

function consider(card: HTMLElement): void {
  const activeQueue = queue;
  const activeSettings = settings;
  if (!activeQueue || !activeSettings) return;

  const handle = handleFromHref(
    card.querySelector<HTMLAnchorElement>(HANDLE_SELECTOR)?.getAttribute('href') ?? null,
  );
  const videoId = videoIdOf(card);
  if (!videoId) return;

  if (!handle || !handles.has(handle)) {
    if (activeSettings.modules.visionOnnx) considerThumbnail(card, videoId, activeSettings.mode);
    return;
  }

  const key = `${WHITELIST_PREFIX}${videoId}`;
  if (whitelist.has(`${WHITELIST_PREFIX}${handle}`)) {
    activeQueue.markHandled(key);
    return;
  }

  const target = targetOf(card);
  const mode = activeSettings.mode;
  activeQueue.enqueue(key, target, () => {
    applyVerdict(target, AISLIST_VERDICT, { mode, onNotAi: () => requestWhitelist(handle) });
  });
}

function considerThumbnail(card: HTMLElement, videoId: string, mode: Settings['mode']): void {
  const activeQueue = queue;
  if (!activeQueue) return;

  const image = card.querySelector<HTMLImageElement>(THUMB_SELECTOR);
  if (!image || !isScanableImage(image)) return;

  const target = targetOf(card);
  const key = `${WHITELIST_PREFIX}thumb:${videoId}`;
  activeQueue.enqueue(key, target, async () => {
    const verdict = await analyzeImage(image.currentSrc || image.src, 'youtube-thumb', true);
    if (verdict?.label !== 'ai') return;
    applyVerdict(target, verdict, {
      mode,
      onNotAi: () => requestWhitelist(`thumb:${videoId}`),
    });
  });
}

function dispatchNextShort(): void {
  const event = new KeyboardEvent('keydown', {
    key: 'ArrowDown',
    code: 'ArrowDown',
    keyCode: 40,
    which: 40,
    bubbles: true,
    cancelable: true,
  });
  document.dispatchEvent(event);
}

/**
 * Shorts feed reels expose their channel as a `/@handle/shorts` link, so no
 * page-world data or extra request is needed (verified live; see DEVLOG).
 * A reel cannot be hidden without breaking the swipe feed, so the verdict is
 * drawn as an overlay with a "Skip" button.
 */
function considerShort(reel: HTMLElement): void {
  const activeQueue = queue;
  const activeSettings = settings;
  if (!activeQueue || !activeSettings) return;
  if (!location.pathname.startsWith('/shorts/')) return;

  const shortsId = SHORTS_ID_PATTERN.exec(
    reel.querySelector<HTMLAnchorElement>('a[href*="/shorts/"]')?.getAttribute('href') ?? '',
  )?.[1];
  const handle = handleFromHref(
    reel.querySelector<HTMLAnchorElement>(HANDLE_SELECTOR)?.getAttribute('href') ?? null,
  );
  if (!shortsId || !handle || !handles.has(handle)) return;

  const key = `${WHITELIST_PREFIX}short:${shortsId}`;
  if (whitelist.has(`${WHITELIST_PREFIX}${handle}`)) {
    activeQueue.markHandled(key);
    return;
  }

  activeQueue.enqueue(key, reel, () => {
    applyOverlay(reel, AISLIST_VERDICT, {
      onNotAi: () => requestWhitelist(handle),
      onSkip: dispatchNextShort,
    });
  });
}

/**
 * Channel tabs (`/@handle/videos`, `/@handle/shorts`) show no per-card channel
 * link, so the page handle from the URL decides the match instead.
 */
function channelHandleFromPath(): string | null {
  const match = CHANNEL_HANDLE_PATTERN.exec(location.pathname);
  return match?.[1] ? handleFromHref(`/${match[1]}`) : null;
}

function considerChannelCard(card: HTMLElement): void {
  const activeQueue = queue;
  const activeSettings = settings;
  if (!activeQueue || !activeSettings) return;

  const handle = channelHandleFromPath();
  if (!handle || !handles.has(handle)) return;

  const videoId = videoIdOf(card);
  if (!videoId) return;

  const key = `${WHITELIST_PREFIX}${videoId}`;
  if (whitelist.has(`${WHITELIST_PREFIX}${handle}`)) {
    activeQueue.markHandled(key);
    return;
  }

  const target = card.closest<HTMLElement>(CHANNEL_TARGET_SELECTOR) ?? card;
  const mode = activeSettings.mode;
  activeQueue.enqueue(key, target, () => {
    applyVerdict(target, AISLIST_VERDICT, { mode, onNotAi: () => requestWhitelist(handle) });
  });
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches(CARD_SELECTOR)) consider(root);
  for (const card of root.querySelectorAll<HTMLElement>(CARD_SELECTOR)) consider(card);

  if (root instanceof HTMLElement && root.matches(SHORTS_REEL_SELECTOR)) considerShort(root);
  for (const reel of root.querySelectorAll<HTMLElement>(SHORTS_REEL_SELECTOR)) considerShort(reel);

  if (channelHandleFromPath()) {
    if (root instanceof HTMLElement && root.matches(CHANNEL_CARD_SELECTOR)) considerChannelCard(root);
    for (const card of root.querySelectorAll<HTMLElement>(CHANNEL_CARD_SELECTOR)) {
      considerChannelCard(card);
    }
  }
}

function buildHandleSet(next: Iterable<string>): Set<string> {
  const startedAt = performance.now();
  const nextSet = new Set(next);
  console.debug(
    `[SlopShield] youtube: AiSList set built (${nextSet.size}) in ${(performance.now() - startedAt).toFixed(2)} ms`,
  );
  return nextSet;
}

async function start(): Promise<void> {
  if (starting || queue) return;
  starting = true;
  try {
    const current = await getSettings();
    settings = current;
    if (!current.enabled || !current.modules.youtubeAiSList) return;

    const [cache, storedWhitelist] = await Promise.all([getAisListCache(), getWhitelist()]);
    if (!cache || cache.count === 0) return;

    handles = buildHandleSet(cache.handles);
    whitelist = new Set(storedWhitelist.keys);
    queue = new ViewportQueue({
      mutationRoot: document.body,
      onAddedNodes: (added) => {
        // Re-check ancestors too: YouTube hydrates cards and reels in several
        // passes, so the handle link often arrives after the container.
        for (const node of added) {
          scan(node);
          const reel = node.closest<HTMLElement>(SHORTS_REEL_SELECTOR);
          if (reel) considerShort(reel);
          const card = node.closest<HTMLElement>(CARD_SELECTOR);
          if (card) consider(card);
          const channelCard = node.closest<HTMLElement>(CHANNEL_CARD_SELECTOR);
          if (channelCard) considerChannelCard(channelCard);
        }
      },
    });
    scan(document);
  } finally {
    starting = false;
  }
}

function stop(): void {
  queue?.destroy();
  queue = null;
  cleanUpWithin(document);
}

async function reloadHandles(): Promise<void> {
  const cache = await getAisListCache();
  if (!cache) return;
  handles = buildHandleSet(cache.handles);
  if (queue) scan(document);
}

async function reloadWhitelist(): Promise<void> {
  const stored = await getWhitelist();
  whitelist = new Set(stored.keys);
}

async function applySettings(): Promise<void> {
  const next = await getSettings();
  settings = next;
  if (!next.enabled || !next.modules.youtubeAiSList) {
    stop();
    return;
  }
  if (!queue) await start();
}

document.addEventListener('yt-navigate-finish', () => {
  if (queue) scan(document);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.aislistCache]) void reloadHandles();
  if (changes[STORAGE_KEYS.whitelist]) void reloadWhitelist();
  if (changes[STORAGE_KEYS.settings]) void applySettings();
});

startAdapter('youtube');
void start();
