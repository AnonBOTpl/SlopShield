/**
 * Layer 1 PL/EN text heuristics (SPEC §2.3, §3 Layer 1).
 *
 * Every signal is weak on its own: a single cliché, a bare Polish em-dash or
 * one bullet list cannot push a text over the 0.45 floor. The score grows only
 * when several structural tells appear together.
 */
import type { DetectedLanguage } from './language-detect';

export type HeuristicSignal =
  | 'cliche'
  | 'template-list'
  | 'bullet-spam'
  | 'numbered-list'
  | 'uniform-sentences'
  | 'transition-stack'
  | 'headings'
  | 'em-dash'
  | 'colon-density';

export type HeuristicResult = {
  score: number;
  reason: string;
  signals: HeuristicSignal[];
};

const PL_CLICHES = [
  'podsumowując',
  'warto zauważyć',
  'warto podkreślić',
  'w dzisiejszym świecie',
  'w dzisiejszych czasach',
  'w erze cyfrowej',
  'kluczowe jest',
  'kluczowe wnioski',
  'niezwykle ważne',
  'kompleksowe podejście',
  'dynamicznie rozwijając',
  'nieustannie ewoluuje',
  'głębokie zrozumienie',
  'ostatecznie',
  'w efekcie',
];

const EN_CLICHES = [
  'in conclusion',
  'in summary',
  "it's important to note",
  'it is important to note',
  "in today's world",
  'delve into',
  "let's dive in",
  'a testament to',
  'navigating the',
  'landscape of',
  'comprehensive approach',
  'key takeaways',
  'unlock the',
  'game-changer',
  'seamless',
  'robust solution',
  'overall',
];

const TRANSITIONS = [
  'ponadto',
  'co więcej',
  'dodatkowo',
  'furthermore',
  'moreover',
  'additionally',
  'in addition',
];

const EMOJI_BULLET = /^\s*(?:[-*•✅🔥👉📌✨🚀💡⚠️🎯🔹🔸])\s+/gmu;
const NUMBERED_ITEM = /^\s*\d+[.)]\s+/gmu;
const BOLD_TEMPLATE = /\*\*[^*\n]{2,40}(?::\*\*|\*\*\s*:)/gu;
const HEADING = /^#{1,3}\s+\S/gmu;

function countMatches(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

function sentenceLengths(text: string): number[] {
  return text
    .split(/[.!?…]+/)
    .map((sentence) => (sentence.trim().match(/[\p{L}\p{N}]+/gu) ?? []).length)
    .filter((length) => length > 0);
}

function coefficientOfVariation(values: number[]): number {
  if (values.length < 2) return Number.POSITIVE_INFINITY;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (mean === 0) return Number.POSITIVE_INFINITY;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance) / mean;
}

/**
 * Scores a text for AI-slop tells. Returns 0.00–0.95; the funnel compares the
 * result with the 0.45 floor and the user threshold.
 */
export function scoreTextHeuristics(text: string, lang: DetectedLanguage): HeuristicResult {
  const normalized = text.toLowerCase();
  const signals: HeuristicSignal[] = [];
  let score = 0;

  const cliches = lang === 'en' ? EN_CLICHES : PL_CLICHES;
  const clicheHits = cliches.filter((phrase) => normalized.includes(phrase)).length;
  if (clicheHits > 0) {
    signals.push('cliche');
    score += Math.min(clicheHits * 0.1, 0.4);
  }

  const boldTemplates = countMatches(text, BOLD_TEMPLATE);
  if (boldTemplates >= 2) {
    signals.push('template-list');
    score += 0.2;
  }

  const bullets = countMatches(text, EMOJI_BULLET);
  if (bullets >= 3) {
    signals.push('bullet-spam');
    score += bullets >= 5 ? 0.22 : 0.15;
  }

  if (countMatches(text, NUMBERED_ITEM) >= 4) {
    signals.push('numbered-list');
    score += 0.12;
  }

  const lengths = sentenceLengths(text);
  if (lengths.length >= 5 && coefficientOfVariation(lengths) < 0.35) {
    signals.push('uniform-sentences');
    score += 0.15;
  }

  const transitions = TRANSITIONS.filter((phrase) => normalized.includes(phrase)).length;
  if (transitions >= 2) {
    signals.push('transition-stack');
    score += 0.12;
  }

  if (countMatches(text, HEADING) >= 2) {
    signals.push('headings');
    score += 0.08;
  }

  const emDashes = countMatches(text, /—/gu);
  if (emDashes >= 3 && text.length > 300) {
    signals.push('em-dash');
    score += 0.05;
  }

  if (countMatches(text, /:/gu) >= 5 && text.split('\n').length >= 6) {
    signals.push('colon-density');
    score += 0.06;
  }

  const clamped = Math.min(0.95, Math.round(score * 100) / 100);
  const suffix = lang === 'en' ? 'en' : 'pl';
  return {
    score: clamped,
    reason: clamped >= 0.45 ? `heuristic:${suffix}-slop` : `heuristic:${suffix}-weak`,
    signals,
  };
}
