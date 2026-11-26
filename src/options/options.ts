import {
  getAisListCache,
  getManualBlocklist,
  getStats,
  getWhitelist,
  getXSlopCache,
} from '../shared/storage';
import { sortedStatsEntries, statsModuleLabel } from '../shared/stats-display';
import type {
  AddWhitelistMessage,
  ForceRefreshAisListResponse,
  ForceRefreshXSlopResponse,
  OkResponse,
  RemoveManualBlockMessage,
  RemoveWhitelistMessage,
  ResetStatsMessage,
} from '../shared/messages';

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

function message(key: string): string {
  return chrome.i18n.getMessage(key);
}

async function renderAisList(): Promise<void> {
  const info = document.querySelector<HTMLElement>('#aislist-info');
  if (!info) return;
  const cache = await getAisListCache();

  if (!cache) {
    info.textContent = message('optionsNoData');
    return;
  }

  const updated = cache.updatedAt ? new Date(cache.updatedAt).toLocaleString() : '—';
  const lines = [
    `${message('optionsAislistCount')}: ${cache.count}`,
    `${message('optionsAislistUpdated')}: ${updated}`,
  ];
  if (cache.lastError) lines.push(`${message('optionsAislistError')}: ${cache.lastError}`);
  info.textContent = lines.join(' · ');
}

async function renderXSlop(): Promise<void> {
  const info = document.querySelector<HTMLElement>('#xslop-info');
  if (!info) return;
  const cache = await getXSlopCache();

  if (!cache || cache.count === 0) {
    info.textContent = message('optionsNoData');
    if (cache?.lastError) {
      info.textContent += ` · ${message('optionsAislistError')}: ${cache.lastError}`;
      return;
    }
    return;
  }

  const updated = cache.updatedAt ? new Date(cache.updatedAt).toLocaleString() : '—';
  const lines = [
    `${message('optionsXSlopCount')}: ${cache.count}`,
    `${message('optionsAislistUpdated')}: ${updated}`,
    cache.license,
  ];
  if (cache.lastError) lines.push(`${message('optionsAislistError')}: ${cache.lastError}`);
  info.textContent = lines.join(' · ');
}

async function renderWhitelist(): Promise<void> {
  const list = document.querySelector<HTMLUListElement>('#whitelist');
  const empty = document.querySelector<HTMLElement>('#whitelist-empty');
  if (!list || !empty) return;

  const whitelist = await getWhitelist();
  list.replaceChildren();
  empty.hidden = whitelist.keys.length > 0;
  for (const key of whitelist.keys) {
    const item = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = key;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.key = key;
    remove.textContent = message('optionsWhitelistRemove');
    remove.addEventListener('click', () => {
      void removeWhitelist(key);
    });
    item.append(code, remove);
    list.append(item);
  }
}

async function removeWhitelist(key: string): Promise<void> {
  const status = document.querySelector<HTMLElement>('#whitelist-status');
  const payload: RemoveWhitelistMessage = {
    type: 'REMOVE_WHITELIST',
    target: 'background',
    key,
  };
  try {
    const response = (await chrome.runtime.sendMessage(payload)) as OkResponse;
    if (!response?.ok) throw new Error('remove-failed');
    if (status) status.textContent = message('optionsWhitelistRemoved');
    await renderWhitelist();
  } catch (error) {
    if (status) status.textContent = error instanceof Error ? error.message : 'error';
  }
}

async function resetStats(): Promise<void> {
  const status = document.querySelector<HTMLElement>('#stats-status');
  const payload: ResetStatsMessage = { type: 'RESET_STATS', target: 'background' };
  try {
    const response = (await chrome.runtime.sendMessage(payload)) as OkResponse;
    if (!response?.ok) throw new Error('reset-failed');
    if (status) status.textContent = message('optionsStatsReset');
    await renderStats();
  } catch (error) {
    if (status) status.textContent = error instanceof Error ? error.message : 'error';
  }
}

async function renderManualBlocklist(): Promise<void> {
  const list = document.querySelector<HTMLUListElement>('#manual-list');
  const empty = document.querySelector<HTMLElement>('#manual-empty');
  if (!list || !empty) return;

  const blocklist = await getManualBlocklist();
  list.replaceChildren();
  empty.hidden = blocklist.keys.length > 0;
  for (const key of blocklist.keys) {
    const item = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = key;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.key = key;
    remove.textContent = message('optionsWhitelistRemove');
    remove.addEventListener('click', () => {
      void removeManualBlock(key);
    });
    item.append(code, remove);
    list.append(item);
  }
}

