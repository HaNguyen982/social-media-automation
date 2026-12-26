import { ConfigService } from '@nestjs/config';
import { CloudflareFluxImageError, CloudflareFluxImageProvider, MAX_IMAGE_BYTES } from './cloudflare-flux-image.provider';

const png = (): Buffer => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==', 'base64');
const jpeg = (width = 2, height = 3): Buffer => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x08, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x01, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]);
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('CloudflareFluxImageProvider', () => {
  const originalFetch = globalThis.fetch;
  const values: Record<string, string> = { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'secret-token' };
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  let provider: CloudflareFluxImageProvider; let fetchMock: jest.Mock;
  beforeEach(() => { Object.keys(values).forEach(key => delete values[key]); Object.assign(values, { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_API_TOKEN: 'secret-token' }); provider = new CloudflareFluxImageProvider(config); fetchMock = jest.fn(); globalThis.fetch = fetchMock; });
  afterAll(() => { globalThis.fetch = originalFetch; });

  it('uses the default model, exact endpoint, bearer auth and minimal prompt body', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: true, result: { image: png().toString('base64') } }));
    const result = await provider.generate({ prompt: 'health scene' });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.cloudflare.com/client/v4/accounts/acct/ai/run/@cf/black-forest-labs/flux-1-schnell');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer secret-token');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ prompt: 'health scene' });
    expect(result).toMatchObject({ mimeType: 'image/png', width: 1, height: 1, byteSize: png().length, provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell' });
    expect(result.buffer.equals(png())).toBe(true);
  });
  it('uses configured model and accepts valid binary JPEG based on signature', async () => {
    values.CLOUDFLARE_IMAGE_MODEL = '@cf/test-model'; fetchMock.mockResolvedValue(new Response(jpeg(), { headers: { 'content-type': 'application/octet-stream' } }));
    await expect(provider.generate({ prompt: 'scene' })).resolves.toMatchObject({ mimeType: 'image/jpeg', width: 2, height: 3, model: '@cf/test-model' });
    expect(fetchMock.mock.calls[0][0]).toContain('/ai/run/@cf/test-model');
  });
  it('rejects invalid base64, malformed/truncated images and unsupported image formats', async () => {
    for (const image of ['not-base64!', Buffer.from([1, 2]).toString('base64'), png().subarray(0, -8).toString('base64')]) {
      fetchMock.mockResolvedValueOnce(jsonResponse({ success: true, result: { image } }));
      await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    }
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: true, result: { image: 'e30=' } }));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toBeInstanceOf(CloudflareFluxImageError);
  });
  it('rejects images above the total pixel limit and malformed JPEG scan boundaries', async () => {
    fetchMock.mockResolvedValueOnce(new Response(jpeg(4096, 4096), { headers: { 'content-type': 'image/jpeg' } }));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    const malformed = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, 0x03, 0x00, 0x02, 0x01, 0xff, 0xda, 0x00, 0xff]);
    fetchMock.mockResolvedValueOnce(new Response(malformed, { headers: { 'content-type': 'image/jpeg' } }));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
  });
  it('rejects oversized declared and streamed payloads', async () => {
    fetchMock.mockResolvedValueOnce(new Response('x', { headers: { 'content-type': 'image/png', 'content-length': String(MAX_IMAGE_BYTES + 1) } }));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' });
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(MAX_IMAGE_BYTES + 1)); controller.close(); } });
    fetchMock.mockResolvedValueOnce(new Response(stream, { headers: { 'content-type': 'image/png' } }));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'IMAGE_TOO_LARGE' });
  });
  it('rejects Cloudflare error envelopes without exposing provider text', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ success: false, errors: [{ message: 'sensitive' }] }));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toThrow(/API_ERROR/);
  });
  it.each([[429, 'RATE_LIMITED'], [401, 'AUTHENTICATION'], [403, 'AUTHENTICATION'], [500, 'HTTP_ERROR']] as const)('maps HTTP %s to safe code', async (status, code) => {
    fetchMock.mockResolvedValue(new Response('sensitive response body', { status }));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code, status });
  });
  it('rejects missing credentials without making a request', async () => {
    delete values.CLOUDFLARE_API_TOKEN;
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'MISSING_CREDENTIALS' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('times out both while waiting for headers and while reading a body; does not retry', async () => {
    values.CLOUDFLARE_IMAGE_TIMEOUT_MS = '100';
    fetchMock.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'TIMEOUT' });
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers({ 'content-type': 'image/png' }), body: new ReadableStream({ pull: () => new Promise(() => {}) }) });
    await expect(provider.generate({ prompt: 'scene' })).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
