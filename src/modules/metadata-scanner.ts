/**
 * Layer 1 image metadata scanner (SPEC §2.4 step 3, §3 Layer 1).
 *
 * Pure byte parsing: no DOM, no network, no ONNX. The caller (offscreen
 * `image-fetcher` / `ANALYZE_IMAGE`) owns fetching and caching.
 *
 * Verdicts:
 * - strong AI marker → `'ai'`, score 0.99
 * - C2PA/JUMBF manifest without an AI claim → `'human'`, score 0.05
 * - nothing found → `'unknown'`, score 0
 */
import type { Verdict } from '../shared/types';

const XMP_JPEG_HEADER = 'http://ns.adobe.com/xap/1.0/';
const EXIF_HEADER = 'Exif\u0000\u0000';

const AI_TEXT_KEYWORDS = new Set(['parameters', 'prompt', 'workflow']);
const AI_TEXT_PATTERN =
  /comfyui|automatic1111|novelai|stable diffusion|negative prompt|sampling steps|cfg scale|steps:\s*\d+/i;
const TRAINED_PATTERN =
  /trainedalgorithmicmedia|compositewithtrainedalgorithmicmedia|c2pa\.ai_generative_training/i;

function aiVerdict(reason: string): Verdict {
  return { label: 'ai', score: 0.99, layer: 1, reason };
}

function c2paHumanVerdict(): Verdict {
  return { label: 'human', score: 0.05, layer: 1, reason: 'c2pa:provenance-present' };
}

function unknownVerdict(): Verdict {
  return { label: 'unknown', score: 0, layer: 1, reason: 'metadata:no-markers' };
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[offset + i];
    if (byte === undefined) break;
    out += String.fromCharCode(byte);
  }
  return out;
}

function latin1(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes);
}

function utf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

async function inflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data.slice().buffer as ArrayBuffer])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function hasAiText(value: string): boolean {
  return AI_TEXT_PATTERN.test(value);
}

function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP';
}

type Chunk = { type: string; data: Uint8Array };

function* pngChunks(bytes: Uint8Array): Generator<Chunk> {
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const type = ascii(bytes, offset + 4, 4);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length) return;
    yield { type, data: bytes.subarray(start, end) };
    offset = end + 4;
  }
}

type PngText = { keyword: string; text: string };

async function readPngText(type: string, data: Uint8Array): Promise<PngText | null> {
  const keywordEnd = data.indexOf(0);
  if (keywordEnd <= 0) return null;
  const keyword = ascii(data, 0, keywordEnd);

  if (type === 'tEXt') {
    return { keyword, text: latin1(data.subarray(keywordEnd + 1)) };
  }

  if (type === 'zTXt') {
    const compressed = data.subarray(keywordEnd + 2);
    const inflated = await inflate(compressed);
    return inflated ? { keyword, text: latin1(inflated) } : null;
  }

  if (type === 'iTXt') {
    const compressedFlag = data[keywordEnd + 1] ?? 0;
    const languageEnd = data.indexOf(0, keywordEnd + 3);
    if (languageEnd < 0) return null;
    const translatedEnd = data.indexOf(0, languageEnd + 1);
    if (translatedEnd < 0) return null;
    const body = data.subarray(translatedEnd + 1);
    if (compressedFlag === 1) {
      const inflated = await inflate(body);
      return inflated ? { keyword, text: utf8(inflated) } : null;
    }
    return { keyword, text: utf8(body) };
  }

  return null;
}

async function scanPng(bytes: Uint8Array): Promise<Verdict> {
  let c2pa = false;
  let c2paText = '';
  let xmp = '';

  for (const chunk of pngChunks(bytes)) {
    if (chunk.type === 'caBX') {
      c2pa = true;
      c2paText += latin1(chunk.data);
      continue;
    }

    if (chunk.type !== 'tEXt' && chunk.type !== 'zTXt' && chunk.type !== 'iTXt') continue;

    const entry = await readPngText(chunk.type, chunk.data);
    if (!entry) continue;

    if (entry.keyword === 'XML:com.adobe.xmp') {
      xmp += entry.text;
      continue;
    }

    if (AI_TEXT_KEYWORDS.has(entry.keyword.toLowerCase()) || hasAiText(entry.text)) {
      return aiVerdict('metadata:png-text');
    }
  }

  if (TRAINED_PATTERN.test(xmp)) return aiVerdict('metadata:xmp-trained-algorithmic');
  if (c2pa && TRAINED_PATTERN.test(c2paText)) return aiVerdict('metadata:c2pa-ai-claim');
  if (c2pa) return c2paHumanVerdict();
  return unknownVerdict();
}

