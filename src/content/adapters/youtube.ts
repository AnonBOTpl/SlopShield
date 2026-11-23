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
import { applyVerdict, cleanUpWithin } from '../ui-wrapper';
import { ViewportQueue } from '../viewport-queue';
import { startAdapter } from './shared';

const CARD_SELECTOR = 'yt-lockup-view-model, ytd-video-renderer';
const HANDLE_SELECTOR = 'a[href^="/@"]';
const TARGET_SELECTOR = 'ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model';
const CONTENT_ID_PREFIX = 'content-id-';
const WHITELIST_PREFIX = 'youtube:';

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
  return null;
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
  if (!handle || !handles.has(handle)) return;

  const videoId = videoIdOf(card);
  if (!videoId) return;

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

function scan(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches(CARD_SELECTOR)) consider(root);
  for (const card of root.querySelectorAll<HTMLElement>(CARD_SELECTOR)) consider(card);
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
        for (const node of added) scan(node);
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

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.aislistCache]) void reloadHandles();
  if (changes[STORAGE_KEYS.whitelist]) void reloadWhitelist();
  if (changes[STORAGE_KEYS.settings]) void applySettings();
});

startAdapter('youtube');
void start();
