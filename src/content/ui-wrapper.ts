/**
 * Collapse bar UI (SPEC §4).
 *
 * The bar lives in a Shadow DOM host inserted as an adjacent sibling of the
 * target element. Target nodes are never reparented or wrapped: hiding happens
 * through inline `display`, which is restored on cleanup.
 */
import type { SettingsMode, Verdict } from '../shared/types';

const HOST_TAG = 'slopshield-host';

const FALLBACK_TEXT: Record<string, string> = {
  barLabel: 'SlopShield: Likely AI',
  barShow: 'Show',
  barNotAi: 'Not AI',
  barMarkSlop: 'Mark as slop',
  barMarkedSlop: 'Marked',
  barSkip: 'Skip',
  reasonAiSList: 'blocklist match',
  reasonXSlop: 'X reply blocklist',
  reasonMetadata: 'image metadata',
  reasonHeuristic: 'text heuristics',
  reasonOnnx: 'local model',
  reasonC2pa: 'content credentials',
  reasonFetch: 'image unavailable',
  reasonText: 'text signal',
  reasonAiOverview: 'AI Overview',
  reasonManual: 'manually marked',
};

const REASON_KEYS: Record<string, string> = {
  aislist: 'reasonAiSList',
  xslop: 'reasonXSlop',
  metadata: 'reasonMetadata',
  heuristic: 'reasonHeuristic',
  onnx: 'reasonOnnx',
  c2pa: 'reasonC2pa',
  fetch: 'reasonFetch',
  text: 'reasonText',
  platform: 'reasonAiOverview',
  manual: 'reasonManual',
};

export type ApplyVerdictOptions = {
  mode: SettingsMode;
  onNotAi?: () => void;
  onMarkSlop?: () => void;
};

export type OverlayOptions = {
  onNotAi?: () => void;
  onSkip?: () => void;
};

export type ElementState = {
  target: HTMLElement;
  verdict: Verdict;
  host: HTMLElement | null;
  previousDisplay: string;
  previousPosition: string;
  kind: 'bar' | 'overlay';
  collapsed: boolean;
  mode: SettingsMode;
  onNotAi?: () => void;
  onMarkSlop?: () => void;
  onSkip?: () => void;
};

const states = new WeakMap<HTMLElement, ElementState>();
const hostStates = new WeakMap<Element, ElementState>();

function t(key: string): string {
  try {
    const translated =
      typeof chrome !== 'undefined' && chrome.i18n ? chrome.i18n.getMessage(key) : '';
    return translated || FALLBACK_TEXT[key] || key;
  } catch {
    // Orphaned content script after an extension reload.
    return FALLBACK_TEXT[key] || key;
  }
}

function reasonText(reason: string): string {
  const [prefix] = reason.split(':');
  const key = prefix ? REASON_KEYS[prefix] : undefined;
  return key ? t(key) : reason;
}

export function getState(target: HTMLElement): ElementState | undefined {
  return states.get(target);
}

/**
 * Collapse (or hide, per global mode) `target` and insert the bar.
 * `unknown` verdicts cause no action (SPEC §2.4 step 6).
 */
export function applyVerdict(
  target: HTMLElement,
  verdict: Verdict,
  options: ApplyVerdictOptions,
): ElementState | null {
  if (verdict.label === 'unknown') return null;

  const existing = states.get(target);
  if (existing) return existing;

  const state: ElementState = {
    target,
    verdict,
    host: null,
    previousDisplay: target.style.display,
    previousPosition: target.style.position,
    kind: 'bar',
    collapsed: true,
    mode: options.mode,
    onNotAi: options.onNotAi,
    onMarkSlop: options.onMarkSlop,
  };

  target.style.display = 'none';

  if (options.mode === 'collapse') {
    const host = createBar(state);
    state.host = host;
    target.insertAdjacentElement('afterend', host);
    hostStates.set(host, state);
  }

  states.set(target, state);
  return state;
}

/** Remove the bar and restore the target's previous inline display. */
export function cleanUp(target: HTMLElement): void {
  const state = states.get(target);
  if (!state) return;

  if (state.kind === 'bar') state.target.style.display = state.previousDisplay;
  if (state.kind === 'overlay') state.target.style.position = state.previousPosition;
  state.host?.remove();
  if (state.host) hostStates.delete(state.host);
  states.delete(target);
}

/**
 * Cleanup hook for virtualized lists: removes every bar under `root` and
 * restores the nodes those bars were attached to.
 */