function* jpegSegments(bytes: Uint8Array): Generator<Chunk> {
  let offset = 2;
  while (offset + 2 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    let marker = bytes[offset + 1] ?? 0;
    while (marker === 0xff) {
      offset += 1;
      marker = bytes[offset + 1] ?? 0;
    }
    offset += 2;

    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    if (offset + 2 > bytes.length) return;
    const length = ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
    if (length < 2 || offset + length > bytes.length) return;

    yield { type: marker.toString(16), data: bytes.subarray(offset + 2, offset + length) };
    offset += length;
    if (marker === 0xda) return;
  }
}

async function scanJpeg(bytes: Uint8Array): Promise<Verdict> {
  let c2pa = false;
  let c2paText = '';
  let xmp = '';
  let exifText = '';

  for (const segment of jpegSegments(bytes)) {
    const marker = Number.parseInt(segment.type, 16);
    const head = ascii(segment.data, 0, Math.min(40, segment.data.length));

    if (marker === 0xe1) {
      if (head.startsWith('Exif')) {
        exifText += latin1(segment.data.subarray(EXIF_HEADER.length));
      } else if (head.startsWith(XMP_JPEG_HEADER)) {
        xmp += utf8(segment.data.subarray(XMP_JPEG_HEADER.length + 1));
      }
      continue;
    }

    if (marker === 0xeb || marker === 0xed) {
      const payload = latin1(segment.data);
      if (/c2pa|jumb/i.test(payload) || ascii(segment.data, 0, 2) === 'JP') {
        c2pa = true;
        c2paText += payload;
      }
      continue;
    }
  }

  if (TRAINED_PATTERN.test(xmp)) return aiVerdict('metadata:xmp-trained-algorithmic');
  if (hasAiText(exifText)) return aiVerdict('metadata:exif-text');
  if (c2pa && TRAINED_PATTERN.test(c2paText)) return aiVerdict('metadata:c2pa-ai-claim');
  if (c2pa) return c2paHumanVerdict();
  return unknownVerdict();
}

function* webpChunks(bytes: Uint8Array): Generator<Chunk> {
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = ascii(bytes, offset, 4);
    const size = readU32LE(bytes, offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > bytes.length) return;
    yield { type, data: bytes.subarray(start, end) };
    offset = end + (size % 2);
  }
}

async function scanWebp(bytes: Uint8Array): Promise<Verdict> {
  let c2pa = false;
  let c2paText = '';
  let xmp = '';
  let exifText = '';

  for (const chunk of webpChunks(bytes)) {
    if (chunk.type === 'EXIF') {
      exifText += latin1(chunk.data);
      continue;
    }
    if (chunk.type === 'XMP ') {
      xmp += utf8(chunk.data);
      continue;
    }
    if (chunk.type === 'caBX' || chunk.type === 'C2PA' || chunk.type === 'jumb') {
      c2pa = true;
      c2paText += latin1(chunk.data);
    }
  }

  if (TRAINED_PATTERN.test(xmp)) return aiVerdict('metadata:xmp-trained-algorithmic');
  if (hasAiText(exifText)) return aiVerdict('metadata:exif-text');
  if (c2pa && TRAINED_PATTERN.test(c2paText)) return aiVerdict('metadata:c2pa-ai-claim');
  if (c2pa) return c2paHumanVerdict();
  return unknownVerdict();
}

/** Scans image bytes for Layer 1 provenance markers. */
export async function scanImageMetadata(bytes: Uint8Array): Promise<Verdict> {
  if (isPng(bytes)) return scanPng(bytes);
  if (isJpeg(bytes)) return scanJpeg(bytes);
  if (isWebp(bytes)) return scanWebp(bytes);
  return unknownVerdict();
}
