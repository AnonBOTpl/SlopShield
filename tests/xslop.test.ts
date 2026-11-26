import { describe, expect, it } from 'vitest';
import {
  XSLOP_ATTRIBUTION,
  XSLOP_LICENSE,
  XSLOP_SOURCE_URL,
  createXSlopCache,
  parseXSlopExport,
} from '../src/modules/xslop';

const header = { license: XSLOP_LICENSE, attribution: XSLOP_ATTRIBUTION, generated: 1 };

describe('parseXSlopExport', () => {
  it('keeps handle rows and lowercases them', () => {
    const parsed = parseXSlopExport({
      ...header,
      accounts: [{ id: 'x:@VeryAnsin_TV' }, { id: 'x:@viralops_' }],
    });
    expect(parsed.handles).toEqual(['@veryansin_tv', '@viralops_']);
  });

  it('skips numeric user-id rows, which the X adapter cannot map', () => {
    const parsed = parseXSlopExport({
      ...header,
      accounts: [{ id: 'x:u:2004632410273841153' }, { id: 'x:@ok_handle' }],
    });
    expect(parsed.handles).toEqual(['@ok_handle']);
  });

  it('removes duplicates and ignores malformed rows', () => {
    const parsed = parseXSlopExport({
      ...header,
      accounts: [
        { id: 'x:@dup' },
        { id: 'x:@dup' },
        { id: 'x:@too_long_handle_name' },
        { id: '' },
        null,
        'x:@not-an-object',
        { id: 42 },
      ],
    });
    expect(parsed.handles).toEqual(['@dup']);
  });

  it('refuses a payload without the expected licence', () => {
    expect(() => parseXSlopExport({ accounts: [], license: 'MIT' })).toThrow(
      'unexpected-license',
    );
    expect(() => parseXSlopExport({ accounts: [] })).toThrow('unexpected-license');
  });

  it('rejects malformed JSON shapes', () => {
    expect(() => parseXSlopExport(null)).toThrow('invalid-json');
    expect(() => parseXSlopExport({ license: XSLOP_LICENSE })).toThrow('invalid-json');
  });

  it('keeps the published attribution when present', () => {
    const parsed = parseXSlopExport({ ...header, accounts: [] });
    expect(parsed.attribution).toBe(XSLOP_ATTRIBUTION);
    expect(parsed.license).toBe(XSLOP_LICENSE);
  });
});

describe('createXSlopCache', () => {
  it('stores handles, count, source and licence', () => {
    const cache = createXSlopCache(['@a', '@b'], 1_700_000_000_000);
    expect(cache).toEqual({
      updatedAt: 1_700_000_000_000,
      handles: ['@a', '@b'],
      count: 2,
      sourceUrl: XSLOP_SOURCE_URL,
      license: XSLOP_LICENSE,
      attribution: XSLOP_ATTRIBUTION,
    });
  });
});
