import { ConfigService } from '@nestjs/config';
import { GeminiEmbeddingError, GeminiEmbeddingProvider } from './gemini-embedding.provider';

describe('GeminiEmbeddingProvider', () => {
  const originalFetch = globalThis.fetch;
  const values: Record<string, string> = { GEMINI_API_KEY: 'fixture-key' };
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  let provider: GeminiEmbeddingProvider;
  let fetchMock: jest.Mock;
  beforeEach(() => {
    Object.keys(values).forEach(key => delete values[key]); values.GEMINI_API_KEY = 'fixture-key';
    provider = new GeminiEmbeddingProvider(config); fetchMock = jest.fn(); globalThis.fetch = fetchMock;
  });
  afterAll(() => { globalThis.fetch = originalFetch; });
  const response = (vector: unknown) => new Response(JSON.stringify({ embedding: { values: vector } }), { status: 200 });

  it('uses configured model and gemini-embedding-2 embedContent contract without taskType', async () => {
    values.GEMINI_EMBEDDING_MODEL = 'fixture-embedding'; fetchMock.mockResolvedValue(response([0.2, 0.8]));
    await expect(provider.embed('same formatted text')).resolves.toEqual({ vector: [0.2, 0.8], dimensions: 2, model: 'fixture-embedding' });
    expect(fetchMock.mock.calls[0][0]).toContain('/models/fixture-embedding:embedContent');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ content: { parts: [{ text: 'same formatted text' }] } });
  });
  it.each([undefined, [], [1, NaN], [1, Infinity], [0, 0]])('rejects invalid vector %p', async vector => {
    fetchMock.mockResolvedValue(response(vector));
    await expect(provider.embed('text')).rejects.toMatchObject({ code: 'INVALID_VECTOR' });
  });
  it('reports missing credentials without fetch', async () => {
    delete values.GEMINI_API_KEY;
    await expect(provider.embed('text')).rejects.toMatchObject({ code: 'MISSING_CREDENTIALS' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([[429, 'RATE_LIMITED'], [403, 'AUTHENTICATION'], [500, 'HTTP_ERROR']] as const)('maps status %s safely', async (status, code) => {
    fetchMock.mockResolvedValue(new Response('sensitive provider body', { status }));
    await expect(provider.embed('text')).rejects.toMatchObject({ code, status });
  });
  it('times out while consuming a response body', async () => {
    values.GEMINI_EMBEDDING_TIMEOUT_MS = '5';
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: () => new Promise((_resolve, reject) => setTimeout(() => reject(new DOMException('aborted', 'AbortError')), 10)) });
    await expect(provider.embed('text')).rejects.toBeInstanceOf(GeminiEmbeddingError);
    await expect(provider.embed('text')).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});
