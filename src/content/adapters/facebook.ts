/**
 * Facebook adapter (SPEC §3; live probes M3-T0 and M3-T9).
 *
 * Facebook ships role="article"/"listitem" placeholders with zero size, so the
 * adapter anchors on visible `div[dir="auto"]` text blocks and walks up to the
 * nearest sized card (>= 150x250). Cards are keyed by a hash of the post text.
 * Metadata scanning is skipped for Facebook per SPEC §2.4.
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

const BLOCK_SELECTOR = 'div[dir="auto"]';
const IMAGE_SELECTOR = 'img[src*="fbcdn.net"]';
const SKIP_SELECTOR = 'nav, [role="navigation"], [role="banner"], [role="complementary"]';

const MIN_BLOCK_LENGTH = 60;
const MAX_BLOCK_LENGTH = 4000;
const MIN_CARD_HEIGHT = 150;
const MIN_CARD_WIDTH = 250;

let queue: ViewportQueue | null = null;
let context: AdapterContext | null = null;
let starting = false;
const scannedKeys = new Set<string>();

/** Counts a card the adapter actually looked at, before list and whitelist filters. */
function reportScan(key: string): void {
  if (scannedKeys.has(key)) return;
  scannedKeys.add(key);
  reportScanned('facebook');
}

function hashText(value: string): string {
  let hash = 5381;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

function findCard(block: HTMLElement): HTMLElement | null {
  const blockLength = (block.textContent ?? '').length;
  const maxLength = Math.max(blockLength * 8, 1200);
  let node: HTMLElement | null = block;

  for (let depth = 0; depth < 8 && node; depth += 1) {
    const rect = node.getBoundingClientRect();
    const length = (node.textContent ?? '').length;
    if (rect.height >= MIN_CARD_HEIGHT && rect.width >= MIN_CARD_WIDTH && length <= maxLength) {
      return node;
    }
    node = node.parentElement;
  }

  return null;
}

function considerBlock(block: HTMLElement): void {
  const activeQueue = queue;
  const activeContext = context;
  if (!activeQueue || !activeContext) return;
  if (block.closest(SKIP_SELECTOR)) return;

  // Keep line structure: bullets, headings and colon density are real signals.
  const text = block.textContent?.trim() ?? '';
  if (text.length < MIN_BLOCK_LENGTH || text.length > MAX_BLOCK_LENGTH) return;

  const card = findCard(block);
  if (!card) return;

  const key = `facebook:${hashText(text)}`;
  if (card.dataset.ssKey && card.dataset.ssKey !== key) cleanUpWithin(card);
  card.dataset.ssKey = key;
  reportScan(key);

  if (activeContext.whitelist.has(key)) {
    activeQueue.markHandled(key);
    return;
  }

  const mode = activeContext.settings.mode;
  const onNotAi = () => requestWhitelist(key);
  const onMarkSlop = () => requestManualBlock(key);

  if (activeContext.manualBlocklist.has(key)) {
    activeQueue.enqueue(key, card, () => {
      applyVerdict(card, manualBlockVerdict(), { mode, onNotAi, onMarkSlop });
      reportBlocked('facebook');
    });
    return;
  }

  const verdict = evaluateText(text, activeContext.settings);
  const images = [...card.querySelectorAll<HTMLImageElement>(IMAGE_SELECTOR)].filter((img) =>
    isScanableImage(img),
  );

  if (verdict.label !== 'ai' && images.length === 0) return;

  activeQueue.enqueue(key, card, async () => {
    if (verdict.label === 'ai') {
      applyVerdict(card, verdict, { mode, onNotAi, onMarkSlop });
      reportBlocked('facebook');
      return;
    }

    for (const img of images) {
      const verdict = await analyzeImage(img.currentSrc || img.src, 'facebook', true);
      if (verdict?.label === 'ai') {
        applyVerdict(card, verdict, { mode, onNotAi, onMarkSlop });
        reportBlocked('facebook');
        return;
      }
    }
  });
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches(BLOCK_SELECTOR)) considerBlock(root);
  for (const block of root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)) considerBlock(block);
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
          if (!(node instanceof HTMLElement)) continue;
          scan(node);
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

startAdapter('facebook');
void start().catch(() => undefined);
