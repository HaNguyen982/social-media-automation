import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { GenerationTier, TextGenerationProvider, TextGenerationRequest, TextGenerationResult } from './text-generation';

type GeminiPayload = {
  candidates?: Array<{ finishReason?: unknown; content?: { parts?: Array<{ text?: unknown }> } }>;
  promptFeedback?: { blockReason?: unknown };
  usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown; totalTokenCount?: unknown };
};

export class GeminiGenerationError extends Error {
  constructor(readonly code: 'MISSING_CREDENTIALS' | 'INVALID_CONFIGURATION' | 'TIMEOUT' | 'RATE_LIMITED' | 'AUTHENTICATION' | 'HTTP_ERROR' | 'NETWORK_ERROR' | 'MALFORMED_RESPONSE' | 'BLOCKED' | 'INCOMPLETE_OUTPUT' | 'EMPTY_OUTPUT' | 'INVALID_OUTPUT', readonly status?: number) {
    super(`Gemini generation failed: ${code}${status ? ` (${status})` : ''}`);
    this.name = 'GeminiGenerationError';
  }
}

@Injectable()
export class GeminiTextGenerationProvider implements TextGenerationProvider {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async generate(request: TextGenerationRequest, tier: GenerationTier = 'STANDARD'): Promise<TextGenerationResult> {
    const apiKey = this.config.get<string>('GEMINI_API_KEY');
    if (!apiKey) throw new GeminiGenerationError('MISSING_CREDENTIALS');
    if (tier !== 'STANDARD' && tier !== 'ADVANCED') throw new GeminiGenerationError('INVALID_CONFIGURATION');
    const model = tier === 'STANDARD'
      ? this.config.get<string>('GEMINI_STANDARD_MODEL') || 'gemini-3.5-flash-lite'
      : this.config.get<string>('GEMINI_ADVANCED_MODEL') || 'gemini-3.8-flash';
    const timeout = Number(this.config.get<string>('GEMINI_TIMEOUT_MS') ?? '30000');
    if (!Number.isInteger(timeout) || timeout < 100 || timeout > 300000 || !/^[a-zA-Z0-9._-]+$/.test(model)) throw new GeminiGenerationError('INVALID_CONFIGURATION');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({ topic: request.topic, instructions: request.instructions,
            knowledgeContext: request.knowledgeContext ?? [], provenance: request.provenance ?? [] }) }] }],
          generationConfig: { responseMimeType: 'application/json', responseSchema: {
            type: 'OBJECT', properties: { title: { type: 'STRING' }, topic: { type: 'STRING' }, body: { type: 'STRING' }, imagePrompt: { type: 'STRING' } },
            required: ['title', 'topic', 'body', 'imagePrompt'],
          } },
        }),
      });
      if (response.status === 429) throw new GeminiGenerationError('RATE_LIMITED', response.status);
      if (response.status === 401 || response.status === 403) throw new GeminiGenerationError('AUTHENTICATION', response.status);
      if (!response.ok) throw new GeminiGenerationError('HTTP_ERROR', response.status);
    let payload: GeminiPayload;
    try {
      payload = await Promise.race([
        response.json() as Promise<GeminiPayload>,
        new Promise<never>((_resolve, reject) => controller.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })),
      ]);
    } catch {
      if (controller.signal.aborted) throw new GeminiGenerationError('TIMEOUT');
      throw new GeminiGenerationError('MALFORMED_RESPONSE');
    }
    if (payload.promptFeedback?.blockReason) throw new GeminiGenerationError('BLOCKED');
    const candidate = payload.candidates?.[0];
    if (candidate?.finishReason && candidate.finishReason !== 'STOP') throw new GeminiGenerationError('INCOMPLETE_OUTPUT');
    const text = candidate?.content?.parts?.map(part => typeof part.text === 'string' ? part.text : '').join('').trim();
    if (!text) throw new GeminiGenerationError('EMPTY_OUTPUT');
    let content: unknown;
    try { content = JSON.parse(text); } catch { throw new GeminiGenerationError('INVALID_OUTPUT'); }
    if (!content || typeof content !== 'object') throw new GeminiGenerationError('INVALID_OUTPUT');
    const article = content as Record<string, unknown>;
    if (typeof article.title !== 'string' || !article.title.trim() || article.title.length > 200 ||
        typeof article.topic !== 'string' || !article.topic.trim() || article.topic.length > 100 ||
        typeof article.body !== 'string' || !article.body.trim() || article.body.length > 12000 ||
        typeof article.imagePrompt !== 'string' || !article.imagePrompt.trim() || article.imagePrompt.length > 1200) throw new GeminiGenerationError('INVALID_OUTPUT');
    const usageMetadata = payload.usageMetadata;
    const usage = usageMetadata ? {
      ...(typeof usageMetadata.promptTokenCount === 'number' ? { promptTokens: usageMetadata.promptTokenCount } : {}),
      ...(typeof usageMetadata.candidatesTokenCount === 'number' ? { completionTokens: usageMetadata.candidatesTokenCount } : {}),
      ...(typeof usageMetadata.totalTokenCount === 'number' ? { totalTokens: usageMetadata.totalTokenCount } : {}),
    } : undefined;
    return { content: { title: article.title.trim(), topic: article.topic.trim(), body: article.body.trim(), imagePrompt: article.imagePrompt.trim() },
      metadata: { provider: 'gemini', model, tier, ...(usage && Object.keys(usage).length ? { usage } : {}) } };
    } catch (error) {
      if (error instanceof GeminiGenerationError) throw error;
      if (controller.signal.aborted || (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name))) throw new GeminiGenerationError('TIMEOUT');
      throw new GeminiGenerationError('NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }
}
