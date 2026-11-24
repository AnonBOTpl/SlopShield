/**
 * Layer 2 text inference with Transformers.js (SPEC §2.3 4a, M4-T0 verified).
 *
 * Model: onnx-community/tmr-ai-text-detector-ONNX (MIT, RoBERTa-base, English
 * only), dtype q8, truncation 512. WebGPU is tried first and any failure falls
 * back to single-thread WASM. Files are cached by Transformers.js in the Cache
 * API on first use; nothing downloads at install time.
 */
import { env, pipeline } from '@huggingface/transformers';
import type { TextClassificationPipeline } from '@huggingface/transformers';
import type { Verdict } from '../shared/types';
import { configureOnnxRuntime } from './ort-env';

const MODEL_ID = 'onnx-community/tmr-ai-text-detector-ONNX';
const INFER_TIMEOUT_MS = 15_000;
const LOAD_TIMEOUT_MS = 120_000;
const MAX_TOKENS = 512;

export type TextBackend = 'webgpu' | 'wasm';

export type TextStatus = {
  state: 'idle' | 'downloading' | 'ready' | 'error';
  progress?: number;
  error?: string;
  backend: TextBackend | null;
  loaded: boolean;
};

let classifier: TextClassificationPipeline | null = null;
let classifierPromise: Promise<TextClassificationPipeline> | null = null;
let backend: TextBackend | null = null;
let status: TextStatus = { state: 'idle', backend: null, loaded: false };

configureOnnxRuntime();

export function getTextStatus(): TextStatus {
  return { ...status, backend, loaded: status.state === 'ready' };
}

function withTimeout<T>(promise: Promise<T>, ms: number, reason: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(reason)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  }) as Promise<T>;
}

type ProgressInfo = { status?: string; progress?: number };

async function createClassifier(
  onProgress?: (progress: number) => void,
): Promise<TextClassificationPipeline> {
  const progressCallback = (info: ProgressInfo): void => {
    if (info.status !== 'progress' || typeof info.progress !== 'number') return;
    const value = Math.min(1, Math.max(0, info.progress / 100));
    status = { state: 'downloading', progress: value, backend, loaded: false };
    onProgress?.(value);
  };

  const options = { dtype: 'q8' as const, progress_callback: progressCallback };

  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const created = (await withTimeout(
        pipeline('text-classification', MODEL_ID, { ...options, device: 'webgpu' }),
        LOAD_TIMEOUT_MS,
        'text:timeout',
      )) as TextClassificationPipeline;
      backend = 'webgpu';
      return created;
    } catch (error) {
      console.warn('[SlopShield] WebGPU text init failed, using wasm:', error);
    }
  }

  const created = (await withTimeout(
    pipeline('text-classification', MODEL_ID, { ...options, device: 'wasm' }),
    LOAD_TIMEOUT_MS,
    'text:timeout',
  )) as TextClassificationPipeline;
  backend = 'wasm';
  return created;
}

async function ensureClassifier(onProgress?: (progress: number) => void): Promise<TextClassificationPipeline> {
  if (classifier) return classifier;
  if (classifierPromise) return classifierPromise;

  status = { state: 'downloading', progress: 0, backend, loaded: false };
  classifierPromise = (async () => {
    const created = await createClassifier(onProgress);
    classifier = created;
    status = { state: 'ready', progress: 1, backend, loaded: true };
    return created;
  })();

  try {
    return await classifierPromise;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'text-load-failed';
    status = { state: 'error', error: message, backend, loaded: false };
    throw error;
  } finally {
    classifierPromise = null;
  }
}

/** Explicit user opt-in: warm the pipeline so Transformers.js caches the files. */
export async function downloadTextModel(onProgress?: (progress: number) => void): Promise<void> {
  await ensureClassifier(onProgress);
}

function aiScore(output: unknown): number {
  const list = (Array.isArray(output) ? output : [output]) as { label?: string; score?: number }[];
  const match = list.find((entry) => {
    const label = (entry.label ?? '').toLowerCase();
    return label === 'ai' || label === 'label_1';
  });
  return typeof match?.score === 'number' ? match.score : 0;
}

export async function analyzeText(text: string, threshold: number): Promise<Verdict> {
  try {
    const active = await withTimeout(ensureClassifier(), LOAD_TIMEOUT_MS, 'text:timeout');
    const output = await withTimeout(
      Promise.resolve(
        active(text, { truncation: true, max_length: MAX_TOKENS } as Record<string, unknown>),
      ),
      INFER_TIMEOUT_MS,
      'onnx:timeout',
    );

    const score = aiScore(output);
    return {
      label: score >= threshold ? 'ai' : 'human',
      score,
      layer: 2,
      reason: `onnx:text:${backend ?? 'wasm'}`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'onnx:error';
    if (message === 'onnx:timeout' || message === 'text:timeout') {
      return { label: 'unknown', score: 0, layer: 2, reason: 'onnx:timeout' };
    }
    console.warn('[SlopShield] text inference failed:', message);
    return { label: 'unknown', score: 0, layer: 2, reason: 'onnx:error' };
  }
}

export async function clearTextCache(): Promise<void> {
  classifier?.dispose?.();
  classifier = null;
  backend = null;
  status = { state: 'idle', backend: null, loaded: false };
  if (typeof caches !== 'undefined') await caches.delete(env.cacheKey ?? 'transformers-cache');
}
