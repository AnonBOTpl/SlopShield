/**
 * Display helpers for `Stats.blockedByModule`.
 *
 * Module keys are the ones adapters pass to `INCREMENT_STATS` (`youtube`,
 * `google`, `x`, `reddit`, `facebook`). Unknown keys still render, after the
 * known ones, using the raw key so a future adapter is never hidden.
 */

export const STATS_MODULE_LABEL_KEYS: Record<string, string> = {
  youtube: 'statYoutube',
  google: 'statGoogle',
  x: 'statX',
  reddit: 'statReddit',
  facebook: 'statFacebook',
};

const MODULE_ORDER = Object.keys(STATS_MODULE_LABEL_KEYS);

/** Non-zero entries, known modules first in a fixed order, then alphabetical. */
export function sortedStatsEntries(byModule: Record<string, number>): [string, number][] {
  const rank = (name: string): number => {
    const index = MODULE_ORDER.indexOf(name);
    return index === -1 ? MODULE_ORDER.length : index;
  };

  return Object.entries(byModule)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

export function statsModuleLabel(name: string): string {
  const key = STATS_MODULE_LABEL_KEYS[name];
  const translated =
    key && typeof chrome !== 'undefined' && chrome.i18n ? chrome.i18n.getMessage(key) : '';
  return translated || name;
}
