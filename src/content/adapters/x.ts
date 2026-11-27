/**
 * X / Twitter adapter (SPEC §3, selectors from M3-T0).
 *
 * Posts are `article[data-testid="tweet"]`, text is `[data-testid="tweetText"]`,
 * the handle is the first one-segment `a[href="/handle"]`, and media lives in
 * `[data-testid="tweetPhoto"] img` on `pbs.twimg.com`. The timeline recycles
 * nodes, so a changed status key clears the old bar before rescanning.
 */
import { STORAGE_KEYS } from '../../shared/storage';
import { applyVerdict, cleanUpWithin } from '../ui-wrapper';
import { ViewportQueue } from '../viewport-queue';
import type { Verdict } from '../../shared/types';
import type { AdapterContext } from './shared';
import {
  analyzeImage,
  evaluateText,
  isScanableImage,
  loadContext,
  manualBlockVerdict,
  reportBlocked,
  reportScanned,
  requestManualBlock,
  requestWhitelist,
  startAdapter,
} from './shared';

const POST_SELECTOR = 'article[data-testid="tweet"]';
const TEXT_SELECTOR = '[data-testid="tweetText"]';
const PHOTO_SELECTOR = '[data-testid="tweetPhoto"] img';
const STATUS_SELECTOR = 'a[href*="/status/"]';

const RESERVED_HANDLES = new Set([
  'home',
  'explore',
  'notifications',
  'messages',
  'i',
  'search',
  'settings',
  'compose',
  'login',
  'logout',
  'signup',
  'premium',
  'jobs',
  'bookmarks',
  'lists',
  'communities',
]);

const XSLOP_VERDICT = {
  label: 'ai',
  score: 1,
  layer: 0,
  reason: 'xslop:handle',
} as const satisfies Verdict;

let queue: ViewportQueue | null = null;
let context: AdapterContext | null = null;
let starting = false;
const scannedKeys = new Set<string>();

/** Counts a post the adapter actually looked at, before list and whitelist filters. */
function reportScan(key: string): void {
  if (scannedKeys.has(key)) return;
  scannedKeys.add(key);
  reportScanned('x');
}

function handelOf(post: HTMLElement): string | null {
  for (const anchor of post.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')) {
    const href = anchor.getAttribute('href') ?? '';
    const match = /^\/([A-Za-z0-9_]+)$/.exec(href);
    if (match?.[1] && !RESERVED_HANDLES.has(match[1].toLowerCase())) return match[1];
  }
  return null;
}

function statusKeyOf(post: HTMLElement, handle: string): string {
  const link = post.querySelector<HTMLAnchorElement>(STATUS_SELECTOR);
  const href = link?.getAttribute('href') ?? '';
  const id = /\/status\/([0-9]+)/.exec(href)?.[1];
  return id ? `x:@${handle}:${id}` : `x:@${handle}`;
}

function consider(post: HTMLElement): void {
  const activeQueue = queue;
  const activeContext = context;
  if (!activeQueue || !activeContext) return;

  const handle = handelOf(post);
  if (!handle) return;

  const whitelistKey = `x:@${handle}`;
  const key = statusKeyOf(post, handle);
  reportScan(key);

  if (post.dataset.ssKey && post.dataset.ssKey !== key) {
    cleanUpWithin(post);
  }
  post.dataset.ssKey = key;

  if (activeContext.whitelist.has(whitelistKey)) {
    activeQueue.markHandled(key);
    return;
  }

  const mode = activeContext.settings.mode;
  const onNotAi = () => requestWhitelist(whitelistKey);
  const onMarkSlop = () => requestManualBlock(whitelistKey);

  if (activeContext.manualBlocklist.has(whitelistKey)) {
    activeQueue.enqueue(key, post, () => {
      applyVerdict(post, manualBlockVerdict(), { mode, onNotAi, onMarkSlop });
      reportBlocked('x');
    });
    return;
  }

  // KillSlop list (CC BY-SA 4.0): the export stores `@handle` without the
  // leading case convention, so compare lowercased.
  if (activeContext.settings.modules.xBlocklist) {
    const normalized = `@${handle.toLowerCase()}`;
    if (activeContext.xSlopHandles.has(normalized)) {
      activeQueue.enqueue(key, post, () => {
        applyVerdict(post, XSLOP_VERDICT, { mode, onNotAi, onMarkSlop });
        reportBlocked('x');
      });
      return;
    }
  }

  const text = post.querySelector<HTMLElement>(TEXT_SELECTOR)?.textContent?.trim() ?? '';
  const verdict = text ? evaluateText(text, activeContext.settings) : null;

  const images = [...post.querySelectorAll<HTMLImageElement>(PHOTO_SELECTOR)].filter(isScanableImage);

  if (verdict?.label !== 'ai' && images.length === 0) return;

  const skipMetadata = !activeContext.settings.modules.metadata;

  activeQueue.enqueue(key, post, async () => {
    if (verdict?.label === 'ai') {
      applyVerdict(post, verdict, { mode, onNotAi, onMarkSlop });
      reportBlocked('x');
      return;
    }

    for (const img of images) {
      const verdict = await analyzeImage(img.currentSrc || img.src, 'x', skipMetadata);
      if (verdict?.label === 'ai') {
        applyVerdict(post, verdict, { mode, onNotAi, onMarkSlop });
        reportBlocked('x');
        return;
      }
    }
  });
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches(POST_SELECTOR)) consider(root);
  for (const post of root.querySelectorAll<HTMLElement>(POST_SELECTOR)) consider(post);
}

async function start(): Promise<void> {
  if (starting || queue) return;
  starting = true;
  try {
    const loaded = await loadContext();
    context = loaded;
    if (!loaded.settings.enabled) return;

    queue = new ViewportQueue({
      mutationRoot: document.body,
      onAddedNodes: (added) => {
        for (const node of added) {
          scan(node);
          const post = node.closest<HTMLElement>(POST_SELECTOR);
          if (post) consider(post);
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

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.settings]) {
    void (async () => {
      const next = await loadContext();
      context = next;
      if (!next.settings.enabled) stop();
      else if (!queue) await start();
    })();
  }
  if (changes[STORAGE_KEYS.whitelist] || changes[STORAGE_KEYS.manualBlocklist]) {
    void (async () => {
      context = await loadContext();
      if (context.manualBlocklist.size > 0) scan(document);
    })();
  }
  if (changes[STORAGE_KEYS.xslopCache]) {
    void (async () => {
      context = await loadContext();
      if (context.xSlopHandles.size > 0) scan(document);
    })();
  }
});

startAdapter('x');
void start().catch(() => undefined);
