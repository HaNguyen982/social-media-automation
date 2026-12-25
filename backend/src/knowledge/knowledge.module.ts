import { Body, ConflictException, Controller, Delete, Get, Inject, Injectable, Module, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsInt, IsMongoId, IsNotEmpty, IsOptional, IsString, IsUrl, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { Model, isValidObjectId } from 'mongoose';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';
import { GenerationModule } from '../generation/generation.module';
import { EMBEDDING_PROVIDER, type EmbeddingProvider } from '../generation/embedding';

const kinds = { DISEASE: 'DISEASE', REMEDY: 'REMEDY' } as const;
const traditions = { EASTERN: 'EASTERN', WESTERN: 'WESTERN' } as const;

export class KnowledgeSourceDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(180)
  title!: string;

  @IsUrl({ protocols: ['https'], require_protocol: true, disallow_auth: true }) @MaxLength(600)
  url!: string;
}

class KnowledgeDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(150)
  title!: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(1500)
  summary!: string;

  @IsEnum(kinds)
  kind!: keyof typeof kinds;

  @IsEnum(traditions)
  tradition!: keyof typeof traditions;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => KnowledgeSourceDto)
  sources!: KnowledgeSourceDto[];
}

class VerifySourcesDto {
  @IsUUID()
  revision!: string;
}

class KnowledgeSelectionDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @IsMongoId({ each: true })
  ids!: string[];
}

export class RetrievalDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(2000)
  query!: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(3)
  topK?: number;
}