async function removeManualBlock(key: string): Promise<void> {
  const status = document.querySelector<HTMLElement>('#manual-status');
  const payload: RemoveManualBlockMessage = {
    type: 'REMOVE_MANUAL_BLOCK',
    target: 'background',
    key,
  };
  try {
    const response = (await chrome.runtime.sendMessage(payload)) as OkResponse;
    if (!response?.ok) throw new Error('remove-failed');
    if (status) status.textContent = message('optionsWhitelistRemoved');
    await renderManualBlocklist();
  } catch (error) {
    if (status) status.textContent = error instanceof Error ? error.message : 'error';
  }
}

async function renderStats(): Promise<void> {
  const total = document.querySelector<HTMLElement>('#stats-total');
  const modules = document.querySelector<HTMLUListElement>('#stats-modules');
  const empty = document.querySelector<HTMLElement>('#stats-empty');
  if (!total || !modules) return;

  const stats = await getStats();
  total.textContent = `${message('optionsStatsTotal')}: ${stats.blockedTotal}`;
  modules.replaceChildren();
  for (const [name, count] of sortedStatsEntries(stats.blockedByModule)) {
    const item = document.createElement('li');
    item.textContent = `${statsModuleLabel(name)}: ${count}`;
    modules.append(item);
  }
  if (empty) empty.hidden = stats.blockedTotal > 0;
}

async function refreshAisList(): Promise<void> {
  const status = document.querySelector<HTMLElement>('#aislist-status');
  const button = document.querySelector<HTMLButtonElement>('#refresh-aislist');
  if (status) status.textContent = message('optionsRefreshing');
  if (button) button.disabled = true;

  try {
    const response = (await chrome.runtime.sendMessage({
      type: 'FORCE_REFRESH_AISLIST',
      target: 'background',
    })) as ForceRefreshAisListResponse;

    if (status) {
      status.textContent = response.ok
        ? `${message('optionsRefreshed')} (${response.count ?? 0})`
        : `${message('optionsRefreshFailed')}: ${response.error ?? ''}`;
    }
  } catch (error) {
    if (status) {
      status.textContent = `${message('optionsRefreshFailed')}: ${
        error instanceof Error ? error.message : 'error'
      }`;
    }
  } finally {
    if (button) button.disabled = false;
    await renderAisList();
  }
}

async function refreshXSlop(): Promise<void> {
  const status = document.querySelector<HTMLElement>('#xslop-status');
  const button = document.querySelector<HTMLButtonElement>('#refresh-xslop');
  if (status) status.textContent = message('optionsRefreshing');
  if (button) button.disabled = true;

  try {
    const response = (await chrome.runtime.sendMessage({
      type: 'FORCE_REFRESH_XSLOP',
      target: 'background',
    })) as ForceRefreshXSlopResponse;

    if (status) {
      status.textContent = response.ok
        ? `${message('optionsRefreshed')} (${response.count ?? 0})`
        : `${message('optionsRefreshFailed')}: ${response.error ?? ''}`;
    }
  } catch (error) {
    if (status) {
      status.textContent = `${message('optionsRefreshFailed')}: ${
        error instanceof Error ? error.message : 'error'
      }`;
    }
  } finally {
    if (button) button.disabled = false;
    await renderXSlop();
  }
}

async function addWhitelist(): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('#whitelist-input');
  const status = document.querySelector<HTMLElement>('#whitelist-status');
  if (!input) return;

  const key = input.value.trim();
  if (!key) return;

  const payload: AddWhitelistMessage = { type: 'ADD_WHITELIST', target: 'background', key };
  try {
    await chrome.runtime.sendMessage(payload);
    input.value = '';
    if (status) status.textContent = message('optionsWhitelistAdded');
    await renderWhitelist();
  } catch (error) {
    if (status) status.textContent = error instanceof Error ? error.message : 'error';
  }
}

function init(): void {
  localize();
  document.querySelector('#refresh-aislist')?.addEventListener('click', () => {
    void refreshAisList();
  });
  document.querySelector('#refresh-xslop')?.addEventListener('click', () => {
    void refreshXSlop();
  });
  document.querySelector('#whitelist-add')?.addEventListener('click', () => {
    void addWhitelist();
  });
  document.querySelector('#whitelist-input')?.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Enter') void addWhitelist();
  });
  document.querySelector('#stats-reset')?.addEventListener('click', () => {
    void resetStats();
  });

  void Promise.all([
    renderAisList(),
    renderXSlop(),
    renderWhitelist(),
    renderManualBlocklist(),
    renderStats(),
  ]).catch((error: unknown) => {
    console.error('[SlopShield] options init failed', error);
  });
}

init();
