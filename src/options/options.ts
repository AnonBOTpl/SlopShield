// TODO(phase-5): whitelist management, AiSList force refresh, stats reset,
// and CC BY-NC 4.0 / model license attributions (M5-T2).

function localize(): void {
  document.documentElement.lang = chrome.i18n.getUILanguage().toLowerCase().startsWith('pl')
    ? 'pl'
    : 'en';

  for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = element.dataset.i18n;
    if (!key) continue;
    const text = chrome.i18n.getMessage(key);
    if (text) element.textContent = text;
  }
}

localize();
