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
  const translated = typeof chrome !== 'undefined' && chrome.i18n ? chrome.i18n.getMessage(key) : '';
  return translated || FALLBACK_TEXT[key] || key;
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

function reveal(state: ElementState): void {
  if (!state.collapsed) return;
  state.target.style.display = state.previousDisplay;
  state.collapsed = false;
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
      }
      .bar {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        margin: 4px 0;
        border: 1px solid #d0d5dd;
        border-radius: 8px;
        background: #f8f9fb;
        color: #1f2933;
      }
      .bar__label { font-weight: 600; }
      .bar__reason { color: #52606d; font-size: 12px; }
      .bar__button {
        margin-left: auto;
        padding: 4px 10px;
        border: 1px solid #b6c0cc;
        border-radius: 6px;
        background: #ffffff;
        color: #1f2933;
        font: inherit;
        cursor: pointer;
      }
      .bar__button--not-ai { margin-left: 0; }
      .bar__button--mark-slop { margin-left: 0; }
    </style>
    <div class="bar">
      <span class="bar__label"></span>
      <span class="bar__reason"></span>
      <button type="button" class="bar__button" data-action="show"></button>
      <button type="button" class="bar__button bar__button--not-ai" data-action="not-ai"></button>
      <button type="button" class="bar__button bar__button--mark-slop" data-action="mark-slop"></button>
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
      .overlay__button--skip { background: #2563eb; border-color: #2563eb; }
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
