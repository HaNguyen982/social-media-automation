import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { GeneratedImage, ImageGenerationProvider, ImageGenerationRequest } from './image-generation';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 16_000_000;
const MAX_JSON_BYTES = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 64 * 1024;
const DEFAULT_MODEL = '@cf/black-forest-labs/flux-1-schnell';

export class CloudflareFluxImageError extends Error {
  constructor(readonly code: 'MISSING_CREDENTIALS' | 'INVALID_CONFIGURATION' | 'TIMEOUT' | 'RATE_LIMITED' | 'AUTHENTICATION' | 'HTTP_ERROR' | 'API_ERROR' | 'MALFORMED_RESPONSE' | 'INVALID_IMAGE' | 'IMAGE_TOO_LARGE', readonly status?: number) {
    super(`Cloudflare image generation failed: ${code}${status ? ` (${status})` : ''}`);
    this.name = 'CloudflareFluxImageError';
  }
}

@Injectable()
export class CloudflareFluxImageProvider implements ImageGenerationProvider {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async generate(request: ImageGenerationRequest): Promise<GeneratedImage> {
    const accountId = this.config.get<string>('CLOUDFLARE_ACCOUNT_ID');
    const token = this.config.get<string>('CLOUDFLARE_API_TOKEN');
    if (!accountId || !token) throw new CloudflareFluxImageError('MISSING_CREDENTIALS');
    if (!/^[\w-]+$/.test(accountId)) throw new CloudflareFluxImageError('INVALID_CONFIGURATION');
    const model = this.config.get<string>('CLOUDFLARE_IMAGE_MODEL') || DEFAULT_MODEL;
    if (!/^@cf\/[a-zA-Z0-9._/-]+$/.test(model) || model.includes('..')) throw new CloudflareFluxImageError('INVALID_CONFIGURATION');
    const prompt = typeof request?.prompt === 'string' ? request.prompt.trim() : '';
    if (!prompt || prompt.length > 4000) throw new CloudflareFluxImageError('MALFORMED_RESPONSE');
    const configuredTimeout = Number(this.config.get<string>('CLOUDFLARE_IMAGE_TIMEOUT_MS') || 120000);
    if (!Number.isInteger(configuredTimeout) || configuredTimeout < 100 || configuredTimeout > 300000) throw new CloudflareFluxImageError('INVALID_CONFIGURATION');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), configuredTimeout);
    try {
      const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, image/jpeg, image/png' },
        body: JSON.stringify({ prompt }),
      });
      if (response.status === 429) throw new CloudflareFluxImageError('RATE_LIMITED', response.status);
      if (response.status === 401 || response.status === 403) throw new CloudflareFluxImageError('AUTHENTICATION', response.status);
      if (!response.ok) throw new CloudflareFluxImageError('HTTP_ERROR', response.status);

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      const bytes = await readBounded(response, contentType.includes('json') ? MAX_JSON_BYTES : MAX_IMAGE_BYTES, controller);
      if (contentType.includes('json')) {
        let payload: unknown;
        try { payload = JSON.parse(bytes.toString('utf8')); } catch { throw new CloudflareFluxImageError('MALFORMED_RESPONSE', response.status); }
        if (!payload || typeof payload !== 'object') throw new CloudflareFluxImageError('MALFORMED_RESPONSE', response.status);
        const envelope = payload as { success?: unknown; errors?: unknown; result?: { image?: unknown } };
        if (envelope.success === false || (Array.isArray(envelope.errors) && envelope.errors.length > 0)) throw new CloudflareFluxImageError('API_ERROR', response.status);
        if (typeof envelope.result?.image !== 'string') throw new CloudflareFluxImageError('MALFORMED_RESPONSE', response.status);
        const base64 = envelope.result.image;
        if (!base64 || base64.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4 || base64.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) {
          throw new CloudflareFluxImageError(base64.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4 ? 'IMAGE_TOO_LARGE' : 'INVALID_IMAGE', response.status);
        }
        const image = Buffer.from(base64, 'base64');
        if (image.toString('base64') !== base64) throw new CloudflareFluxImageError('INVALID_IMAGE', response.status);
        return inspectImage(image, model, response.status);
      }
      return inspectImage(bytes, model, response.status);
    } catch (error) {
      if (error instanceof CloudflareFluxImageError) throw error;
      if (controller.signal.aborted || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))) throw new CloudflareFluxImageError('TIMEOUT');
      throw new CloudflareFluxImageError('HTTP_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }
}

