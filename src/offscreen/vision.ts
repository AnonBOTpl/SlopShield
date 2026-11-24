/**
 * Layer 2 vision inference (SPEC §2.4, M4-T0 verified model).
 *
 * Model: PatrickKillinni/clearsnap-detector `clearsnap_detector_v2_int8.onnx`
 * (Apache-2.0). Input float32 [1,3,256,256], RGB, ImageNet mean/std; output
 * logits [1,2] where index 0 = artificial, 1 = real.
 *
 * The model is downloaded lazily into the Cache API, never at install time.
 * WebGPU is tried first and any failure falls back to single-thread WASM.
 */
import * as ort from 'onnxruntime-web';
import type { Verdict } from '../shared/types';
import { configureOnnxRuntime } from './ort-env';

const MODEL_URL =
  'https://huggingface.co/PatrickKillinni/clearsnap-detector/resolve/main/clearsnap_detector_v2_int8.onnx';
const CACHE_NAME = 'slopshield-models-v1';
const INPUT_SIZE = 256;
const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;
const INFER_TIMEOUT_MS = 15_000;
const SESSION_TIMEOUT_MS = 30_000;

export type VisionBackend = 'webgpu' | 'wasm';

export type VisionStatus = {
  state: 'idle' | 'downloading' | 'ready' | 'error';
  progress?: number;
  error?: string;
  backend: VisionBackend | null;
  loaded: boolean;
};

let session: ort.InferenceSession | null = null;
let sessionPromise: Promise<ort.InferenceSession> | null = null;
let backend: VisionBackend | null = null;
let status: VisionStatus = { state: 'idle', backend: null, loaded: false };

configureOnnxRuntime();

export function getVisionStatus(): VisionStatus {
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

async function readCachedModel(): Promise<ArrayBuffer | null> {
  if (typeof caches === 'undefined') return null;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(MODEL_URL);
  return cached ? cached.arrayBuffer() : null;
}

export async function isVisionModelCached(): Promise<boolean> {
  return (await readCachedModel()) !== null;
}

/** Lazy download into the Cache API with progress 0..1. */
export async function downloadVisionModel(
  onProgress?: (progress: number) => void,
): Promise<void> {
  if (await isVisionModelCached()) {
    status = { state: 'ready', progress: 1, backend, loaded: status.loaded };
    return;
  }

  status = { state: 'downloading', progress: 0, backend, loaded: false };
  try {
    const response = await fetch(MODEL_URL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const total = Number(response.headers.get('content-length') ?? 0);
    const reader = response.body?.getReader();
    if (!reader) throw new Error('no-body');

    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      const progress = total > 0 ? Math.min(1, received / total) : 0;
      status = { state: 'downloading', progress, backend, loaded: false };
      onProgress?.(progress);
    }

    const bytes = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }

    const cache = await caches.open(CACHE_NAME);
    await cache.put(MODEL_URL, new Response(bytes.buffer as ArrayBuffer));
    status = { state: 'ready', progress: 1, backend, loaded: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'download-failed';
    status = { state: 'error', error: message, backend, loaded: false };
    throw error;
  }
}

async function createSession(bytes: ArrayBuffer): Promise<ort.InferenceSession> {
  const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;

  if (hasWebGpu) {
    try {
      const created = await withTimeout(
        ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] }),
        SESSION_TIMEOUT_MS,
        'onnx:timeout',
      );
      backend = 'webgpu';
      return created;
    } catch (error) {
      console.warn('[SlopShield] WebGPU vision init failed, using wasm:', error);
    }
  }

  const created = await withTimeout(
    ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }),
    SESSION_TIMEOUT_MS,
    'onnx:timeout',
  );
  backend = 'wasm';
  return created;
}

async function ensureSession(): Promise<ort.InferenceSession> {
  if (session) return session;
  if (sessionPromise) return sessionPromise;

  sessionPromise = (async () => {
    const bytes = await readCachedModel();
    if (!bytes) throw new Error('onnx:models-missing');
    const created = await createSession(bytes);
    session = created;
    status = { state: 'ready', progress: 1, backend, loaded: true };
    return created;
  })();

  try {
    return await sessionPromise;
  } finally {
    sessionPromise = null;
  }
}

function softmax2(values: Float32Array): [number, number] {
  const max = Math.max(values[0] ?? 0, values[1] ?? 0);
  const first = Math.exp((values[0] ?? 0) - max);
  const second = Math.exp((values[1] ?? 0) - max);
  const sum = first + second || 1;
  return [first / sum, second / sum];
}

async function toTensor(bytes: Uint8Array): Promise<ort.Tensor> {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const bitmap = await createImageBitmap(new Blob([buffer]));
  const canvas = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    bitmap.close();
    throw new Error('canvas-unavailable');
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, INPUT_SIZE, INPUT_SIZE);
  bitmap.close();

  const { data } = context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);
  const plane = INPUT_SIZE * INPUT_SIZE;
  const values = new Float32Array(plane * 3);

  for (let index = 0; index < plane; index += 1) {
    const base = index * 4;
    const red = (data[base] ?? 0) / 255;
    const green = (data[base + 1] ?? 0) / 255;
    const blue = (data[base + 2] ?? 0) / 255;
    values[index] = (red - MEAN[0]) / STD[0];
    values[plane + index] = (green - MEAN[1]) / STD[1];
    values[plane * 2 + index] = (blue - MEAN[2]) / STD[2];
  }

  return new ort.Tensor('float32', values, [1, 3, INPUT_SIZE, INPUT_SIZE]);
}

export async function analyzeVision(bytes: Uint8Array, threshold: number): Promise<Verdict> {
  try {
    const active = await ensureSession();
    const tensor = await toTensor(bytes);
    const outputs = (await withTimeout(
      active.run({ pixel_values: tensor }),
      INFER_TIMEOUT_MS,
      'onnx:timeout',
    )) as Record<string, ort.Tensor>;

    const logits = outputs.logits ?? Object.values(outputs)[0];
    if (!logits) return { label: 'unknown', score: 0, layer: 2, reason: 'onnx:no-output' };

    const [artificial, real] = softmax2(logits.data as Float32Array);
    const score = artificial;
    void real;
    return {
      label: score >= threshold ? 'ai' : 'human',
      score,
      layer: 2,
      reason: `onnx:vision:${backend ?? 'wasm'}`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'onnx:error';
    if (message === 'onnx:models-missing' || message === 'onnx:timeout') {
      return { label: 'unknown', score: 0, layer: 2, reason: message };
    }
    console.warn('[SlopShield] vision inference failed:', message);
    return { label: 'unknown', score: 0, layer: 2, reason: 'onnx:error' };
  }
}

export async function clearVisionCache(): Promise<void> {
  session?.release?.();
  session = null;
  backend = null;
  status = { state: 'idle', backend: null, loaded: false };
  if (typeof caches !== 'undefined') await caches.delete(CACHE_NAME);
}
