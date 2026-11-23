import { getSettings, setSettings } from '../shared/storage';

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

function renderStatus(enabled: boolean): void {
  const status = document.querySelector<HTMLElement>('#status');
  if (!status) return;
  status.textContent = chrome.i18n.getMessage(
    enabled ? 'popupStatusEnabled' : 'popupStatusDisabled',
  );
}

async function init(): Promise<void> {
  localize();

  const toggle = document.querySelector<HTMLInputElement>('#enabled');
  if (!toggle) return;

  const settings = await getSettings();
  toggle.checked = settings.enabled;
  renderStatus(settings.enabled);

  toggle.addEventListener('change', () => {
    void setSettings({ enabled: toggle.checked })
      .then((next) => renderStatus(next.enabled))
      .catch((error: unknown) => {
        console.error('[SlopShield] failed to persist master toggle', error);
      });
  });
}

void init().catch((error: unknown) => {
  console.error('[SlopShield] popup init failed', error);
});
