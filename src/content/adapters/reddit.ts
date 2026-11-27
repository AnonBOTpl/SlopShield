/**
 * Reddit adapter (SPEC §3, selectors from M3-T0 plus the M3-T6 probe).
 *
 * Posts are `shreddit-post` elements with `id="t3_..."`, `post-title`,
 * `post-language`, `permalink` and `author`. Text lives in `[slot="title"]` and
 * `[slot="text-body"]`; post media is on `preview.redd.it` / `i.redd.it`.
 * Community icons, emoji and thumbnails are excluded by host.
 */
import { STORAGE_KEYS } from '../../shared/storage';
import { applyVerdict, cleanUpWithin } from '../ui-wrapper';
import { ViewportQueue } from '../viewport-queue';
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

const POST_SELECTOR = 'shreddit-post';
const TITLE_SELECTOR = '[slot="title"]';
const BODY_SELECTOR = '[slot="text-body"]';
const MEDIA_SELECTOR = '[slot="post-media-container"] img, img[src*="redd.it"]';

const MEDIA_HOSTS = new Set(['preview.redd.it', 'i.redd.it', 'external-preview.redd.it']);

let queue: ViewportQueue | null = null;
let context: AdapterContext | null = null;
let starting = false;
const scannedKeys = new Set<string>();

/** Counts a post the adapter actually looked at, before list and whitelist filters. */
function reportScan(key: string): void {
  if (scannedKeys.has(key)) return;
  scannedKeys.add(key);
  reportScanned('reddit');
}

function postIdOf(post: HTMLElement): string | null {
  const id = post.getAttribute('id');
  if (id && id.startsWith('t3_')) return id;
  const permalink = post.getAttribute('permalink');
  const match = permalink ? /\/comments\/([A-Za-z0-9]+)/.exec(permalink) : null;
  return match?.[1] ? `t3_${match[1]}` : null;
}

function isMediaUrl(url: string): boolean {
  try {
    return MEDIA_HOSTS.has(new URL(url, location.href).hostname);
  } catch {
    return false;
  }
}

function consider(post: HTMLElement): void {
  const activeQueue = queue;
  const activeContext = context;
  if (!activeQueue || !activeContext) return;

  const postId = postIdOf(post);
  if (!postId) return;

  const author = post.getAttribute('author') ?? '';
  const whitelistKey = author ? `reddit:u/${author}` : `reddit:${postId}`;
  const key = `reddit:${postId}`;
  reportScan(key);

  if (post.dataset.ssKey && post.dataset.ssKey !== key) cleanUpWithin(post);
  post.dataset.ssKey = key;

  if (activeContext.whitelist.has(whitelistKey)) {
    activeQueue.markHandled(key);
    return;
  }

  const mode = activeContext.settings.mode;
  const onNotAi = () => requestWhitelist(whitelistKey);
  const authorKey = author ? `reddit:u/${author}` : null;
  const onMarkSlop = authorKey ? () => requestManualBlock(authorKey) : undefined;

  if (authorKey && activeContext.manualBlocklist.has(authorKey)) {
    activeQueue.enqueue(key, post, () => {
      applyVerdict(post, manualBlockVerdict(), { mode, onNotAi, onMarkSlop });
      reportBlocked('reddit');
    });
    return;
  }

  const title = post.querySelector<HTMLElement>(TITLE_SELECTOR)?.textContent?.trim() ?? '';
  const body = post.querySelector<HTMLElement>(BODY_SELECTOR)?.textContent?.trim() ?? '';
  const text = [title, body].filter(Boolean).join('\n\n');

  const language = post.getAttribute('post-language');
  const langHint = language === 'pl' || language === 'en' ? language : undefined;
  const verdict = text ? evaluateText(text, activeContext.settings, langHint) : null;

  const images = [...post.querySelectorAll<HTMLImageElement>(MEDIA_SELECTOR)].filter(
    (img) => isMediaUrl(img.currentSrc || img.src) && isScanableImage(img),
  );

  if (verdict?.label !== 'ai' && images.length === 0) return;

  const skipMetadata = !activeContext.settings.modules.metadata;

  activeQueue.enqueue(key, post, async () => {
    if (verdict?.label === 'ai') {
      applyVerdict(post, verdict, { mode, onNotAi, onMarkSlop });
      reportBlocked('reddit');
      return;
    }

    for (const img of images) {
      const verdict = await analyzeImage(img.currentSrc || img.src, 'reddit', skipMetadata);
      if (verdict?.label === 'ai') {
        applyVerdict(post, verdict, { mode, onNotAi, onMarkSlop });
        reportBlocked('reddit');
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
});

startAdapter('reddit');
void start().catch(() => undefined);
