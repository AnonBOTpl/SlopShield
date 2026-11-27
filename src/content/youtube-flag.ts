/**
 * YouTube player flag button.
 *
 * Lives in `.ytp-right-controls-right` (verified live on 2026-11-27). Clicking
 * opens a Shadow DOM panel with one action per key form; the adapter owns the
 * actual blocklist write. The player bar is rebuilt on navigation and on some
 * player updates, so `ensureFlagButton` is idempotent and cheap to call.
 */

const BUTTON_CLASS = 'slopshield-flag-button';
const PANEL_CLASS = 'slopshield-flag-panel';

const FALLBACK: Record<string, string> = {
  flagTooltip: 'Mark as AI (SlopShield)',
  flagPanelTitle: 'Mark as AI',
  flagMarkVideo: 'This video',
  flagMarkChannel: 'This channel',
  flagMarked: 'Marked',
  flagNoVideo: 'No video id',
  flagNoChannel: 'No channel found',
};

export type FlagTarget = { videoId: string | null; handle: string | null };

export type FlagHandlers = {
  resolve: () => FlagTarget;
  isVideoMarked: (videoId: string) => boolean;
  isChannelMarked: (handle: string) => boolean;
  markVideo: (videoId: string) => void;
  markChannel: (handle: string) => void;
};

const FLAG_SVG =
  '<svg viewBox="0 0 32 32" width="100%" height="100%" aria-hidden="true">' +
  '<path fill="currentColor" d="M9 5a1 1 0 0 1 1 1v1h3.6l1.2 2H24a1 1 0 0 1 .96 1.28l-2 8A1 1 0 0 1 22 19h-7.4l-1.2-2H10v10a1 1 0 0 1-2 0V6a1 1 0 0 1 1-1Z"/>' +
  '</svg>';

function t(key: string): string {
  try {
    const translated =
      typeof chrome !== 'undefined' && chrome.i18n ? chrome.i18n.getMessage(key) : '';
    return translated || FALLBACK[key] || key;
  } catch {
    return FALLBACK[key] || key;
  }
}

let panelHost: HTMLElement | null = null;
let closeListener: ((event: MouseEvent) => void) | null = null;

function closePanel(): void {
  if (closeListener) {
    document.removeEventListener('mousedown', closeListener, true);
    closeListener = null;
  }
  panelHost?.remove();
  panelHost = null;
}

function panelStyles(): string {
  return `
    :host { all: initial; }
    .panel {
      position: fixed;
      z-index: 2147483647;
      min-width: 190px;
      padding: 8px;
      border-radius: 10px;
      background: #1f1f23;
      color: #f4f4f5;
      border: 1px solid #3f3f46;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
      font: 500 13px/1.35 Roboto, Arial, sans-serif;
    }
    .title { margin: 2px 6px 7px; font-size: 12px; color: #a1a1aa; letter-spacing: 0.02em; }
    button {
      display: block;
      width: 100%;
      margin: 0;
      padding: 8px 10px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    button:hover:not(:disabled) { background: #2f2f36; }
    button:disabled { color: #71717a; cursor: default; }
    button:focus-visible { outline: 2px solid #f5c451; outline-offset: 1px; }
  `;
}

function openPanel(anchor: HTMLElement, handlers: FlagHandlers): void {
  closePanel();

  const host = document.createElement('div');
  host.className = PANEL_CLASS;
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = panelStyles();

  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.setAttribute('role', 'dialog');

  const title = document.createElement('p');
  title.className = 'title';
  title.textContent = t('flagPanelTitle');

  const target = handlers.resolve();

  const videoButton = document.createElement('button');
  videoButton.type = 'button';
  if (!target.videoId) {
    videoButton.disabled = true;
    videoButton.textContent = t('flagNoVideo');
  } else if (handlers.isVideoMarked(target.videoId)) {
    videoButton.disabled = true;
    videoButton.textContent = t('flagMarked');
  } else {
    videoButton.textContent = t('flagMarkVideo');
    videoButton.addEventListener('click', () => {
      if (!target.videoId) return;
      handlers.markVideo(target.videoId);
      videoButton.disabled = true;
      videoButton.textContent = t('flagMarked');
      closePanel();
    });
  }

  const channelButton = document.createElement('button');
  channelButton.type = 'button';
  if (!target.handle) {
    channelButton.disabled = true;
    channelButton.textContent = t('flagNoChannel');
  } else if (handlers.isChannelMarked(target.handle)) {
    channelButton.disabled = true;
    channelButton.textContent = t('flagMarked');
  } else {
    channelButton.textContent = t('flagMarkChannel');
    channelButton.addEventListener('click', () => {
      if (!target.handle) return;
      handlers.markChannel(target.handle);
      channelButton.disabled = true;
      channelButton.textContent = t('flagMarked');
      closePanel();
    });
  }

  panel.append(title, videoButton, channelButton);
  shadow.append(style, panel);
  document.body.append(host);

  const rect = anchor.getBoundingClientRect();
  const width = 200;
  panel.style.left = `${Math.max(8, Math.min(rect.left - width + 40, window.innerWidth - width - 8))}px`;
  panel.style.bottom = `${Math.max(8, window.innerHeight - rect.top + 8)}px`;

  panelHost = host;
  closeListener = (event: MouseEvent) => {
    if (!host.contains(event.target as Node)) closePanel();
  };
  document.addEventListener('mousedown', closeListener, true);
}

export function ensureFlagButton(handlers: FlagHandlers): void {
  const right = document.querySelector<HTMLElement>('.ytp-right-controls-right');
  if (!right) return;

  const existing = right.querySelector<HTMLButtonElement>(`.${BUTTON_CLASS}`);
  if (existing) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = `ytp-button ${BUTTON_CLASS}`;
  button.title = t('flagTooltip');
  button.setAttribute('aria-label', t('flagTooltip'));
  button.style.color = '#fff';
  button.innerHTML = FLAG_SVG;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    event.preventDefault();
    openPanel(button, handlers);
  });

  right.prepend(button);
}

export function teardownFlagButton(): void {
  closePanel();
  document.querySelector(`.${BUTTON_CLASS}`)?.remove();
}