async function readBounded(response: Response, limit: number, controller: AbortController): Promise<Buffer> {
  if (!response.body) throw new CloudflareFluxImageError('MALFORMED_RESPONSE', response.status);
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw new CloudflareFluxImageError('IMAGE_TOO_LARGE', response.status);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const aborted = new Promise<never>((_resolve, reject) => controller.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      size += value.byteLength;
      if (size > limit) { controller.abort(); throw new CloudflareFluxImageError('IMAGE_TOO_LARGE', response.status); }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof CloudflareFluxImageError) throw error;
    if (controller.signal.aborted) throw new CloudflareFluxImageError('TIMEOUT');
    throw new CloudflareFluxImageError('MALFORMED_RESPONSE', response.status);
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

function inspectImage(buffer: Buffer, model: string, status?: number): GeneratedImage {
  if (buffer.length > MAX_IMAGE_BYTES) throw new CloudflareFluxImageError('IMAGE_TOO_LARGE', status);
  let mimeType: GeneratedImage['mimeType'] | undefined; let width = 0; let height = 0;
  const pngSize = pngDimensions(buffer);
  if (pngSize) {
    mimeType = 'image/png'; ({ width, height } = pngSize);
  } else if (buffer.length >= 12 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    const parsed = jpegDimensions(buffer);
    if (parsed) { mimeType = 'image/jpeg'; ({ width, height } = parsed); }
  }
  // Signature and container structure are checked here; this is not full image decoding.
  if (!mimeType || !width || !height || width > 16384 || height > 16384 || width * height > MAX_IMAGE_PIXELS) throw new CloudflareFluxImageError('INVALID_IMAGE', status);
  return { buffer, mimeType, byteSize: buffer.length, width, height, provider: 'cloudflare', model };
}

function pngDimensions(buffer: Buffer): { width: number; height: number } | undefined {
  if (buffer.length < 45 || !buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return undefined;
  let offset = 8; let width = 0; let height = 0; let sawData = false; let chunkIndex = 0;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    if (length > buffer.length - offset - 12) return undefined;
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    if (buffer.readUInt32BE(offset + 8 + length) !== pngCrc32(buffer, offset + 4, offset + 8 + length)) return undefined;
    if (chunkIndex === 0) {
      if (type !== 'IHDR' || length !== 13) return undefined;
      width = buffer.readUInt32BE(offset + 8); height = buffer.readUInt32BE(offset + 12);
    } else if (type === 'IHDR') return undefined;
    if (type === 'IDAT') sawData = sawData || length > 0;
    offset += length + 12; chunkIndex++;
    if (type === 'IEND') return length === 0 && sawData && offset === buffer.length ? { width, height } : undefined;
  }
  return undefined;
}

function pngCrc32(buffer: Buffer, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let index = start; index < end; index++) {
    crc ^= buffer[index];
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function jpegDimensions(buffer: Buffer): { width: number; height: number } | undefined {
  let offset = 2; let width = 0; let height = 0; let sawScan = false;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) return undefined;
    while (buffer[offset] === 0xff) offset++;
    const marker = buffer[offset++];
    if (marker === 0xd9) return sawScan && width && height && offset === buffer.length ? { width, height } : undefined;
    if (marker === 0xda) {
      if (offset + 2 > buffer.length) return undefined;
      const length = buffer.readUInt16BE(offset);
      if (length < 2 || offset + length > buffer.length) return undefined;
      sawScan = true; offset += length; break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buffer.length) return undefined;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) return undefined;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 7) return undefined;
      height = buffer.readUInt16BE(offset + 3); width = buffer.readUInt16BE(offset + 5);
    }
    offset += length;
  }
  if (!sawScan) return undefined;
  // Entropy data may contain escaped FF bytes; require a terminal EOI marker.
  if (buffer.length < 2 || buffer[buffer.length - 2] !== 0xff || buffer[buffer.length - 1] !== 0xd9) return undefined;
  return width && height ? { width, height } : undefined;
}
