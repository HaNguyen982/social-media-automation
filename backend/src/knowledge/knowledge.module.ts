import { Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsMongoId, IsNotEmpty, IsString, IsUrl, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { Model, isValidObjectId } from 'mongoose';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';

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

@Schema({ timestamps: true, versionKey: false })
export class KnowledgeEntry {
  @Prop({ required: true, trim: true }) title!: string;
  @Prop({ required: true, trim: true }) summary!: string;
  @Prop({ required: true, enum: Object.values(kinds) }) kind!: string;
  @Prop({ required: true, enum: Object.values(traditions) }) tradition!: string;
  @Prop({ type: [{ _id: false, title: String, url: String }], required: true }) sources!: KnowledgeSourceDto[];
  @Prop({ required: true }) revision!: string;
  @Prop({ type: Date }) sourcesVerifiedAt?: Date;
}

export const KnowledgeSchema = SchemaFactory.createForClass(KnowledgeEntry);

@Injectable()
export class KnowledgeService {
  constructor(@InjectModel(KnowledgeEntry.name) private readonly entries: Model<KnowledgeEntry>) {}

  list(q = '', kind?: string, tradition?: string) {
    const cleaned = q.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(cleaned, 'i');
    return this.entries.find({
      ...(cleaned ? { $or: [{ title: match }, { summary: match }] } : {}),
      ...(kind === 'DISEASE' || kind === 'REMEDY' ? { kind } : {}),
      ...(tradition === 'EASTERN' || tradition === 'WESTERN' ? { tradition } : {}),
    })
      .sort({ updatedAt: -1 }).limit(100).lean().exec();
  }

  create({ title, summary, kind, tradition, sources }: KnowledgeDto) {
    return this.entries.create({ title, summary, kind, tradition, sources, revision: randomUUID() });
  }

  async update(id: string, { title, summary, kind, tradition, sources }: KnowledgeDto) {
    const entry = await this.entries.findOneAndUpdate(this.idFilter(id), {
      $set: { title, summary, kind, tradition, sources, revision: randomUUID() }, $unset: { sourcesVerifiedAt: 1 },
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
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get()
  list(@Query('q') q?: string, @Query('kind') kind?: string, @Query('tradition') tradition?: string) {
    return this.knowledge.list(typeof q === 'string' ? q : '', kind, tradition);
  }

  @Post()
  create(@Body() input: KnowledgeDto) { return this.knowledge.create(input); }

  @Post('context')
  context(@Body() input: KnowledgeSelectionDto) { return this.knowledge.context(input.ids); }

  @Patch(':id')
  update(@Param('id') id: string, @Body() input: KnowledgeDto) { return this.knowledge.update(id, input); }

  @Patch(':id/verify-sources')
  verify(@Param('id') id: string, @Body() input: VerifySourcesDto) { return this.knowledge.verify(id, input.revision); }

  @Delete(':id')
  remove(@Param('id') id: string) { return this.knowledge.remove(id); }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: KnowledgeEntry.name, schema: KnowledgeSchema }])],
  providers: [KnowledgeService, InternalApiKeyGuard],
  controllers: [KnowledgeController],
  exports: [KnowledgeService],
})
export class KnowledgeModule {}
