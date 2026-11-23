import { describe, expect, it } from 'vitest';
import { detectLanguage } from '../src/modules/language-detect';
import { scoreTextHeuristics } from '../src/modules/text-heuristics';

const HUMAN_PL = `Wczoraj wróciłem z warsztatów stolarskich w Przemyślu. Przez trzy dni uczyliśmy się robić
proste połączenia na czopy. Mistrz pokazywał, jak ostrzyć dłuto, a my próbowaliśmy na skrawkach
sosny. Najtrudniejsze okazało się trzymanie kąta, ale po kilku godzinach szło już gładko.
Wróciłem z jedną szafką, która krzywo stoi, ale cieszy jak mało co.`;

const AI_PL_TEMPLATE = `# Wprowadzenie
W dzisiejszym świecie sztuczna inteligencja zmienia wszystko.
# Kluczowe korzyści
**Wydajność:** automatyzacja zadań
- ✅ Szybsze procesy
- 🚀 Łatwe wdrożenie
- 📌 Mniej błędów
**Dokładność:** mniej błędów
**Skalowalność:** łatwe wdrożenie
Podsumowując, warto zauważyć, że kompleksowe podejście jest kluczowe.
Ponadto dodatkowo co więcej rozwiązanie jest niezwykle ważne.`;

const AI_EN_TEMPLATE = `# Introduction
In today's world, artificial intelligence is changing everything.
# Key benefits
**Efficiency:** task automation
**Accuracy:** fewer mistakes
**Scalability:** easy rollout
In conclusion, it's important to note that a robust solution is a game-changer.
Furthermore, moreover, additionally this approach unlocks the landscape of work.`;

describe('detectLanguage', () => {
  it('detects Polish and English prose', () => {
    expect(detectLanguage(HUMAN_PL)).toBe('pl');
    expect(detectLanguage('The quick brown fox is in the garden and it was not there before.')).toBe('en');
  });

  it('returns unknown for very short or ambiguous input', () => {
    expect(detectLanguage('ok')).toBe('unknown');
    expect(detectLanguage('123 456')).toBe('unknown');
  });
});

describe('scoreTextHeuristics', () => {
  it('keeps ordinary human prose below the 0.45 floor', () => {
    expect(scoreTextHeuristics(HUMAN_PL, 'pl').score).toBeLessThan(0.45);
  });

  it('does not let one cliché or a bare em-dash decide on its own', () => {
    expect(scoreTextHeuristics('Podsumowując, to był dobry dzień.', 'pl').score).toBeLessThan(0.45);
    expect(scoreTextHeuristics('Przyszedł — usiadł — milczał — wyszedł.', 'pl').score).toBeLessThan(0.45);
    expect(scoreTextHeuristics('Warto zauważyć, że pada deszcz.', 'pl').score).toBeLessThan(0.45);
  });

  it('flags a templated Polish AI-style text', () => {
    const result = scoreTextHeuristics(AI_PL_TEMPLATE, 'pl');
    expect(result.score).toBeGreaterThanOrEqual(0.45);
    expect(result.signals).toContain('template-list');
    expect(result.signals).toContain('bullet-spam');
  });

  it('flags a templated English AI-style text', () => {
    const result = scoreTextHeuristics(AI_EN_TEMPLATE, 'en');
    expect(result.score).toBeGreaterThanOrEqual(0.45);
    expect(result.reason).toBe('heuristic:en-slop');
  });
});
