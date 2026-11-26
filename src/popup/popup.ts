import { getSettings, getStats, setSettings } from '../shared/storage';
import { sortedStatsEntries, statsModuleLabel } from '../shared/stats-display';
import type { ModuleSettings, SettingsMode, Stats } from '../shared/types';

function localize(): void {
  const language = chrome.i18n.getUILanguage().toLowerCase().startsWith('pl') ? 'pl' : 'en';
  document.documentElement.lang = language;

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

function renderStats(stats: Stats): void {
  const total = document.querySelector<HTMLElement>('#blocked-total');
  const list = document.querySelector<HTMLUListElement>('#blocked-modules');
  const empty = document.querySelector<HTMLElement>('#blocked-empty');
  if (total) total.textContent = String(stats.blockedTotal);
  if (!list) return;

  list.replaceChildren();
  for (const [name, count] of sortedStatsEntries(stats.blockedByModule)) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = statsModuleLabel(name);
    const value = document.createElement('strong');
    value.textContent = String(count);
    item.append(label, value);
    list.append(item);
  }
  if (empty) empty.hidden = stats.blockedTotal > 0;
}

function bindModule(id: string, key: keyof ModuleSettings): void {
  const input = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!input) return;
  input.addEventListener('change', () => {
    void setSettings({ modules: { [key]: input.checked } }).catch((error: unknown) => {
      console.error('[SlopShield] failed to save module setting', error);
    });
  });
}

async function init(): Promise<void> {
  localize();

  const enabled = document.querySelector<HTMLInputElement>('#enabled');
  const threshold = document.querySelector<HTMLInputElement>('#threshold');
  const thresholdValue = document.querySelector<HTMLElement>('#threshold-value');
  const openOptions = document.querySelector<HTMLButtonElement>('#open-options');
  if (!enabled || !threshold) return;

  const [settings, stats] = await Promise.all([getSettings(), getStats()]);
  enabled.checked = settings.enabled;
  renderStatus(settings.enabled);
  renderStats(stats);

  threshold.value = String(settings.threshold);
  if (thresholdValue) thresholdValue.textContent = settings.threshold.toFixed(2);

  const moduleInputs: [string, keyof ModuleSettings][] = [
    ['module-youtube', 'youtubeAiSList'],
    ['module-xslop', 'xBlocklist'],
    ['module-google', 'googleAiOverview'],
    ['module-metadata', 'metadata'],
    ['module-text', 'textHeuristics'],
  ];
  for (const [id, key] of moduleInputs) {
    const input = document.querySelector<HTMLInputElement>(`#${id}`);
    if (input) input.checked = settings.modules[key];
    bindModule(id, key);
  }

  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) {
    radio.checked = settings.mode === radio.value;
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      void setSettings({ mode: radio.value as SettingsMode }).catch((error: unknown) => {
        console.error('[SlopShield] failed to save mode', error);
      });
    });
  }

  threshold.addEventListener('input', () => {
    if (thresholdValue) thresholdValue.textContent = Number(threshold.value).toFixed(2);
  });
  threshold.addEventListener('change', () => {
    void setSettings({ threshold: Number(threshold.value) }).catch((error: unknown) => {
      console.error('[SlopShield] failed to save threshold', error);
    });
  });

  enabled.addEventListener('change', () => {
    void setSettings({ enabled: enabled.checked })
      .then((next) => renderStatus(next.enabled))
      .catch((error: unknown) => {
        console.error('[SlopShield] failed to persist master toggle', error);
      });
  });

  openOptions?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });
}

void init().catch((error: unknown) => {
  console.error('[SlopShield] popup init failed', error);
});
