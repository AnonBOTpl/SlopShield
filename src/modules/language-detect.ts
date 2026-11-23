/**
 * Lightweight PL/EN/unknown detector (SPEC §2.3 step 0).
 *
 * Pure and dependency-free: stopword hits plus Polish diacritics. Short or
 * mixed samples return `'unknown'`, which the funnel treats as Polish.
 */
export type DetectedLanguage = 'pl' | 'en' | 'unknown';

const PL_STOPWORDS = new Set([
  'nie',
  'się',
  'jest',
  'że',
  'to',
  'na',
  'w',
  'z',
  'do',
  'i',
  'o',
  'jak',
  'ale',
  'po',
  'za',
  'od',
  'przez',
  'dla',
  'tym',
  'tego',
  'są',
  'był',
  'była',
  'być',
  'można',
  'już',
  'tylko',
  'bardzo',
  'który',
  'która',
  'które',
  'także',
  'oraz',
  'gdy',
  'gdzie',
  'kiedy',
  'dlatego',
  'jednak',
  'więc',
  'żeby',
  'aby',
  'czy',
  'ten',
  'ta',
  'te',
  'ich',
  'jego',
  'jej',
  'mnie',
  'nas',
  'was',
  'swoje',
  'wszystko',
  'coś',
  'nic',
  'ktoś',
  'przez',
  'między',
  'pod',
  'nad',
  'bez',
]);

const EN_STOPWORDS = new Set([
  'the',
  'and',
  'is',
  'are',
  'was',
  'were',
  'of',
  'to',
  'in',
  'for',
  'on',
  'with',
  'that',
  'this',
  'it',
  'as',
  'at',
  'be',
  'by',
  'from',
  'or',
  'an',
  'but',
  'not',
  'you',
  'we',
  'they',
  'he',
  'she',
  'have',
  'has',
  'had',
  'will',
  'would',
  'can',
  'could',
  'should',
  'about',
  'into',
  'than',
  'then',
  'there',
  'their',
  'our',
  'your',
  'my',
  'me',
  'i',
]);

const PL_DIACRITICS = /[ąćęłńóśźż]/gi;

function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function detectLanguage(text: string): DetectedLanguage {
  const tokens = words(text);
  if (tokens.length < 3) return 'unknown';

  let plHits = 0;
  let enHits = 0;
  for (const token of tokens) {
    if (PL_STOPWORDS.has(token)) plHits += 1;
    if (EN_STOPWORDS.has(token)) enHits += 1;
  }

  const diacritics = (text.match(PL_DIACRITICS) ?? []).length;
  const plScore = plHits + Math.min(diacritics, 5) * 0.5;
  const enScore = enHits;

  if (plScore >= 2 && plScore > enScore) return 'pl';
  if (enScore >= 2 && enScore > plScore) return 'en';
  if (diacritics >= 3 && enScore === 0) return 'pl';
  return 'unknown';
}
