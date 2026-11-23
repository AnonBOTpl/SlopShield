import { describe, expect, it } from 'vitest';
import { scanImageMetadata } from '../src/modules/metadata-scanner';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const encoder = new TextEncoder();

function u32be(value: number): Uint8Array {
  return new Uint8Array([(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
}

function u32le(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff]);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = encoder.encode(type);
  const body = concat(typeBytes, data);
  return concat(u32be(data.length), body, u32be(crc32(body)));
}

function png(...chunks: Uint8Array[]): Uint8Array {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = pngChunk('IHDR', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
  const iend = pngChunk('IEND', new Uint8Array());
  return concat(signature, ihdr, ...chunks, iend);
}

function textChunk(keyword: string, text: string): Uint8Array {
  return pngChunk('tEXt', concat(encoder.encode(keyword), new Uint8Array([0]), encoder.encode(text)));
}

function xmpChunk(xml: string): Uint8Array {
  return pngChunk(
    'iTXt',
    concat(encoder.encode('XML:com.adobe.xmp'), new Uint8Array([0, 0, 0, 0, 0]), encoder.encode(xml)),
  );
}

async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Blob([encoder.encode(text)]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function jpeg(...segments: Uint8Array[]): Uint8Array {
  return concat(new Uint8Array([0xff, 0xd8]), ...segments, new Uint8Array([0xff, 0xd9]));
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2;
  return concat(new Uint8Array([0xff, marker, (length >> 8) & 0xff, length & 0xff]), payload);
}

function webp(...chunks: Uint8Array[]): Uint8Array {
  const body = concat(encoder.encode('WEBP'), ...chunks);
  return concat(encoder.encode('RIFF'), u32le(body.length), body);
}

function webpChunk(type: string, data: Uint8Array): Uint8Array {
  return concat(encoder.encode(type), u32le(data.length), data, new Uint8Array(data.length % 2));
}

describe('scanImageMetadata', () => {
  it('flags PNG tEXt parameters as AI', async () => {
    const bytes = png(textChunk('parameters', 'Steps: 30, Sampler: Euler a, CFG scale: 7'));
    const verdict = await scanImageMetadata(bytes);
    expect(verdict).toEqual({ label: 'ai', score: 0.99, layer: 1, reason: 'metadata:png-text' });
  });

  it('inflates zTXt prompt chunks', async () => {
    const compressed = await deflate('prompt: a cat, ComfyUI workflow');
    const chunk = pngChunk('zTXt', concat(encoder.encode('prompt'), new Uint8Array([0, 0]), compressed));
    const verdict = await scanImageMetadata(png(chunk));
    expect(verdict.label).toBe('ai');
  });

  it('flags XMP DigitalSourceType trainedAlgorithmicMedia', async () => {
    const xml =
      '<x:xmpmeta><rdf:Description Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/></x:xmpmeta>';
    const verdict = await scanImageMetadata(png(xmpChunk(xml)));
    expect(verdict).toEqual({
      label: 'ai',
      score: 0.99,
      layer: 1,
      reason: 'metadata:xmp-trained-algorithmic',
    });
  });

  it('treats a C2PA manifest without an AI claim as human', async () => {
    const chunk = pngChunk('caBX', encoder.encode('c2pa manifest: camera capture, no generative claim'));
    const verdict = await scanImageMetadata(png(chunk));
    expect(verdict).toEqual({ label: 'human', score: 0.05, layer: 1, reason: 'c2pa:provenance-present' });
  });

  it('flags a C2PA manifest that asserts AI generation', async () => {
    const chunk = pngChunk('caBX', encoder.encode('c2pa claim digitalSourceType trainedAlgorithmicMedia'));
    const verdict = await scanImageMetadata(png(chunk));
    expect(verdict).toEqual({ label: 'ai', score: 0.99, layer: 1, reason: 'metadata:c2pa-ai-claim' });
  });

  it('flags JPEG XMP with trainedAlgorithmicMedia', async () => {
    const xml = '<x:xmpmeta>trainedAlgorithmicMedia</x:xmpmeta>';
    const payload = concat(encoder.encode('http://ns.adobe.com/xap/1.0/\u0000'), encoder.encode(xml));
    const verdict = await scanImageMetadata(jpeg(jpegSegment(0xe1, payload)));
    expect(verdict.reason).toBe('metadata:xmp-trained-algorithmic');
  });

  it('flags WebP XMP with trainedAlgorithmicMedia', async () => {
    const verdict = await scanImageMetadata(
      webp(webpChunk('XMP ', encoder.encode('<x:xmpmeta>trainedAlgorithmicMedia</x:xmpmeta>'))),
    );
    expect(verdict.label).toBe('ai');
  });

  it('returns unknown for bytes without markers or a known format', async () => {
    expect((await scanImageMetadata(new Uint8Array([1, 2, 3]))).reason).toBe('metadata:no-markers');
    expect((await scanImageMetadata(png())).reason).toBe('metadata:no-markers');
  });
});
