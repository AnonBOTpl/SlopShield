/**
 * KillSlop X reply blocklist (SPEC §3 Layer 0).
 *
 * Verified 2026-11-26 (docs/FINDINGS.md): `export/x-accounts.json` is a JSON
 * object with `license: "CC-BY-SA-4.0"`, `attribution`, and `accounts` rows
 * whose `id` is either `x:@handle` or `x:u:<numeric id>`. The adapter only sees
 * handles in the X DOM, so `x:u:` rows are skipped. The dataset is never
 * committed; `background.ts` fetches it at runtime.
 */
import type { XSlopCache } from '../shared/types';

export const XSLOP_SOURCE_URL = 'https://api.killslop.app/api/v1/export/x-accounts.json';
export const XSLOP_SYNC_ALARM = 'xslop-sync';
export const XSLOP_SYNC_PERIOD_MINUTES = 6 * 60;
export const XSLOP_LICENSE = 'CC-BY-SA-4.0';
export const XSLOP_ATTRIBUTION = 'KillSlop (https://killslop.app)';

/** X handles are 1-15 characters of letters, digits and underscore. */
const HANDLE_PATTERN = /^x:@([A-Za-z0-9_]{1,15})$/;

export type ParsedXSlopExport = {
  handles: string[];
  license: string;
  attribution: string;
};

/**
 * Parses the KillSlop X export into normalized `@handle` keys.
 *
 * Throws on a missing/other licence so a silently relicensed source cannot be
 * cached, and on malformed JSON. `x:u:<id>` rows are skipped: the X adapter
 * cannot map a numeric id to a handle without an extra request.
 */
export function parseXSlopExport(raw: unknown): ParsedXSlopExport {
  if (typeof raw !== 'object' || raw === null) throw new Error('invalid-json');

  const source = raw as { accounts?: unknown; license?: unknown; attribution?: unknown };
  if (source.license !== XSLOP_LICENSE) throw new Error('unexpected-license');
  if (!Array.isArray(source.accounts)) throw new Error('invalid-json');

  const handles = new Set<string>();
  for (const row of source.accounts) {
    const id = (row as { id?: unknown } | null)?.id;
    if (typeof id !== 'string') continue;
    const match = HANDLE_PATTERN.exec(id);
    if (match?.[1]) handles.add(`@${match[1].toLowerCase()}`);
  }

  return {
    handles: [...handles],
    license: XSLOP_LICENSE,
    attribution:
      typeof source.attribution === 'string' && source.attribution.trim()
        ? source.attribution
        : XSLOP_ATTRIBUTION,
  };
}

export function createXSlopCache(handles: string[], now = Date.now()): XSlopCache {
  return {
    updatedAt: now,
    handles,
    count: handles.length,
    sourceUrl: XSLOP_SOURCE_URL,
    license: XSLOP_LICENSE,
    attribution: XSLOP_ATTRIBUTION,
  };
}
