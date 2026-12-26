import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { KnowledgeRetrievalService, KnowledgeService, cosineSimilarity } from './knowledge.module';
import type { EmbeddingProvider } from '../generation/embedding';

const entry = (id: string, similarityVector = [1, 0], overrides: Record<string, unknown> = {}) => ({
  _id: { toString: () => id }, revision: `rev-${id}`, title: `title-${id}`, summary: `summary-${id}`, sources: [{ title: 'Source', url: 'https://example.com' }],
  kind: 'REMEDY', tradition: 'WESTERN', sourcesVerifiedAt: new Date(), embedding: { vector: similarityVector, model: 'gemini-embedding-2', dimensions: similarityVector.length, revision: `rev-${id}`, indexedAt: new Date() }, ...overrides,
});

describe('knowledge retrieval and indexing', () => {
  it('computes cosine similarity and rejects incompatible or zero vectors', () => {
    expect(cosineSimilarity([1, 0], [1, 1])).toBeCloseTo(Math.SQRT1_2);
    expect(cosineSimilarity([1], [1, 2])).toBeUndefined();
    expect(cosineSimilarity([0], [1])).toBeUndefined();
  });

  function service(records: any[], embeddingResult = { vector: [1, 0], dimensions: 2, model: 'gemini-embedding-2' }, threshold = '0') {
    const query: any = {};
    query.select = jest.fn(() => query); query.sort = jest.fn(() => query); query.limit = jest.fn(() => query); query.lean = jest.fn(() => query);
    query.exec = jest.fn().mockResolvedValue(records);
    const model = { find: jest.fn(() => query), findById: jest.fn(() => query), findOneAndUpdate: jest.fn(() => query), countDocuments: jest.fn(() => ({ exec: async () => records.length })) };
    const embed = jest.fn().mockResolvedValue(embeddingResult);
    const config = { get: (key: string) => key === 'GEMINI_EMBEDDING_MODEL' ? 'gemini-embedding-2' : key === 'RAG_SIMILARITY_THRESHOLD' ? threshold : undefined } as unknown as ConfigService;
    return { retrieval: new KnowledgeRetrievalService(model as any, { embed } as EmbeddingProvider, config), model, embed, query };
  }

  it('ranks top three with deterministic id tie breaking and omits vectors', async () => {
    const { retrieval, embed } = service([entry('b'), entry('a'), entry('c', [0, 1])]);
    const result = await retrieval.retrieve('query', 3);
    expect(embed).toHaveBeenCalledTimes(1);
    expect(result.results.map(item => item.id)).toEqual(['a', 'b', 'c']);
    expect(result.results[0]).not.toHaveProperty('vector');
    expect(result.corpusLimit).toEqual({ maxCandidates: 100, applied: false });
  });

  it('applies the configurable 0.60 boundary to observed RAG PoC scores', async () => {
    const scoreVector = (score: number) => [score, Math.sqrt(1 - score * score)];
    const records = [entry('walking', scoreVector(0.7428)), entry('nutrition', scoreVector(0.5782)), entry('sleep', scoreVector(0.5465))];
    const at060 = service(records, undefined, '0.60');
    await expect(at060.retrieval.retrieve('query', 3)).resolves.toMatchObject({ results: [expect.objectContaining({ id: 'walking' })] });
    const at055 = service(records, undefined, '0.55');
    await expect(at055.retrieval.retrieve('query', 3)).resolves.toMatchObject({ results: [expect.objectContaining({ id: 'walking' }), expect.objectContaining({ id: 'nutrition' })] });
    // These observed PoC scores illustrate threshold behavior, not an optimal production threshold.
  });

  it('excludes mismatched model, dimensions and stale revision; explicitly reports empty corpus', async () => {
    const { retrieval, embed } = service([entry('1', [1, 0], { embedding: { vector: [1, 0], model: 'other', dimensions: 2, revision: 'rev-1', indexedAt: new Date() } }),
      entry('2', [1, 0], { embedding: { vector: [1, 0], model: 'gemini-embedding-2', dimensions: 1, revision: 'rev-2', indexedAt: new Date() } }),
      entry('3', [1, 0], { embedding: { vector: [1, 0], model: 'gemini-embedding-2', dimensions: 2, revision: 'stale', indexedAt: new Date() } })]);
    const result = await retrieval.retrieve('query');
    expect(result.reason).toBe('NO_DIMENSION_MATCHES');
    expect(embed).toHaveBeenCalledTimes(1);
    const empty = service([]);
    await expect(empty.retrieval.retrieve('query')).resolves.toMatchObject({ results: [], reason: 'NO_VERIFIED_RECORDS', corpusLimit: { applied: false } });
    expect(empty.embed).not.toHaveBeenCalled();
  });

  it('reports verified knowledge with no eligible index separately from no verified records', async () => {
    const missing = service([]);
    missing.model.countDocuments = jest.fn(() => ({ exec: async () => 2 })) as any;
    await expect(missing.retrieval.retrieve('query')).resolves.toMatchObject({ reason: 'NO_INDEXED_RECORDS', unindexedCount: 2 });
  });

  it('indexes only verified records, reuses valid vectors and conditionally saves revision', async () => {
    const existing = entry('id');
    const reuse = service([existing]);
    reuse.query.exec.mockResolvedValueOnce(existing);
    await expect(reuse.retrieval.index('0123456789abcdef01234567')).resolves.toMatchObject({ reused: true, model: 'gemini-embedding-2' });
    expect(reuse.embed).not.toHaveBeenCalled();
    const fresh = service([]);
    const target = entry('id', [1, 0], { embedding: undefined });
    fresh.query.exec.mockResolvedValueOnce(target).mockResolvedValueOnce({ _id: target._id });
    await expect(fresh.retrieval.index('0123456789abcdef01234567')).resolves.toMatchObject({ reused: false, revision: 'rev-id' });
    expect(fresh.model.findOneAndUpdate).toHaveBeenCalledWith(expect.objectContaining({ revision: 'rev-id', sourcesVerifiedAt: { $type: 'date' } }), expect.objectContaining({ $set: expect.objectContaining({ embedding: expect.objectContaining({ revision: 'rev-id' }) }) }), expect.any(Object));
    const stale = service([]); stale.query.exec.mockResolvedValueOnce(target).mockResolvedValueOnce(null);
    await expect(stale.retrieval.index('0123456789abcdef01234567')).rejects.toBeInstanceOf(ConflictException);
    const unverified = service([]); unverified.query.exec.mockResolvedValueOnce({ ...target, sourcesVerifiedAt: undefined });
    await expect(unverified.retrieval.index('0123456789abcdef01234567')).rejects.toBeInstanceOf(ConflictException);
    await expect(unverified.retrieval.index('invalid')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns safe indexing status metadata without the embedding vector', async () => {
    const query: any = { sort: () => query, limit: () => query, lean: () => query,
      exec: async () => [{ _id: { toString: () => 'k1' }, title: 'Title', summary: 'Summary', kind: 'REMEDY', tradition: 'WESTERN',
        revision: 'rev-1', sourcesVerifiedAt: new Date(), embedding: { vector: [1, 0], model: 'gemini-embedding-2', dimensions: 2, revision: 'rev-1', indexedAt: new Date() } }] };
    const knowledge = new KnowledgeService({ find: () => query } as any, { get: () => 'gemini-embedding-2' } as any);
    const rows = await knowledge.list();
    expect(rows[0].indexStatus).toMatchObject({ state: 'INDEXED', model: 'gemini-embedding-2', dimensions: 2, revision: 'rev-1' });
    expect(rows[0]).not.toHaveProperty('embedding');
  });

  it('invalidates embedding atomically with source verification on update', async () => {
    const query = { lean: () => ({ exec: async () => ({}) }) };
    const model = { findOneAndUpdate: jest.fn(() => query) };
    const knowledge = new KnowledgeService(model as any, { get: () => 'gemini-embedding-2' } as any);
    await knowledge.update('0123456789abcdef01234567', { title: 'T', summary: 'S', kind: 'REMEDY', tradition: 'WESTERN', sources: [] } as any);
    expect(model.findOneAndUpdate.mock.calls[0][1]).toMatchObject({ $unset: { sourcesVerifiedAt: 1, embedding: 1 } });
  });
});
