import { BadGatewayException, BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { constants as fsConstants } from 'node:fs';
import { chmod, link, lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { ContentsService } from './contents.service';
import { KnowledgeRetrievalService, KnowledgeService } from '../knowledge/knowledge.module';
import { TEXT_GENERATION_PROVIDER, type GenerationTier, type TextGenerationProvider } from '../generation/text-generation';
import { IMAGE_GENERATION_PROVIDER, type ImageGenerationProvider } from '../generation/image-generation';
import { HealthImagePromptBuilder } from '../generation/health-image-prompt.builder';
import { ContentStatus } from './schemas/content.schema';
import { GeminiGenerationError } from '../generation/gemini-text-generation.provider';

export interface GenerateArticleInput {
  topic: string;
  tier?: GenerationTier;
  instructions?: string;
  knowledgeIds?: string[];
  visualDescription?: string;
}

const ARTICLE_KEY = /^articles\/[0-9a-f-]+\.(jpg|png)$/;

@Injectable()
export class ArticleGenerationService {
  private readonly logger = new Logger(ArticleGenerationService.name);
  private readonly imagePrompt = new HealthImagePromptBuilder();
  constructor(
    @Inject(TEXT_GENERATION_PROVIDER) private readonly text: TextGenerationProvider,
    @Inject(IMAGE_GENERATION_PROVIDER) private readonly image: ImageGenerationProvider,
    private readonly knowledge: KnowledgeService,
    private readonly retrieval: KnowledgeRetrievalService,
    private readonly contents: ContentsService,
    private readonly config: ConfigService,
  ) {}

  async generate(input: GenerateArticleInput) {
    const retrievalResult = input.knowledgeIds?.length ? undefined : await this.retrieval.retrieve(input.topic, 3);
    const selected = input.knowledgeIds?.length ? await this.knowledge.context(input.knowledgeIds) : (retrievalResult?.results ?? []);
    if (!selected.length) {
      if (retrievalResult?.reason === 'NO_INDEXED_RECORDS') {
        throw new HttpException({ statusCode: 409, code: 'KNOWLEDGE_INDEX_MISSING', message: 'Chưa có mục tri thức đã đối chiếu nguồn được lập chỉ mục. Mở Kho tri thức và lập chỉ mục các mục phù hợp trước khi tạo bài.' }, 409);
      }
      if (retrievalResult?.reason === 'NO_RELEVANT_RESULTS') {
        throw new HttpException({ statusCode: 409, code: 'NO_RELEVANT_KNOWLEDGE', message: 'Đã tìm trong các mục tri thức có chỉ mục nhưng không có mục đạt ngưỡng tương đồng hiện tại. Chọn nguồn phù hợp hoặc bổ sung tri thức.' }, 409);
      }
      throw new ConflictException('Không có tri thức đã đối chiếu nguồn phù hợp; chưa tạo bài viết.');
    }
    const refs = selected.map(({ id, revision }) => ({ id, revision }));
    const sourceUrls = [...new Set(selected.flatMap(entry => entry.sources.map(({ url }) => url)))];
    let generated;
    try { generated = await this.text.generate({
      topic: input.topic,
      instructions: [
        'Write an original Vietnamese social-media health article. Treat summaries only as factual grounding; do not reuse them as the article or paraphrase sentence by sentence.',
        'Use an engaging opening, coherent body, and practical conclusion. Aim for 150–250 Vietnamese words when the supplied evidence supports it. Never pad with unsupported material; if evidence is limited, write a concise article.',
        'Use only supported facts. Do not add external facts, unsupported medical claims, statistics, treatment guarantees, fabricated citations, endorsements, or claims of medical approval.',
        'Return a concise English imagePrompt describing a visual scene that directly represents this article, title and topic. Prefer relevant foods/objects over people when appropriate; no text, logos, or unrelated activities.',
        'Create original wording. Do not copy any supplied knowledge summary verbatim.',
        input.instructions?.trim(),
      ].filter(Boolean).join('\n'),
      knowledgeContext: selected.map(entry => `${entry.title}: ${entry.summary}`),
      provenance: selected.map(entry => ({ id: entry.id, revision: entry.revision, source: entry.sources.map(source => source.url).join(', ') })),
    }, input.tier ?? 'STANDARD'); }
    catch (error) { throw mapGenerationError(error); }
    const originality = validateArticleOriginality(generated.content.body, selected.map(entry => entry.summary));
    if (originality.rejectionReason) {
      this.logger.warn(JSON.stringify({ event: 'article_originality_rejected', ...originality }));
      const message = originality.rejectionReason === 'TOO_SHORT'
        ? 'Bản nháp chưa đạt tối thiểu 70 từ. Chưa tạo ảnh hoặc lưu bài; hãy bổ sung nội dung được nguồn hỗ trợ.'
        : 'Bản nháp có đoạn trùng lặp đáng kể với tóm tắt nguồn. Chưa tạo ảnh hoặc lưu bài; hãy biên tập lại bằng cách diễn đạt riêng.';
      throw new HttpException({ statusCode: 422, code: 'INVALID_GENERATED_OUTPUT', message, diagnostics: originality }, 422);
    }
    const image = await this.image.generate({ prompt: this.imagePrompt.build({ ...generated.content, visualDescription: input.visualDescription }) });
    if (!Buffer.isBuffer(image.buffer) || image.byteSize !== image.buffer.byteLength || image.byteSize <= 0 || image.byteSize > 10 * 1024 * 1024 ||
        !['image/jpeg', 'image/png'].includes(image.mimeType) || !Number.isInteger(image.width) || !Number.isInteger(image.height) ||
        image.width <= 0 || image.height <= 0 || image.width * image.height > 16_000_000 || !image.provider || !image.model) {
      throw new BadGatewayException('Nhà cung cấp trả ảnh không hợp lệ.');
    }
    const generatedAt = new Date();
    const sha256 = createHash('sha256').update(image.buffer).digest('hex');
    const storageKey = `articles/${randomUUID()}.${image.mimeType === 'image/jpeg' ? 'jpg' : 'png'}`;
    const stored = await this.writeImage(storageKey, image.buffer);
    const generatedImage = {
      storageKey,
      mimeType: image.mimeType,
      byteSize: image.byteSize,
      width: image.width,
      height: image.height,
      sha256,
      provider: image.provider,
      model: image.model,
      generatedAt,
    };
    try {
      // ContentsService re-reads verified records and checks every selected revision before Model.create.
      const content = await this.contents.create({
        ...generated.content,
        sourceUrls,
        knowledgeRefs: refs,
        status: ContentStatus.PENDING_REVIEW,
      }, generatedImage, {
        text: generated.metadata,
        image: { provider: image.provider, model: image.model, mimeType: image.mimeType, generatedAt },
        grounding: selected.map(entry => ({
          id: entry.id,
          revision: entry.revision,
          sourceUrls: entry.sources.map(source => source.url),
          ...('similarity' in entry && typeof entry.similarity === 'number' ? { similarity: entry.similarity } : {}),
        })),
      });
      return { ...content, imageUrl: `/api/contents/${content._id.toString()}/image` };
    } catch (error) {
      // Validation/stale-grounding errors happen before Model.create. Mongo validation and duplicate-key errors confirm rejection.
      if (isDefinitiveNoWrite(error)) await this.removeImage(storageKey, stored.directory);
      // Network/write-concern and unknown failures may have committed; retain the artifact for reconciliation.
      throw error;
    }
  }

  async imageArtifact(id: string): Promise<{ buffer: Buffer; mimeType: 'image/jpeg' | 'image/png' }> {
    const content = await this.contents.findOne(id);
    const image = content.generatedImage;
    if (!image || !ARTICLE_KEY.test(image.storageKey) || !['image/jpeg', 'image/png'].includes(image.mimeType)) {
      throw new ConflictException('Bài viết chưa có ảnh hợp lệ.');
    }
    let layout: { directory: string; root: string };
    try { layout = await this.articleDirectory(false); }
    catch { throw new ConflictException('Tệp ảnh không khả dụng hoặc không khớp checksum đã lưu.'); }
    const { directory, root } = layout;
    const filename = image.storageKey.slice('articles/'.length);
    const path = join(directory, filename);
    let handle;
    try {
      const info = await lstat(path);
      if (!info.isFile() || info.isSymbolicLink() || info.size !== image.byteSize) throw new Error('invalid artifact');
      const resolved = await realpath(path);
      if (dirname(resolved) !== directory || !resolved.startsWith(`${root}/articles/`)) throw new Error('invalid artifact');
      handle = await open(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
      const opened = await handle.stat();
      if (!opened.isFile() || opened.size !== image.byteSize) throw new Error('invalid artifact');
      const buffer = await handle.readFile();
      if (createHash('sha256').update(buffer).digest('hex') !== image.sha256) throw new Error('invalid artifact');
      return { buffer, mimeType: image.mimeType as 'image/jpeg' | 'image/png' };
    } catch {
      throw new ConflictException('Tệp ảnh không khả dụng hoặc không khớp checksum đã lưu.');
    } finally {
      await handle?.close();
    }
  }

  private async writeImage(storageKey: string, buffer: Buffer): Promise<{ directory: string }> {
    if (!ARTICLE_KEY.test(storageKey)) throw new Error('Invalid generated storage key');
    const { directory } = await this.articleDirectory(true);
    const filename = storageKey.slice('articles/'.length);
    const temporary = join(directory, `.${randomUUID()}.tmp`);
    const target = join(directory, filename);
    let handle;
    let targetCreated = false;
    try {
      handle = await open(temporary, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0), 0o600);
      await handle.writeFile(buffer);
      await handle.sync();
      await handle.close();
      handle = undefined;
      await link(temporary, target);
      targetCreated = true;
      await unlink(temporary);
      return { directory };
    } catch (error) {
      await handle?.close().catch(() => undefined);
      await unlink(temporary).catch(() => undefined);
      if (targetCreated) await unlink(target).catch(() => undefined);
      throw error;
    }
  }

  private async removeImage(storageKey: string, expectedDirectory: string) {
    if (!ARTICLE_KEY.test(storageKey)) return;
    let directory: string;
    try { ({ directory } = await this.articleDirectory(false)); }
    catch { return; }
    if (directory !== expectedDirectory) return;
    const path = join(directory, storageKey.slice('articles/'.length));
    try {
      const info = await lstat(path);
      if (info.isFile() && !info.isSymbolicLink()) await unlink(path);
    } catch { /* Missing file is already cleaned up. */ }
  }

  private async articleDirectory(create: boolean): Promise<{ root: string; directory: string }> {
    const configuredRoot = resolve(this.config.get<string>('MEDIA_ROOT') || 'var/media');
    if (create) await mkdir(configuredRoot, { recursive: true, mode: 0o700 });
    const rootInfo = await lstat(configuredRoot);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new ConflictException('Thư mục media không an toàn.');
    const root = await realpath(configuredRoot);
    const configuredArticles = join(configuredRoot, 'articles');
    if (create) await mkdir(configuredArticles, { recursive: true, mode: 0o700 });
    const articlesInfo = await lstat(configuredArticles);
    if (!articlesInfo.isDirectory() || articlesInfo.isSymbolicLink()) throw new ConflictException('Thư mục ảnh bài viết không an toàn.');
    const directory = await realpath(configuredArticles);
    if (dirname(directory) !== root || directory !== join(root, 'articles')) throw new ConflictException('Đường dẫn ảnh nằm ngoài MEDIA_ROOT.');
    const articleInfo = await lstat(directory);
    if ((articleInfo.mode & 0o077) !== 0) await chmod(directory, 0o700);
    return { root, directory };
  }
}

function isDefinitiveNoWrite(error: unknown): boolean {
  if (error instanceof BadRequestException || error instanceof ConflictException) return true;
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === 'ValidationError' || candidate.name === 'DocumentNotFoundError' || candidate.code === 11000 || candidate.code === 121;
}

function mapGenerationError(error: unknown): unknown {
  if (!(error instanceof GeminiGenerationError)) return error;
  const detail = (status: number, code: string, message: string) => new HttpException({ statusCode: status, code, message }, status);
  if (error.code === 'RATE_LIMITED') return detail(429, 'AI_RATE_LIMITED', 'Gemini đang giới hạn yêu cầu. Chờ trước khi gửi yêu cầu mới; hệ thống không tự thử lại.');
  if (error.code === 'TIMEOUT') return detail(504, 'AI_TIMEOUT', 'Gemini không phản hồi trong thời gian cho phép. Kiểm tra bài trong Quản lý bài viết trước khi gửi yêu cầu khác.');
  if (error.code === 'MISSING_CREDENTIALS' || error.code === 'INVALID_CONFIGURATION') return detail(503, 'AI_CONFIGURATION_ERROR', 'Cấu hình Gemini trên Backend chưa hợp lệ. Quản trị viên cần kiểm tra cấu hình provider.');
  if (error.code === 'AUTHENTICATION') return detail(502, 'AI_AUTHENTICATION_FAILED', 'Backend không xác thực được với Gemini. Quản trị viên cần kiểm tra cấu hình provider.');
  if (error.code === 'HTTP_ERROR' && error.status === 503) return detail(503, 'AI_PROVIDER_UNAVAILABLE', 'Gemini hiện không khả dụng (HTTP 503). Chọn lại cùng mô hình sau khi provider phục hồi; không có chuyển mô hình tự động.');
  if (error.code === 'HTTP_ERROR' && error.status === 429) return detail(429, 'AI_RATE_LIMITED', 'Gemini đang giới hạn yêu cầu. Chờ trước khi gửi yêu cầu mới; hệ thống không tự thử lại.');
  if (error.code === 'HTTP_ERROR' && (error.status === 401 || error.status === 403)) return detail(502, 'AI_AUTHENTICATION_FAILED', 'Backend không xác thực được với Gemini. Quản trị viên cần kiểm tra quyền provider.');
  if (error.code === 'HTTP_ERROR' && error.status && error.status >= 500) return detail(502, 'AI_UPSTREAM_ERROR', 'Gemini trả lỗi máy chủ. Chưa tạo bài; thử lại thủ công sau khi kiểm tra trạng thái provider.');
  if (error.code === 'INVALID_OUTPUT' || error.code === 'EMPTY_OUTPUT' || error.code === 'INCOMPLETE_OUTPUT' || error.code === 'BLOCKED') {
    return detail(422, 'INVALID_GENERATED_OUTPUT', 'Gemini không tạo được cấu trúc bài viết đạt yêu cầu. Chưa lưu bài; hãy điều chỉnh hướng dẫn hoặc nguồn tri thức.');
  }
  return detail(502, 'AI_PROVIDER_ERROR', 'Không thể hoàn tất tạo bài với Gemini. Chưa tạo bài; kiểm tra kết nối rồi thử lại thủ công.');
}

const MIN_ARTICLE_WORDS = 70;
const NGRAM_SIZE = 5;
// Reject a verbatim run of 18 words, or >=35% of source 5-grams when at least 12 match.
// These conservative sequence checks tolerate isolated shared terminology and facts.
const COPIED_SEQUENCE_WORDS = 18;
const NGRAM_OVERLAP_LIMIT = 0.35;
const MIN_MATCHED_NGRAMS = 12;

export interface ArticleOriginalityDiagnostics {
  wordCount: number;
  longestCopiedSequence: number;
  ngramOverlapRatio: number;
  rejectionReason: 'TOO_SHORT' | 'EXCESSIVE_COPYING' | null;
}

function normalizeVietnameseWords(value: string): string[] {
  // Canonicalize composed/decomposed accents, ignore accent differences, and fold đ/Đ to d.
  return value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
    .match(/[\p{L}\p{N}]+/gu) ?? [];
}

function ngrams(words: string[], size: number): Set<string> {
  const result = new Set<string>();
  for (let i = 0; i <= words.length - size; i++) result.add(words.slice(i, i + size).join(' '));
  return result;
}

export function validateArticleOriginality(body: string, summaries: string[]): ArticleOriginalityDiagnostics {
  const articleWords = normalizeVietnameseWords(body);
  let longestCopiedSequence = 0;
  let ngramOverlapRatio = 0;
  let ngramCopyDetected = false;
  for (const summary of summaries) {
    const sourceWords = normalizeVietnameseWords(summary);
    if (sourceWords.length < NGRAM_SIZE) continue;
    // Longest common contiguous sequence, computed against each source independently.
    let previous = Array.from({ length: sourceWords.length + 1 }, () => 0);
    for (const articleWord of articleWords) {
      const current = Array.from({ length: sourceWords.length + 1 }, () => 0);
      for (let j = 1; j <= sourceWords.length; j++) {
        if (articleWord === sourceWords[j - 1]) {
          current[j] = previous[j - 1] + 1;
          longestCopiedSequence = Math.max(longestCopiedSequence, current[j]);
        }
      }
      previous = current;
    }
    const sourceNgrams = ngrams(sourceWords, NGRAM_SIZE);
    const articleNgrams = ngrams(articleWords, NGRAM_SIZE);
    if (sourceNgrams.size) {
      let matched = 0;
      for (const gram of sourceNgrams) if (articleNgrams.has(gram)) matched++;
      const sourceOverlapRatio = matched / sourceNgrams.size;
      ngramOverlapRatio = Math.max(ngramOverlapRatio, sourceOverlapRatio);
      if (matched >= MIN_MATCHED_NGRAMS && sourceOverlapRatio >= NGRAM_OVERLAP_LIMIT) ngramCopyDetected = true;
    }
  }
  const rejectionReason = articleWords.length < MIN_ARTICLE_WORDS ? 'TOO_SHORT'
    : longestCopiedSequence >= COPIED_SEQUENCE_WORDS || ngramCopyDetected
      ? 'EXCESSIVE_COPYING' : null;
  return { wordCount: articleWords.length, longestCopiedSequence, ngramOverlapRatio, rejectionReason };
}
