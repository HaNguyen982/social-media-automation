import { ConflictException } from '@nestjs/common';
import { lstat, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ArticleGenerationService, validateArticleOriginality } from './article-generation.service';
import { ContentStatus } from './schemas/content.schema';
import { GeminiGenerationError } from '../generation/gemini-text-generation.provider';

const known = { id: '0123456789abcdef01234567', revision: 'rev-1', title: 'Walking', summary: 'Walk regularly', sources: [{ title: 'Guide', url: 'https://example.org/guide' }] };
const articleBody = 'Một bữa ăn cân bằng bắt đầu từ những lựa chọn gần gũi trong ngày. Hãy kết hợp rau củ, ngũ cốc và nguồn đạm phù hợp theo nhu cầu cá nhân. Thay đổi nhỏ giúp việc duy trì thói quen trở nên dễ dàng hơn. Khi lên thực đơn, cân nhắc khẩu phần, sở thích và tình trạng sức khỏe riêng. Người có bệnh nền hoặc nhu cầu đặc biệt nên trao đổi với chuyên gia y tế. Hãy đọc thông tin sản phẩm, chuẩn bị nguyên liệu an toàn và chọn cách nấu phù hợp. Không có một công thức duy nhất cho mọi người; điều quan trọng là thói quen thực tế, đa dạng và có thể duy trì lâu dài.';

