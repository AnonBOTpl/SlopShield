import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectLanguage } from '../src/modules/language-detect';
import { scoreTextHeuristics } from '../src/modules/text-heuristics';

type Sample = { id: string; label: 'human' | 'ai'; text: string };
type Fixture = { language: 'pl' | 'en'; samples: Sample[] };

function load(file: string): Fixture {
  return JSON.parse(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8')) as Fixture;
}

describe.each(['text-pl.json', 'text-en.json'])('%s', (file) => {
  const fixture = load(file);
  const lang = fixture.language;
  const humans = fixture.samples.filter((sample) => sample.label === 'human');
  const aiSamples = fixture.samples.filter((sample) => sample.label === 'ai');
  const score = (sample: Sample): number => scoreTextHeuristics(sample.text, lang).score;

  it('contains at least 30 human and 30 AI samples', () => {
    expect(humans.length).toBeGreaterThanOrEqual(30);
    expect(aiSamples.length).toBeGreaterThanOrEqual(30);
  });

  it('flags no human sample at 0.80', () => {
    expect(humans.filter((sample) => score(sample) >= 0.8).map((sample) => sample.id)).toEqual([]);
  });

  it('keeps at least 95% of human samples below 0.45', () => {
    const below = humans.filter((sample) => score(sample) < 0.45).length;
    expect(below / humans.length).toBeGreaterThanOrEqual(0.95);
  });

  it('flags at least 60% of AI samples at 0.80', () => {
    const flagged = aiSamples.filter((sample) => score(sample) >= 0.8).length;
    expect(flagged / aiSamples.length).toBeGreaterThanOrEqual(0.6);
  });

  it('detects the fixture language for most samples', () => {
    const detected = fixture.samples.filter((sample) => detectLanguage(sample.text) === lang).length;
    expect(detected / fixture.samples.length).toBeGreaterThanOrEqual(0.8);
  });
});
