import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EmbeddingProvider, EmbeddingResult } from './embedding';

type GeminiEmbeddingPayload = { embedding?: { values?: unknown } };
export class GeminiEmbeddingError extends Error {
  constructor(readonly code: 'MISSING_CREDENTIALS' | 'TIMEOUT' | 'RATE_LIMITED' | 'AUTHENTICATION' | 'HTTP_ERROR' | 'MALFORMED_RESPONSE' | 'INVALID_VECTOR', readonly status?: number) {
    super(`Gemini embedding failed: ${code}${status ? ` (${status})` : ''}`);
    this.name = 'GeminiEmbeddingError';
  }
}

@Injectable()
export class GeminiEmbeddingProvider implements EmbeddingProvider {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  async embed(text: string): Promise<EmbeddingResult> {
    const apiKey = this.config.get<string>('GEMINI_API_KEY');
    if (!apiKey) throw new GeminiEmbeddingError('MISSING_CREDENTIALS');
    const model = this.config.get<string>('GEMINI_EMBEDDING_MODEL') || 'gemini-embedding-2';
    const configuredTimeout = Number(this.config.get<string>('GEMINI_EMBEDDING_TIMEOUT_MS') || 30000);
    const timeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 30000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent`, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        // gemini-embedding-2 uses the content contract; identical framing is used for documents and queries.
        body: JSON.stringify({ content: { parts: [{ text }] } }),
      });
      if (response.status === 429) throw new GeminiEmbeddingError('RATE_LIMITED', response.status);
      if (response.status === 401 || response.status === 403) throw new GeminiEmbeddingError('AUTHENTICATION', response.status);
      if (!response.ok) throw new GeminiEmbeddingError('HTTP_ERROR', response.status);
      let payload: GeminiEmbeddingPayload;
      try { payload = await response.json() as GeminiEmbeddingPayload; } catch (error) {
        if (controller.signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) throw new GeminiEmbeddingError('TIMEOUT');
        throw new GeminiEmbeddingError('MALFORMED_RESPONSE', response.status);
      }
      const vector = payload?.embedding?.values;
      if (!Array.isArray(vector) || vector.length === 0 || vector.some(value => typeof value !== 'number' || !Number.isFinite(value))) {
        throw new GeminiEmbeddingError('INVALID_VECTOR', response.status);
      }
      const normSquared = vector.reduce((sum: number, value: number) => sum + value * value, 0);
      if (!Number.isFinite(normSquared) || normSquared === 0) throw new GeminiEmbeddingError('INVALID_VECTOR', response.status);
      return { vector: vector as number[], dimensions: vector.length, model };
    } catch (error) {
      if (error instanceof GeminiEmbeddingError) throw error;
      if (controller.signal.aborted || (error instanceof Error && error.name === 'TimeoutError')) throw new GeminiEmbeddingError('TIMEOUT');
      throw new GeminiEmbeddingError('HTTP_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }
}