describe('ArticleGenerationService', () => {
  const text = { generate: jest.fn() };
  const image = { generate: jest.fn() };
  const knowledge = { context: jest.fn() };
  const retrieval = { retrieve: jest.fn() };
  const contents = { create: jest.fn(), findOne: jest.fn() };
  let root: string;
  let service: ArticleGenerationService;
  beforeEach(async () => {
    jest.clearAllMocks();
    root = await mkdtemp(join(tmpdir(), 'sma-article-test-'));
    service = new ArticleGenerationService(text as any, image as any, knowledge as any, retrieval as any, contents as any, { get: () => root } as any);
    text.generate.mockResolvedValue({ content: { title: 'Title', topic: 'Walking', body: articleBody, imagePrompt: 'A balanced plate with vegetables, grains and protein' }, metadata: { provider: 'gemini', model: 'model', tier: 'STANDARD' } });
    image.generate.mockResolvedValue({ buffer: Buffer.from('fixture-image'), byteSize: 13, mimeType: 'image/jpeg', width: 2, height: 2, provider: 'cloudflare', model: 'flux' });
    contents.create.mockImplementation(async (_dto, generatedImage, generationMetadata) => ({ _id: 'content-id', generatedImage, generationMetadata }));
  });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  it('fails before either generator when no verified relevant knowledge exists', async () => {
    retrieval.retrieve.mockResolvedValue({ results: [], reason: 'NO_RELEVANT_RESULTS' });
    await expect(service.generate({ topic: 'Walking' })).rejects.toMatchObject({ response: { code: 'NO_RELEVANT_KNOWLEDGE' } });
    expect(text.generate).not.toHaveBeenCalled();
    expect(image.generate).not.toHaveBeenCalled();
    expect(contents.create).not.toHaveBeenCalled();
  });

  it('persists one pending article with complete image identity and actual grounding provenance', async () => {
    knowledge.context.mockResolvedValue([known]);
    const result = await service.generate({ topic: 'Walking', knowledgeIds: [known.id] });
    expect(text.generate).toHaveBeenCalledTimes(1);
    expect(image.generate).toHaveBeenCalledTimes(1);
    expect(text.generate.mock.calls[0][0]).toMatchObject({ knowledgeContext: ['Walking: Walk regularly'], provenance: [{ id: known.id, revision: 'rev-1' }] });
    expect(image.generate.mock.calls[0][0].prompt).toContain('A balanced plate with vegetables, grains and protein');
    expect(contents.create).toHaveBeenCalledTimes(1);
    expect(contents.create.mock.calls[0][0]).toMatchObject({
      sourceUrls: ['https://example.org/guide'], knowledgeRefs: [{ id: known.id, revision: 'rev-1' }], status: ContentStatus.PENDING_REVIEW,
    });
    expect(contents.create.mock.calls[0][1]).toMatchObject({
      mimeType: 'image/jpeg', byteSize: 13, width: 2, height: 2, provider: 'cloudflare', model: 'flux',
      sha256: createHash('sha256').update('fixture-image').digest('hex'), storageKey: expect.stringMatching(/^articles\/[0-9a-f-]+\.jpg$/),
      generatedAt: expect.any(Date),
    });
    expect(contents.create.mock.calls[0][2]).toMatchObject({
      image: { provider: 'cloudflare', model: 'flux', mimeType: 'image/jpeg', generatedAt: expect.any(Date) },
      grounding: [{ id: known.id, revision: 'rev-1', sourceUrls: ['https://example.org/guide'] }],
    });
    const stored = await readFile(join(root, contents.create.mock.calls[0][1].storageKey));
    expect(stored.equals(Buffer.from('fixture-image'))).toBe(true);
    expect((await lstat(join(root, contents.create.mock.calls[0][1].storageKey))).mode & 0o077).toBe(0);
    expect(result).toMatchObject({ imageUrl: '/api/contents/content-id/image' });
    expect(result).not.toHaveProperty('absolutePath');
  });

  it('preserves RAG similarity and selected source provenance from retrieval', async () => {
    retrieval.retrieve.mockResolvedValue({ results: [{ ...known, similarity: 0.7428 }] });
    await service.generate({ topic: 'Walking' });
    expect(contents.create.mock.calls[0][2].grounding).toEqual([{ id: known.id, revision: known.revision, sourceUrls: ['https://example.org/guide'], similarity: 0.7428 }]);
  });

  it('creates no text-only record when image generation fails', async () => {
    retrieval.retrieve.mockResolvedValue({ results: [known] });
    image.generate.mockRejectedValue(new Error('provider failed'));
    await expect(service.generate({ topic: 'Walking' })).rejects.toThrow('provider failed');
    expect(retrieval.retrieve).toHaveBeenCalledWith('Walking', 3);
    expect(contents.create).not.toHaveBeenCalled();
  });

  it('rejects short generated output and source-summary copying before image generation', async () => {
    knowledge.context.mockResolvedValue([known]);
    text.generate.mockResolvedValueOnce({ content: { title: 'Short', topic: 'Walking', body: 'Quá ngắn.', imagePrompt: 'A scene' }, metadata: {} });
    await expect(service.generate({ topic: 'Walking', knowledgeIds: [known.id] })).rejects.toMatchObject({ response: { code: 'INVALID_GENERATED_OUTPUT' } });
    const copied = 'This sentence repeats the source summary content exactly with enough surrounding text to make this a very long article that should still be rejected by the similarity check. ' + articleBody;
    knowledge.context.mockResolvedValue([{ ...known, summary: 'This sentence repeats the source summary content exactly with enough surrounding text to make this a very long article' }]);
    text.generate.mockResolvedValueOnce({ content: { title: 'Copy', topic: 'Walking', body: copied, imagePrompt: 'A scene' }, metadata: {} });
    await expect(service.generate({ topic: 'Walking', knowledgeIds: [known.id] })).rejects.toMatchObject({ response: { code: 'INVALID_GENERATED_OUTPUT' } });
    expect(image.generate).not.toHaveBeenCalled();
    expect(contents.create).not.toHaveBeenCalled();
  });

  it('allows a Vietnamese nutrition article that reuses terminology with different wording', () => {
    const source = 'Chất xơ hòa tan hỗ trợ tiêu hóa, vitamin và khoáng chất có trong rau xanh, ngũ cốc nguyên hạt, chất đạm, khẩu phần ăn, đường huyết và sức khỏe tim mạch.';
    const article = 'Khi xây dựng bữa ăn, bạn có thể phối hợp rau xanh với ngũ cốc nguyên hạt để tăng chất xơ hòa tan. Thêm thực phẩm giàu chất đạm giúp món ăn đa dạng hơn. Vitamin cùng khoáng chất cần đến từ nhiều nhóm thực phẩm khác nhau. Hãy chú ý khẩu phần ăn phù hợp với nhu cầu mỗi ngày. Người quan tâm đến đường huyết hoặc sức khỏe tim mạch nên trao đổi với chuyên gia để chọn cách ăn uống thích hợp. Thói quen linh hoạt, dễ duy trì thường hữu ích hơn việc chạy theo một thực đơn cứng nhắc. Hãy thay đổi nguyên liệu theo mùa và sở thích cá nhân.';
    expect(validateArticleOriginality(article, [source])).toMatchObject({ rejectionReason: null });
  });

  it('rejects a verbatim source passage and reports structured copying diagnostics', () => {
    const source = 'Khi xây dựng bữa ăn, bạn có thể phối hợp rau xanh với ngũ cốc nguyên hạt để tăng chất xơ hòa tan. Thêm thực phẩm giàu chất đạm giúp món ăn đa dạng hơn. Vitamin cùng khoáng chất cần đến từ nhiều nhóm thực phẩm khác nhau.';
    const result = validateArticleOriginality(`${source} ${articleBody}`, [source]);
    expect(result).toMatchObject({ rejectionReason: 'EXCESSIVE_COPYING', wordCount: expect.any(Number), longestCopiedSequence: expect.any(Number), ngramOverlapRatio: expect.any(Number) });
    expect(result.longestCopiedSequence).toBeGreaterThanOrEqual(18);
  });

  it('rejects copied paragraphs even when unrelated filler is appended', () => {
    const source = 'Một chế độ ăn đa dạng có thể kết hợp rau củ, ngũ cốc nguyên hạt và nguồn đạm phù hợp. Hãy cân nhắc khẩu phần theo nhu cầu cá nhân và ưu tiên thói quen có thể duy trì. Người có tình trạng sức khỏe đặc biệt nên hỏi chuyên gia y tế trước khi thay đổi thực đơn.';
    const filler = 'Mỗi người có lịch sinh hoạt và sở thích riêng. Việc chuẩn bị nguyên liệu trước giúp sắp xếp bữa ăn thuận tiện hơn. Bạn có thể ghi lại lựa chọn hằng ngày để nhận biết thói quen của mình. Hãy thay đổi từng bước nhỏ, cân nhắc điều kiện thực tế và lựa chọn cách phù hợp với gia đình.';
    expect(validateArticleOriginality(`${source} ${filler}`, [source]).rejectionReason).toBe('EXCESSIVE_COPYING');
  });

  it('normalizes composed and decomposed Vietnamese diacritics and folds đ consistently', () => {
    const source = 'Đường huyết ổn định cần được theo dõi cùng chế độ ăn phù hợp trong thời gian dài';
    const decomposed = 'Đường huyết ổn định cần được theo dõi cùng chế độ ăn phù hợp trong thời gian dài';
    expect(validateArticleOriginality(`${decomposed}. ${articleBody}`, [source]).longestCopiedSequence).toBeGreaterThanOrEqual(18);
    expect(validateArticleOriginality(`${decomposed}. ${articleBody}`, [source]).rejectionReason).toBe('EXCESSIVE_COPYING');
  });

  it('returns a distinct short-output reason and prevents image generation and persistence', async () => {
    knowledge.context.mockResolvedValue([known]);
    text.generate.mockResolvedValueOnce({ content: { title: 'Short', topic: 'Walking', body: 'Bài quá ngắn.', imagePrompt: 'A scene' }, metadata: {} });
    try { await service.generate({ topic: 'Walking', knowledgeIds: [known.id] }); fail('expected short output rejection'); }
    catch (error: any) {
      expect(error.getResponse()).toMatchObject({ code: 'INVALID_GENERATED_OUTPUT', message: expect.stringContaining('70 từ'), diagnostics: { wordCount: 3, rejectionReason: 'TOO_SHORT' } });
    }
    expect(image.generate).not.toHaveBeenCalled();
    expect(contents.create).not.toHaveBeenCalled();
  });

  it.each([
    ['HTTP_ERROR', 503, 503, 'AI_PROVIDER_UNAVAILABLE'],
    ['RATE_LIMITED', 429, 429, 'AI_RATE_LIMITED'],
    ['TIMEOUT', undefined, 504, 'AI_TIMEOUT'],
    ['AUTHENTICATION', 403, 502, 'AI_AUTHENTICATION_FAILED'],
  ] as const)('maps Gemini %s to a safe actionable error without retry or tier fallback', async (providerCode, providerStatus, httpStatus, appCode) => {
    knowledge.context.mockResolvedValue([known]);
    text.generate.mockRejectedValue(new GeminiGenerationError(providerCode, providerStatus));
    try { await service.generate({ topic: 'Walking', tier: 'ADVANCED', knowledgeIds: [known.id] }); fail('expected provider error'); }
    catch (error: any) {
      expect(error.getStatus()).toBe(httpStatus);
      expect(error.getResponse()).toMatchObject({ code: appCode });
      expect(error.message).not.toContain('fixture-key');
    }
    expect(text.generate).toHaveBeenCalledTimes(1);
    expect(text.generate).toHaveBeenCalledWith(expect.any(Object), 'ADVANCED');
    expect(image.generate).not.toHaveBeenCalled();
  });

  it('cleans the image after stale knowledge is definitively rejected before persistence', async () => {
    knowledge.context.mockResolvedValue([known]);
    contents.create.mockRejectedValue(new ConflictException('revision changed before write'));
    await expect(service.generate({ topic: 'Walking', knowledgeIds: [known.id] })).rejects.toBeInstanceOf(ConflictException);
    const files = await readdir(join(root, 'articles'));
    expect(files).toEqual([]);
  });

  it('cleans up only on definitive rejection and preserves artifacts for ambiguous database outcomes', async () => {
    knowledge.context.mockResolvedValue([known]);
    const validationError = Object.assign(new Error('rejected'), { name: 'ValidationError' });
    contents.create.mockRejectedValueOnce(validationError);
    await expect(service.generate({ topic: 'Walking', knowledgeIds: [known.id] })).rejects.toBe(validationError);
    expect(await readdir(join(root, 'articles'))).toEqual([]);
    const ambiguous = new Error('connection lost during write');
    contents.create.mockRejectedValueOnce(ambiguous);
    await expect(service.generate({ topic: 'Walking', knowledgeIds: [known.id] })).rejects.toBe(ambiguous);
    expect((await readdir(join(root, 'articles'))).filter(file => file.endsWith('.jpg'))).toHaveLength(1);
  });

  it('serves only checksum-matching stored images and rejects tampering', async () => {
    knowledge.context.mockResolvedValue([known]);
    await service.generate({ topic: 'Walking', knowledgeIds: [known.id] });
    contents.findOne.mockResolvedValue({ generatedImage: contents.create.mock.results[0].value.generatedImage });
    // Awaited mock result object is retained via the create implementation.
    const created = await contents.create.mock.results[0].value;
    contents.findOne.mockResolvedValue({ generatedImage: created.generatedImage });
    await expect(service.imageArtifact('content-id')).resolves.toMatchObject({ buffer: Buffer.from('fixture-image'), mimeType: 'image/jpeg' });
    await writeFile(join(root, created.generatedImage.storageKey), 'tampered');
    await expect(service.imageArtifact('content-id')).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a symlink substituted for an image artifact', async () => {
    knowledge.context.mockResolvedValue([known]);
    await service.generate({ topic: 'Walking', knowledgeIds: [known.id] });
    const created = await contents.create.mock.results[0].value;
    const outsideFile = join(root, 'outside.jpg');
    await writeFile(outsideFile, 'fixture-image');
    const artifact = join(root, created.generatedImage.storageKey);
    await unlink(artifact);
    await symlink(outsideFile, artifact);
    contents.findOne.mockResolvedValue({ generatedImage: created.generatedImage });
    await expect(service.imageArtifact('content-id')).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects symlinked article storage directories', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'sma-outside-'));
    try {
      await symlink(outside, join(root, 'articles'));
      knowledge.context.mockResolvedValue([known]);
      await expect(service.generate({ topic: 'Walking', knowledgeIds: [known.id] })).rejects.toBeInstanceOf(ConflictException);
      expect(await readdir(outside)).toEqual([]);
      expect(contents.create).not.toHaveBeenCalled();
    } finally { await rm(outside, { recursive: true, force: true }); }
  });
});
