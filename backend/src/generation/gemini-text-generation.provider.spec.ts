import { ConfigService } from '@nestjs/config';
import { GeminiGenerationError, GeminiTextGenerationProvider } from './gemini-text-generation.provider';

describe('GeminiTextGenerationProvider', () => {
  const originalFetch = globalThis.fetch;
  const configValues: Record<string, string> = { GEMINI_API_KEY: 'fixture-key' };
  let provider: GeminiTextGenerationProvider;
  let fetchMock: jest.Mock;
  const config = { get: (key: string) => configValues[key] } as unknown as ConfigService;
  const good = (overrides = {}) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: 'Title', topic: 'Topic', body: 'Body', imagePrompt: 'A balanced meal with vegetables and grains' }) }] } }], ...overrides }), { status: 200 });

  beforeEach(() => {
    for (const key of Object.keys(configValues)) delete configValues[key];
    configValues.GEMINI_API_KEY = 'fixture-key';
    provider = new GeminiTextGenerationProvider(config);
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock;
  });
  afterAll(() => { globalThis.fetch = originalFetch; });

  it.each([
    ['STANDARD', undefined, 'gemini-3.5-flash-lite'],
    ['ADVANCED', 'ADVANCED', 'gemini-3.8-flash'],
  ] as const)('selects %s tier model', async (_label, tier, model) => {
    fetchMock.mockResolvedValue(good());
    const result = await provider.generate({ topic: 'Topic', instructions: 'Write' }, tier);
    expect(result.metadata).toMatchObject({ provider: 'gemini', model, tier: tier ?? 'STANDARD' });
  });

  it('uses environment model overrides and propagates knowledge context and provenance', async () => {
    configValues.GEMINI_STANDARD_MODEL = 'custom-model';
    fetchMock.mockResolvedValue(good({ usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7, totalTokenCount: 18 } }));
    const result = await provider.generate({ topic: 'Topic', instructions: 'Use context', knowledgeContext: ['fixture knowledge'], provenance: [{ id: 'k1', revision: 'r1' }] });
    expect(result.metadata).toMatchObject({ model: 'custom-model', usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18 } });
    const request = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(JSON.parse(request.contents[0].parts[0].text)).toMatchObject({ knowledgeContext: ['fixture knowledge'], provenance: [{ id: 'k1', revision: 'r1' }] });
    expect(request.generationConfig.responseMimeType).toBe('application/json');
  });

  it('uses the advanced model environment override', async () => {
    configValues.GEMINI_ADVANCED_MODEL = 'custom-advanced';
    fetchMock.mockResolvedValue(good());
    const result = await provider.generate({ topic: 'Topic', instructions: 'Write' }, 'ADVANCED');
    expect(result.metadata.model).toBe('custom-advanced');
  });

  it('returns validated structured output without approval or medical verification', async () => {
    fetchMock.mockResolvedValue(good());
    const result = await provider.generate({ topic: 'Topic', instructions: 'Write' });
    expect(result.content).toEqual({ title: 'Title', topic: 'Topic', body: 'Body', imagePrompt: 'A balanced meal with vegetables and grains' });
    expect(result).not.toHaveProperty('medicalReview');
    expect(result).not.toHaveProperty('reviewStatus');
    expect(result.metadata).not.toHaveProperty('usage');
  });

  it('rejects malformed payloads and invalid or empty output', async () => {
    fetchMock.mockResolvedValue(new Response('no json', { status: 200 }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ candidates: [] }), { status: 200 }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'EMPTY_OUTPUT' });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{bad}' }] } }] }), { status: 200 }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"title":"","topic":"T","body":"B"}' }] } }] }), { status: 200 }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it('reports missing credentials without making a request', async () => {
    delete configValues.GEMINI_API_KEY;
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toBeInstanceOf(GeminiGenerationError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([[429, 'RATE_LIMITED'], [401, 'AUTHENTICATION'], [403, 'AUTHENTICATION'], [503, 'HTTP_ERROR']] as const)('maps HTTP %s', async (status, code) => {
    fetchMock.mockResolvedValue(new Response('', { status }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code });
  });

  it('handles request timeout explicitly', async () => {
    configValues.GEMINI_TIMEOUT_MS = '100';
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('keeps the timeout active while reading the response body', async () => {
    configValues.GEMINI_TIMEOUT_MS = '100';
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: () => new Promise(() => {}) });
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('normalizes network failures and reports safe HTTP status metadata', async () => {
    fetchMock.mockRejectedValue(new Error('leaked request url and key'));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    fetchMock.mockResolvedValue(new Response('private body', { status: 503 }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'HTTP_ERROR', status: 503 });
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.not.toThrow('private body');
  });

  it('rejects blocked and unsuccessful Gemini candidates', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200 }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'BLOCKED' });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"title":"T"}' }] } }] }), { status: 200 }));
    await expect(provider.generate({ topic: 'T', instructions: 'I' })).rejects.toMatchObject({ code: 'INCOMPLETE_OUTPUT' });
  });
});
