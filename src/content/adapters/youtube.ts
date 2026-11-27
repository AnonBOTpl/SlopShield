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
import { youtubeChannelKey, youtubeVideoKey } from '../../modules/youtube-keys';
import type { AddWhitelistMessage } from '../../shared/messages';
import {
  STORAGE_KEYS,
  getAisListCache,
  getManualBlocklist,
  getSettings,
  getWhitelist,
} from '../../shared/storage';
import type { Settings, Verdict } from '../../shared/types';
import { applyOverlay, applyVerdict, cleanUpWithin } from '../ui-wrapper';
import { ViewportQueue } from '../viewport-queue';
import { ensureFlagButton, teardownFlagButton } from '../youtube-flag';
import type { FlagHandlers } from '../youtube-flag';
import {
  manualBlockVerdict,
  reportBlocked,
  reportScanned,
  requestManualBlock,
  startAdapter,
} from './shared';

const CARD_SELECTOR = 'yt-lockup-view-model, ytd-video-renderer';
const HANDLE_SELECTOR = 'a[href^="/@"]';
const TARGET_SELECTOR = 'ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model';
const CONTENT_ID_PREFIX = 'content-id-';
const WHITELIST_PREFIX = 'youtube:';
const SHORTS_REEL_SELECTOR = 'ytd-reel-video-renderer';
const SHORTS_ID_PATTERN = /\/shorts\/([^/?#]+)/;
const CHANNEL_CARD_SELECTOR = 'ytd-rich-item-renderer, ytd-grid-video-renderer';
const CHANNEL_TARGET_SELECTOR =
  'ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, yt-lockup-view-model';
const CHANNEL_HANDLE_PATTERN = /^\/(@[^/?#]+)/;
const WATCH_OWNER_SELECTOR = '#owner a[href^="/@"]';
const WATCH_PLAYER_SELECTOR = '#player';
const WATCH_METADATA_SELECTOR = 'ytd-watch-metadata';
const WATCH_NOTICE_TAG = 'slopshield-watch-notice';

const AISLIST_VERDICT = {
  label: 'ai',
  score: 1,
  layer: 0,
  reason: 'aislist:handle',
} as const satisfies Verdict;

let queue: ViewportQueue | null = null;
let handles = new Set<string>();
let whitelist = new Set<string>();
let manualBlocks = new Set<string>();
let settings: Settings | null = null;
let starting = false;
const scannedKeys = new Set<string>();
const manualCounted = new Set<string>();
let noticeHost: HTMLElement | null = null;
let revealedVideoId: string | null = null;
let playerDisplay = '';
let metadataDisplay = '';

const MANUAL_VERDICT = manualBlockVerdict();

/** Counts a card the adapter actually looked at, before list and whitelist filters. */
function reportScan(key: string): void {
  if (scannedKeys.has(key)) return;
  scannedKeys.add(key);
  reportScanned('youtube');
}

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

/** Returns the matching manual key, video first so a single-video mark is narrower. */
function manualMatch(videoId: string | null, handle: string | null): string | null {
  if (videoId) {
    const videoKey = youtubeVideoKey(videoId);
    if (manualBlocks.has(videoKey)) return videoKey;
  }
  if (handle) {
    const channelKey = youtubeChannelKey(handle);
    if (manualBlocks.has(channelKey)) return channelKey;
  }
  return null;
}

function countManualBlock(key: string): void {
  if (manualCounted.has(key)) return;
  manualCounted.add(key);
  reportBlocked('youtube');
}

/** Manual marks remove the item outright; only the options page can undo them. */
function hideTarget(target: HTMLElement): void {
  if (target.style.display === 'none') return;
  target.style.display = 'none';
}

function watchVideoId(): string | null {
  return new URLSearchParams(location.search).get('v');
}

function currentWatchHandle(): string | null {
  return handleFromHref(
    document.querySelector<HTMLAnchorElement>(WATCH_OWNER_SELECTOR)?.getAttribute('href') ?? null,
  );
}

function revealWatchPage(): void {
  const player = document.querySelector<HTMLElement>(WATCH_PLAYER_SELECTOR);
  const metadata = document.querySelector<HTMLElement>(WATCH_METADATA_SELECTOR);
  if (player) player.style.display = playerDisplay;
  if (metadata) metadata.style.display = metadataDisplay;
  noticeHost?.remove();
  noticeHost = null;
}

function showWatchNotice(): void {
  const player = document.querySelector<HTMLElement>(WATCH_PLAYER_SELECTOR);
  if (!player || noticeHost) return;

  const host = document.createElement(WATCH_NOTICE_TAG);
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    .notice {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin: 12px 0;
      padding: 14px 16px;
      border: 1px solid #3f3f46;
      border-left: 4px solid #f5c451;
      border-radius: 10px;
      background: #18181b;
      color: #f4f4f5;
      font: 500 14px/1.4 Roboto, Arial, sans-serif;
    }
    button {
      flex: none;
      padding: 8px 12px;
      border: 1px solid #52525b;
      border-radius: 8px;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    button:hover { background: #27272a; }
    button:focus-visible { outline: 2px solid #f5c451; outline-offset: 2px; }
  `;

  const wrapper = document.createElement('div');
  wrapper.className = 'notice';
  const text = document.createElement('p');
  text.style.margin = '0';
  text.textContent =
    chrome.i18n.getMessage('watchBlockedText') || 'This video is marked as AI.';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = chrome.i18n.getMessage('watchBlockedShow') || 'Show anyway';
  button.addEventListener('click', () => {
    revealedVideoId = watchVideoId();
    revealWatchPage();
  });

  wrapper.append(text, button);
  shadow.append(style, wrapper);
  player.insertAdjacentElement('afterend', host);
  noticeHost = host;
}

function applyWatchManualBlock(): void {
  if (!location.pathname.startsWith('/watch')) {
    if (noticeHost) revealWatchPage();
    return;
  }

  const videoId = watchVideoId();
  if (!videoId) return;
  if (revealedVideoId === videoId) return;

  const matched = manualMatch(videoId, currentWatchHandle());
  if (!matched) {
    if (noticeHost) revealWatchPage();
    return;
  }
  if (noticeHost) return;

  const player = document.querySelector<HTMLElement>(WATCH_PLAYER_SELECTOR);
  if (!player) return;
  const metadata = document.querySelector<HTMLElement>(WATCH_METADATA_SELECTOR);

  playerDisplay = player.style.display;
  metadataDisplay = metadata?.style.display ?? '';
  player.style.display = 'none';
  if (metadata) metadata.style.display = 'none';
  showWatchNotice();
  countManualBlock(matched);
}

const flagHandlers: FlagHandlers = {
  resolve: () => ({ videoId: watchVideoId(), handle: currentWatchHandle() }),
  isVideoMarked: (videoId) => manualBlocks.has(youtubeVideoKey(videoId)),
  isChannelMarked: (handle) => manualBlocks.has(youtubeChannelKey(handle)),
  markVideo: (videoId) => {
    const key = youtubeVideoKey(videoId);
    if (!manualBlocks.has(key)) {
      manualBlocks.add(key);
      requestManualBlock(key);
    }
    countManualBlock(key);
    applyWatchManualBlock();
    scan(document);
  },
  markChannel: (handle) => {
    const key = youtubeChannelKey(handle);
    if (!manualBlocks.has(key)) {
      manualBlocks.add(key);
      requestManualBlock(key);
    }
    countManualBlock(key);
    applyWatchManualBlock();
    scan(document);
  },
};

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

  const key = `${WHITELIST_PREFIX}${videoId}`;
  reportScan(key);

  const manualKey = manualMatch(videoId, handle);
  if (manualKey) {
    if (handle && whitelist.has(youtubeChannelKey(handle))) {
      activeQueue.markHandled(key);
      return;
    }
    hideTarget(targetOf(card));
    countManualBlock(manualKey);
    activeQueue.markHandled(key);
    return;
  }

  if (!handle || !handles.has(handle)) return;

  if (whitelist.has(`${WHITELIST_PREFIX}${handle}`)) {
    activeQueue.markHandled(key);
    return;
  }

  const target = targetOf(card);
  const mode = activeSettings.mode;
  activeQueue.enqueue(key, target, () => {
    applyVerdict(target, AISLIST_VERDICT, { mode, onNotAi: () => requestWhitelist(handle) });
    reportBlocked('youtube');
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
  if (!shortsId) return;

  const key = `${WHITELIST_PREFIX}short:${shortsId}`;
  reportScan(key);

  const manualKey = manualMatch(shortsId, handle);
  if (manualKey) {
    if (handle && whitelist.has(youtubeChannelKey(handle))) {
      activeQueue.markHandled(key);
      return;
    }
    activeQueue.enqueue(key, reel, () => {
      applyOverlay(reel, MANUAL_VERDICT, {
        onNotAi: () => {
          if (handle) requestWhitelist(handle);
        },
        onSkip: dispatchNextShort,
      });
      countManualBlock(manualKey);
    });
    return;
  }

  if (!handle || !handles.has(handle)) return;

  if (whitelist.has(`${WHITELIST_PREFIX}${handle}`)) {
    activeQueue.markHandled(key);
    return;
  }

  activeQueue.enqueue(key, reel, () => {
    applyOverlay(reel, AISLIST_VERDICT, {
      onNotAi: () => requestWhitelist(handle),
      onSkip: dispatchNextShort,
    });
    reportBlocked('youtube');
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
  const videoId = videoIdOf(card);
  if (!videoId) return;

  const key = `${WHITELIST_PREFIX}${videoId}`;
  reportScan(key);

  const manualKey = manualMatch(videoId, handle);
  if (manualKey) {
    if (handle && whitelist.has(youtubeChannelKey(handle))) {
      activeQueue.markHandled(key);
      return;
    }
    hideTarget(card.closest<HTMLElement>(CHANNEL_TARGET_SELECTOR) ?? card);
    countManualBlock(manualKey);
    activeQueue.markHandled(key);
    return;
  }

  if (!handle || !handles.has(handle)) return;

  if (whitelist.has(`${WHITELIST_PREFIX}${handle}`)) {
    activeQueue.markHandled(key);
    return;
  }

  const target = card.closest<HTMLElement>(CHANNEL_TARGET_SELECTOR) ?? card;
  const mode = activeSettings.mode;
  activeQueue.enqueue(key, target, () => {
    applyVerdict(target, AISLIST_VERDICT, { mode, onNotAi: () => requestWhitelist(handle) });
    reportBlocked('youtube');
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

  applyWatchManualBlock();
  if (location.pathname.startsWith('/watch')) ensureFlagButton(flagHandlers);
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

    const [cache, storedWhitelist, storedManual] = await Promise.all([
      getAisListCache(),
      getWhitelist(),
      getManualBlocklist(),
    ]);

    // Manual marks must hide cards even when the AiSList cache is empty.
    handles = buildHandleSet(cache?.handles ?? []);
    whitelist = new Set(storedWhitelist.keys);
    manualBlocks = new Set(storedManual.keys);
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
  teardownFlagButton();
  revealWatchPage();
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

async function reloadManualBlocks(): Promise<void> {
  const stored = await getManualBlocklist();
  manualBlocks = new Set(stored.keys);
  if (queue) scan(document);
  applyWatchManualBlock();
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
  if (changes[STORAGE_KEYS.manualBlocklist]) void reloadManualBlocks();
  if (changes[STORAGE_KEYS.settings]) void applySettings();
});

startAdapter('youtube');
void start();