export function cleanUpWithin(root: ParentNode): void {
  if (root instanceof Element && root.tagName.toLowerCase() === HOST_TAG) {
    const state = hostStates.get(root);
    if (state) cleanUp(state.target);
  }

  for (const host of root.querySelectorAll(HOST_TAG)) {
    const state = hostStates.get(host);
    if (state) cleanUp(state.target);
  }
}

/**
 * Full-screen Shorts feed overlay (SPEC §3, deviation logged in DEVLOG).
 *
 * A reel cannot be hidden without breaking the swipe feed, so the verdict is
 * painted over the reel and the user can skip to the next Short instead.
 */
export function applyOverlay(
  target: HTMLElement,
  verdict: Verdict,
  options: OverlayOptions,
): ElementState | null {
  if (verdict.label === 'unknown') return null;

  const existing = states.get(target);
  if (existing) return existing;

  const state: ElementState = {
    target,
    verdict,
    host: null,
    previousDisplay: target.style.display,
    previousPosition: target.style.position,
    kind: 'overlay',
    collapsed: false,
    mode: 'collapse',
    onNotAi: options.onNotAi,
    onSkip: options.onSkip,
  };

  if (getComputedStyle(target).position === 'static') target.style.position = 'relative';

  const host = createOverlay(state);
  state.host = host;
  target.appendChild(host);
  hostStates.set(host, state);
  states.set(target, state);
  return state;
}

/**
 * "Show" is a one-way reveal for this item: restore the target and drop the
 * bar entirely (DEVLOG 2026-11-26). Keeping the bar left it occupying the
 * hidden card's slot on YouTube grids and squeezed the revealed thumbnail.
 * The state is removed too, so a later `applyVerdict` for a new item in a
 * recycled node can collapse again.
 */
function reveal(state: ElementState): void {
  if (!state.collapsed) return;
  state.target.style.display = state.previousDisplay;
  state.collapsed = false;

  const host = state.host;
  state.host = null;
  if (host) {
    hostStates.delete(host);
    host.remove();
  }
  states.delete(state.target);
}

function createBar(state: ElementState): HTMLElement {
  const host = document.createElement(HOST_TAG);
  const root = host.attachShadow({ mode: 'open' });

  root.innerHTML = `
    <style>
      :host {
        all: initial;
        display: block;
        font: 13px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif;
        --ss-bg: #f7f9fc;
        --ss-fg: #16202a;
        --ss-muted: #5a6b7d;
        --ss-border: #d7dfe9;
        --ss-button-bg: #ffffff;
        --ss-button-border: #c2cddb;
        --ss-accent: #2563eb;
      }
      @media (prefers-color-scheme: dark) {
        :host {
          --ss-bg: #1b222b;
          --ss-fg: #e6edf5;
          --ss-muted: #9fb0c2;
          --ss-border: #334050;
          --ss-button-bg: #232c36;
          --ss-button-border: #3d4b5c;
          --ss-accent: #7aa2f7;
        }
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 10px;
        padding: 8px 12px;
        margin: 6px 0;
        border: 1px solid var(--ss-border);
        border-left: 3px solid var(--ss-accent);
        border-radius: 8px;
        background: var(--ss-bg);
        color: var(--ss-fg);
      }
      .bar__label { font-weight: 600; }
      .bar__reason { color: var(--ss-muted); font-size: 12px; }
      .bar__actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-left: auto;
      }
      .bar__button {
        padding: 4px 10px;
        border: 1px solid var(--ss-button-border);
        border-radius: 6px;
        background: var(--ss-button-bg);
        color: inherit;
        font: inherit;
        line-height: 1.2;
        cursor: pointer;
      }
      .bar__button:hover { border-color: var(--ss-accent); }
      .bar__button:focus-visible {
        outline: 2px solid var(--ss-accent);
        outline-offset: 1px;
      }
      .bar__button--quiet {
        border-color: transparent;
        background: transparent;
        color: var(--ss-muted);
      }
      .bar__button--quiet:hover {
        border-color: var(--ss-button-border);
        color: var(--ss-fg);
      }
      .bar__button:disabled { opacity: 0.6; cursor: default; }
    </style>
    <div class="bar">
      <span class="bar__label"></span>
      <span class="bar__reason"></span>
      <span class="bar__actions">
        <button type="button" class="bar__button" data-action="show"></button>
        <button type="button" class="bar__button" data-action="not-ai"></button>
        <button type="button" class="bar__button bar__button--quiet" data-action="mark-slop"></button>
      </span>
    </div>
  `;

  const label = root.querySelector<HTMLSpanElement>('.bar__label');
  const reason = root.querySelector<HTMLSpanElement>('.bar__reason');
  const showButton = root.querySelector<HTMLButtonElement>('[data-action="show"]');
  const notAiButton = root.querySelector<HTMLButtonElement>('[data-action="not-ai"]');
  const markSlopButton = root.querySelector<HTMLButtonElement>('[data-action="mark-slop"]');

  const percent = Math.round(Math.min(1, Math.max(0, state.verdict.score)) * 100);
  if (label) label.textContent = `${t('barLabel')} (${percent}%)`;
  if (reason) reason.textContent = reasonText(state.verdict.reason);

  if (showButton) {
    showButton.textContent = t('barShow');
    showButton.addEventListener('click', () => reveal(state));
  }

  if (notAiButton) {
    notAiButton.textContent = t('barNotAi');
    notAiButton.addEventListener('click', () => {
      state.onNotAi?.();
      cleanUp(state.target);
    });
  }

  if (markSlopButton) {
    markSlopButton.textContent = t('barMarkSlop');
    if (!state.onMarkSlop) {
      markSlopButton.hidden = true;
    } else {
      markSlopButton.addEventListener('click', () => {
        state.onMarkSlop?.();
        markSlopButton.disabled = true;
        markSlopButton.textContent = t('barMarkedSlop');
      });
    }
  }

  return host;
}