export function cosineSimilarity(left: number[], right: number[]): number | undefined {
  if (!left.length || left.length !== right.length || left.some(value => !Number.isFinite(value)) || right.some(value => !Number.isFinite(value))) return undefined;
  let dot = 0; let leftNorm = 0; let rightNorm = 0;
  for (let index = 0; index < left.length; index++) {
    dot += left[index] * right[index]; leftNorm += left[index] ** 2; rightNorm += right[index] ** 2;
  }
  if (!leftNorm || !rightNorm) return undefined;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

type StoredEmbedding = { vector: number[]; model: string; dimensions: number; revision: string; indexedAt: Date };
type RetrievalRecord = KnowledgeEntry & { _id: { toString(): string }; embedding?: StoredEmbedding };

@Injectable()
export class KnowledgeRetrievalService {
  constructor(
    @InjectModel('KnowledgeEntry') private readonly entries: Model<KnowledgeEntry>,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async index(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Không tìm thấy mục tri thức.');
    const entry = await this.entries.findById(id).select('+embedding.vector').lean().exec() as RetrievalRecord | null;
    if (!entry) throw new NotFoundException('Không tìm thấy mục tri thức.');
    if (!entry.sourcesVerifiedAt || !(entry.sourcesVerifiedAt instanceof Date)) throw new ConflictException('Mục tri thức chưa được đối chiếu nguồn.');
    const model = this.config.get<string>('GEMINI_EMBEDDING_MODEL') || 'gemini-embedding-2';
    if (this.isValidStoredEmbedding(entry.embedding, entry.revision, model)) {
      return { id: entry._id.toString(), revision: entry.revision, model, dimensions: entry.embedding!.dimensions, indexedAt: entry.embedding!.indexedAt, reused: true };
    }
    const result = await this.embeddings.embed(this.format(entry));
    const indexedAt = new Date();
    const updated = await this.entries.findOneAndUpdate({ _id: id, revision: entry.revision, sourcesVerifiedAt: { $type: 'date' } }, {
      $set: { embedding: { vector: result.vector, model: result.model, dimensions: result.dimensions, revision: entry.revision, indexedAt } },
    }, { returnDocument: 'after' }).select('-embedding.vector').lean().exec();
    if (!updated) throw new ConflictException('Phiên bản tri thức đã đổi trong lúc lập chỉ mục.');
    return { id, revision: entry.revision, model: result.model, dimensions: result.dimensions, indexedAt, reused: false };
  }

  async retrieve(query: string, topK = 3) {
    const model = this.config.get<string>('GEMINI_EMBEDDING_MODEL') || 'gemini-embedding-2';
    const eligible = await this.entries.find({ sourcesVerifiedAt: { $type: 'date' }, 'embedding.model': model,
      $expr: { $eq: ['$embedding.revision', '$revision'] }, 'embedding.vector.0': { $exists: true } })
      .sort({ _id: 1 }).limit(101).select('+embedding.vector').lean().exec() as RetrievalRecord[];
    const corpusLimited = eligible.length > 100;
    const candidates = eligible.slice(0, 100);
    const configuredThreshold = Number(this.config.get<string>('RAG_SIMILARITY_THRESHOLD') ?? '0.2');
    const threshold = Number.isFinite(configuredThreshold) && configuredThreshold >= -1 && configuredThreshold <= 1 ? configuredThreshold : 0.2;
    if (!candidates.length) {
      const verifiedCount = await this.entries.countDocuments({ sourcesVerifiedAt: { $type: 'date' } }).exec();
      return { results: [], reason: verifiedCount ? 'NO_INDEXED_RECORDS' : 'NO_VERIFIED_RECORDS', unindexedCount: verifiedCount,
        threshold, corpusLimit: { maxCandidates: 100, applied: false } };
    }
    const queryEmbedding = await this.embeddings.embed(this.formatQuery(query));
    if (queryEmbedding.model !== model) throw new ConflictException('Embedding model không khớp cấu hình.');
    const scored = candidates.flatMap(entry => {
      const embedding = entry.embedding;
      if (!this.isValidStoredEmbedding(embedding, entry.revision, model) || embedding!.dimensions !== queryEmbedding.dimensions || embedding!.vector.length !== queryEmbedding.dimensions) return [];
      const similarity = cosineSimilarity(queryEmbedding.vector, embedding!.vector);
      return similarity === undefined ? [] : [{ entry, similarity }];
    }).sort((a, b) => b.similarity - a.similarity || a.entry._id.toString().localeCompare(b.entry._id.toString()));
    const results = scored.filter(item => item.similarity >= threshold).slice(0, Math.min(topK, 3)).map(({ entry, similarity }) => ({
      id: entry._id.toString(), revision: entry.revision, title: entry.title, summary: entry.summary, sources: entry.sources, similarity,
    }));
    return { results, reason: results.length ? undefined : (scored.length ? 'NO_RELEVANT_RESULTS' : 'NO_DIMENSION_MATCHES'),
      unindexedCount: Math.max(0, (await this.entries.countDocuments({ sourcesVerifiedAt: { $type: 'date' } }).exec()) - candidates.length), threshold,
      corpusLimit: { maxCandidates: 100, applied: corpusLimited } };
  }

  private format(entry: KnowledgeEntry) { return `Title: ${entry.title}\nSummary: ${entry.summary}\nKind: ${entry.kind}\nTradition: ${entry.tradition}`; }
  private formatQuery(query: string) { return `Title: Search query\nSummary: ${query}\nKind: QUERY\nTradition: GENERAL`; }
  private isValidStoredEmbedding(value: StoredEmbedding | undefined, revision: string, model: string) {
    return !!value && value.model === model && value.revision === revision && Number.isInteger(value.dimensions) && value.dimensions > 0 &&
      Array.isArray(value.vector) && value.vector.length === value.dimensions && value.vector.length > 0 &&
      value.vector.every(item => typeof item === 'number' && Number.isFinite(item)) && value.vector.some(item => item !== 0) && value.indexedAt instanceof Date;
  }
}

@Schema({ timestamps: true, versionKey: false })
export class KnowledgeEntry {
  @Prop({ required: true, trim: true }) title!: string;
  @Prop({ required: true, trim: true }) summary!: string;
  @Prop({ required: true, enum: Object.values(kinds) }) kind!: string;
  @Prop({ required: true, enum: Object.values(traditions) }) tradition!: string;
  @Prop({ type: [{ _id: false, title: String, url: String }], required: true }) sources!: KnowledgeSourceDto[];
  @Prop({ required: true }) revision!: string;
  @Prop({ type: Date }) sourcesVerifiedAt?: Date;
  @Prop({ type: { vector: { type: [Number], select: false }, model: String, dimensions: Number, revision: String, indexedAt: Date }, _id: false })
  embedding?: StoredEmbedding;
}

export const KnowledgeSchema = SchemaFactory.createForClass(KnowledgeEntry);

@Injectable()
export class KnowledgeService {
  constructor(@InjectModel(KnowledgeEntry.name) private readonly entries: Model<KnowledgeEntry>, @Inject(ConfigService) private readonly config: ConfigService) {}

  async list(q = '', kind?: string, tradition?: string) {
    const cleaned = q.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(cleaned, 'i');
    const rows = await this.entries.find({
      ...(cleaned ? { $or: [{ title: match }, { summary: match }] } : {}),
      ...(kind === 'DISEASE' || kind === 'REMEDY' ? { kind } : {}),
      ...(tradition === 'EASTERN' || tradition === 'WESTERN' ? { tradition } : {}),
    })
      .sort({ updatedAt: -1 }).limit(100).lean().exec() as Array<KnowledgeEntry & { _id: { toString(): string }; embedding?: StoredEmbedding }>;
    const configuredModel = this.config.get<string>('GEMINI_EMBEDDING_MODEL') || 'gemini-embedding-2';
    return rows.map(({ embedding, ...row }) => ({ ...row, indexStatus: !row.sourcesVerifiedAt ? { state: 'UNVERIFIED' } :
      !embedding ? { state: 'NOT_INDEXED' } : embedding.revision !== row.revision || embedding.model !== configuredModel ?
        { state: 'STALE', model: embedding.model, dimensions: embedding.dimensions, indexedAt: embedding.indexedAt } :
        { state: 'INDEXED', model: embedding.model, dimensions: embedding.dimensions, indexedAt: embedding.indexedAt, revision: embedding.revision } }));
  }

  create({ title, summary, kind, tradition, sources }: KnowledgeDto) {
    return this.entries.create({ title, summary, kind, tradition, sources, revision: randomUUID() });
  }

  async update(id: string, { title, summary, kind, tradition, sources }: KnowledgeDto) {
    const entry = await this.entries.findOneAndUpdate(this.idFilter(id), {
      $set: { title, summary, kind, tradition, sources, revision: randomUUID() }, $unset: { sourcesVerifiedAt: 1, embedding: 1 },
    }, { returnDocument: 'after' }).lean().exec();
    if (!entry) throw new NotFoundException('Không tìm thấy mục tri thức.');
    return entry;
  }

  async verify(id: string, revision: string) {
    const entry = await this.entries.findOneAndUpdate({ ...this.idFilter(id), revision }, {
      $set: { sourcesVerifiedAt: new Date() },
    }, { returnDocument: 'after' }).lean().exec();
    if (!entry) throw new ConflictException('Phiên bản tri thức đã đổi. Mở lại nguồn trước khi đối chiếu.');
    return entry;
  }

  async remove(id: string) {
    const result = await this.entries.deleteOne(this.idFilter(id)).exec();
    if (!result.deletedCount) throw new NotFoundException('Không tìm thấy mục tri thức.');
    return { deleted: true };
  }

  async context(ids: string[]) {
    const unique = [...new Set(ids)];
    const entries = await this.entries.find({ _id: { $in: unique }, sourcesVerifiedAt: { $type: 'date' } }).lean().exec();
    if (entries.length !== unique.length) throw new ConflictException('Có mục tri thức chưa được đối chiếu nguồn.');
    return entries.map(({ _id, revision, title, summary, sources }) => ({ id: _id.toString(), revision, title, summary, sources }));
  }

  private idFilter(id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Không tìm thấy mục tri thức.');
    return { _id: id };
  }
}

@UseGuards(InternalApiKeyGuard)
@Controller('api/knowledge')
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService, private readonly retrieval: KnowledgeRetrievalService) {}

  @Get()
  list(@Query('q') q?: string, @Query('kind') kind?: string, @Query('tradition') tradition?: string) {
    return this.knowledge.list(typeof q === 'string' ? q : '', kind, tradition);
  }

  @Post()
  create(@Body() input: KnowledgeDto) { return this.knowledge.create(input); }

  @Post('context')
  context(@Body() input: KnowledgeSelectionDto) { return this.knowledge.context(input.ids); }

  @Post(':id/index')
  index(@Param('id') id: string) { return this.retrieval.index(id); }

  @Post('retrieve')
  retrieve(@Body() input: RetrievalDto) { return this.retrieval.retrieve(input.query, input.topK ?? 3); }

  @Patch(':id')
  update(@Param('id') id: string, @Body() input: KnowledgeDto) { return this.knowledge.update(id, input); }

  @Patch(':id/verify-sources')
  verify(@Param('id') id: string, @Body() input: VerifySourcesDto) { return this.knowledge.verify(id, input.revision); }

  @Delete(':id')
  remove(@Param('id') id: string) { return this.knowledge.remove(id); }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: KnowledgeEntry.name, schema: KnowledgeSchema }]), GenerationModule],
  providers: [KnowledgeService, KnowledgeRetrievalService, InternalApiKeyGuard],
  controllers: [KnowledgeController],
  exports: [KnowledgeService, KnowledgeRetrievalService],
})
export class KnowledgeModule {}
