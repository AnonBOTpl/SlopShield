/**
 * Sealed PL holdout harness (AGENTS.md sealed-holdout rule, M3-T10).
 *
 * Runs only through `npm run test:holdout`; `npm test` skips it. If the file is
 * absent the suite is skipped. Output is aggregates only: counts and flagged
 * `id`s split by `tricky`, never sample text.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scoreTextHeuristics } from '../src/modules/text-heuristics';

const HOLDOUT_PATH = new URL('./fixtures/text-pl-holdout.json', import.meta.url);
const THRESHOLD = 0.8;
const RUN_VIA_SCRIPT = process.env.npm_lifecycle_event === 'test:holdout';

type HoldoutSample = { id: string; text: string; tricky: boolean };

function asSample(value: unknown, index: number): HoldoutSample | null {
  if (typeof value === 'string') return { id: String(index), text: value, tricky: false };
  if (typeof value !== 'object' || value === null) return null;

  const record = value as Record<string, unknown>;
  const text = [record.text, record.content, record.body].find(
    (candidate): candidate is string => typeof candidate === 'string',
  );
  if (!text) return null;

  const id =
    typeof record.id === 'string' || typeof record.id === 'number'
      ? String(record.id)
      : String(index);
  return { id, text, tricky: record.tricky === true };
}

function parseHoldout(raw: unknown): HoldoutSample[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' && raw !== null && Array.isArray((raw as { samples?: unknown }).samples)
      ? ((raw as { samples: unknown[] }).samples)
      : [];

  return list
    .map((value, index) => asSample(value, index))
    .filter((sample): sample is HoldoutSample => sample !== null);
}

describe.skipIf(!RUN_VIA_SCRIPT || !existsSync(HOLDOUT_PATH))('sealed PL holdout', () => {
  it('reports aggregates only', () => {
    const raw: unknown = JSON.parse(readFileSync(HOLDOUT_PATH, 'utf8'));
    const samples = parseHoldout(raw);

    const flagged = samples.filter(
      (sample) => scoreTextHeuristics(sample.text, 'pl').score >= THRESHOLD,
    );
    const ids = (tricky: boolean): string[] =>
      flagged.filter((sample) => sample.tricky === tricky).map((sample) => sample.id);

    console.log(
      JSON.stringify(
        {
          total: samples.length,
          flaggedAtThreshold: flagged.length,
          threshold: THRESHOLD,
          trickyTrue: ids(true),
          trickyFalse: ids(false),
        },
        null,
        2,
      ),
    );

    expect(samples.length).toBeGreaterThan(0);
  });
});