function createOverlay(state: ElementState): HTMLElement {
  const host = document.createElement(HOST_TAG);
  const root = host.attachShadow({ mode: 'open' });

  root.innerHTML = `
    <style>
      :host {
        all: initial;
        position: absolute;
        inset: 0;
        z-index: 2147483000;
        display: flex;
        align-items: center;
        justify-content: center;
        font: 14px/1.4 system-ui, -apple-system, 'Segoe UI', sans-serif;
      }
      .overlay {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 20px 24px;
        border-radius: 12px;
        background: rgba(15, 23, 42, 0.92);
        color: #f8fafc;
        text-align: center;
        max-width: 80%;
      }
      .overlay__label { font-weight: 700; font-size: 16px; }
      .overlay__reason { color: #cbd5e1; font-size: 13px; }
      .overlay__buttons { display: flex; gap: 8px; margin-top: 4px; }
      .overlay__button {
        padding: 6px 14px;
        border: 1px solid #64748b;
        border-radius: 8px;
        background: #1e293b;
        color: #f8fafc;
        font: inherit;
        cursor: pointer;
      }
      .overlay__button:hover { border-color: #94a3b8; }
      .overlay__button:focus-visible { outline: 2px solid #93c5fd; outline-offset: 1px; }
      .overlay__button--skip { background: #2563eb; border-color: #2563eb; }
      .overlay__button--skip:hover { background: #1d4ed8; border-color: #1d4ed8; }
    </style>
    <div class="overlay">
      <span class="overlay__label"></span>
      <span class="overlay__reason"></span>
      <div class="overlay__buttons">
        <button type="button" class="overlay__button overlay__button--skip" data-action="skip"></button>
        <button type="button" class="overlay__button" data-action="not-ai"></button>
      </div>
    </div>
  `;

  const percent = Math.round(Math.min(1, Math.max(0, state.verdict.score)) * 100);
  const label = root.querySelector<HTMLSpanElement>('.overlay__label');
  const reason = root.querySelector<HTMLSpanElement>('.overlay__reason');
  const skipButton = root.querySelector<HTMLButtonElement>('[data-action="skip"]');
  const notAiButton = root.querySelector<HTMLButtonElement>('[data-action="not-ai"]');

  if (label) label.textContent = `${t('barLabel')} (${percent}%)`;
  if (reason) reason.textContent = reasonText(state.verdict.reason);

  if (skipButton) {
    skipButton.textContent = t('barSkip');
    skipButton.addEventListener('click', () => {
      state.onSkip?.();
      cleanUp(state.target);
    });
  }

  if (notAiButton) {
    notAiButton.textContent = t('barNotAi');
    notAiButton.addEventListener('click', () => {
      state.onNotAi?.();
      cleanUp(state.target);
    });
  }

  return host;
}
