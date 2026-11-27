/**
 * Google Search adapter (SPEC §3 Layer 0).
 *
 * Collapses the AI Overview block using the structural selector verified in
 * `M2-T0` (`div[jsname="coFSxe"]`). The heading text is only a fallback signal,
 * not a selector: the block is matched structurally so PL and EN pages behave
 * the same.
 */
import type { AddWhitelistMessage } from '../../shared/messages';
import { STORAGE_KEYS, getSettings, getWhitelist } from '../../shared/storage';
import type { Settings, Verdict } from '../../shared/types';
import { applyVerdict, cleanUpWithin } from '../ui-wrapper';
import { ViewportQueue } from '../viewport-queue';
import {
  analyzeImage,
  isScanableImage,
  reportBlocked,
  reportScanned,
  requestWhitelist as requestImageWhitelist,
  sha1Hex,
  startAdapter,
} from './shared';

const OVERVIEW_SELECTOR = 'div[jsname="coFSxe"]';
const IMAGE_HOSTS = new Set(['encrypted-tbn0.gstatic.com', 'lh3.google.com']);
const QUEUE_KEY = 'google:ai-overview';
const WHITELIST_KEY = 'google:ai-overview';

const OVERVIEW_VERDICT = {
  label: 'ai',
  score: 1,
  layer: 0,
  reason: 'platform:ai-overview',
} as const satisfies Verdict;

let queue: ViewportQueue | null = null;
let settings: Settings | null = null;
let whitelisted = false;
let starting = false;
let blockCounter = 0;
const blockKeys = new WeakMap<HTMLElement, string>();

function keyFor(target: HTMLElement): string {
  let key = blockKeys.get(target);
  if (!key) {
    blockCounter += 1;
    key = `${QUEUE_KEY}:${blockCounter}`;
    blockKeys.set(target, key);
  }
  return key;
}

function requestWhitelist(): void {
  whitelisted = true;
  const message: AddWhitelistMessage = {
    type: 'ADD_WHITELIST',
    target: 'background',
    key: WHITELIST_KEY,
  };
  void chrome.runtime.sendMessage(message).catch(() => undefined);
}

function consider(target: HTMLElement): void {
  const activeQueue = queue;
  const activeSettings = settings;
  if (!activeQueue || !activeSettings) return;

  const key = keyFor(target);
  if (whitelisted) {
    activeQueue.markHandled(key);
    return;
  }

  const mode = activeSettings.mode;
  activeQueue.enqueue(key, target, () => {
    reportScanned('google');
    applyVerdict(target, OVERVIEW_VERDICT, { mode, onNotAi: requestWhitelist });
    reportBlocked('google');
  });
}

function considerImage(img: HTMLImageElement): void {
  const activeQueue = queue;
  const activeSettings = settings;
  if (!activeQueue || !activeSettings || !activeSettings.enabled) return;

  const url = img.currentSrc || img.src;
  if (!url || !isScanableImage(img)) return;

  try {
    if (!IMAGE_HOSTS.has(new URL(url).hostname)) return;
  } catch {
    return;
  }

  const mode = activeSettings.mode;
  const skipMetadata = !activeSettings.modules.metadata;

  activeQueue.enqueue(`google:img:${url}`, img, async () => {
    reportScanned('google');
    const verdict = await analyzeImage(url, 'google', skipMetadata);
    if (verdict?.label !== 'ai') return;
    const hash = await sha1Hex(url);
    applyVerdict(img, verdict, { mode, onNotAi: () => requestImageWhitelist(`hash:${hash}`) });
    reportBlocked('google');
  });
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches(OVERVIEW_SELECTOR)) consider(root);
  for (const block of root.querySelectorAll<HTMLElement>(OVERVIEW_SELECTOR)) consider(block);

  if (root instanceof HTMLImageElement) considerImage(root);
  for (const img of root.querySelectorAll<HTMLImageElement>('img')) considerImage(img);
}

async function start(): Promise<void> {
  if (starting || queue) return;
  starting = true;
  try {
    const current = await getSettings();
    settings = current;
    if (!current.enabled || !current.modules.googleAiOverview) return;

    const stored = await getWhitelist();
    whitelisted = stored.keys.includes(WHITELIST_KEY);

    queue = new ViewportQueue({
      mutationRoot: document.body,
      onAddedNodes: (added) => {
        for (const node of added) {
          scan(node);
          const block = node.closest<HTMLElement>(OVERVIEW_SELECTOR);
          if (block) consider(block);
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

async function applySettings(): Promise<void> {
  const next = await getSettings();
  settings = next;
  if (!next.enabled || !next.modules.googleAiOverview) {
    stop();
    return;
  }
  if (!queue) await start();
}

async function reloadWhitelist(): Promise<void> {
  const stored = await getWhitelist();
  whitelisted = stored.keys.includes(WHITELIST_KEY);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[STORAGE_KEYS.settings]) void applySettings();
  if (changes[STORAGE_KEYS.whitelist]) void reloadWhitelist();
});

startAdapter('google');
void start();
