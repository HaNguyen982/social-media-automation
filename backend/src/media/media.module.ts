import { Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel, MongooseModule, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { IsIn, IsMongoId, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { Model, isValidObjectId } from 'mongoose';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';
import { MedicalReviewerGuard } from '../auth/medical-reviewer.guard';
import type { MedicalReviewerRequest } from '../auth/medical-reviewer.guard';
import { ContentsModule } from '../contents/contents.module';
import { ContentsService } from '../contents/contents.service';
import { PublishingLogsModule } from '../publishing-logs/publishing-logs.module';
import { PublishingLogsService } from '../publishing-logs/publishing-logs.service';
import { VideoRenderer } from './video-renderer';
import { BufferVideoPublisher, BufferVideoPublishError, type BufferVideoPost } from './buffer-video-publisher';

class CreateVideoDto {
  @IsMongoId()
  contentId!: string;
}

class ReviewVideoDto {
  @Matches(/^[0-9a-f]{64}$/)
  revision!: string;

  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsString() @MinLength(5) @MaxLength(1000)
  notes!: string;
}

@Schema({ timestamps: true, versionKey: false })
export class MediaVideo {
  @Prop({ required: true }) contentId!: string;
  @Prop({ required: true }) title!: string;
  @Prop({ required: true }) contentRevision!: string;
  @Prop({ required: true, type: String, enum: ['RENDERING', 'READY', 'FAILED', 'PUBLISHING', 'PUBLISHED', 'NEEDS_MANUAL_REVIEW'] })
  state!: 'RENDERING' | 'READY' | 'FAILED' | 'PUBLISHING' | 'PUBLISHED' | 'NEEDS_MANUAL_REVIEW';
  @Prop({ type: [String], default: undefined }) lines?: string[];
  @Prop() scriptSource?: string;
  @Prop() revision?: string;
  @Prop() durationSeconds?: number;
  @Prop() failureStage?: string;
  @Prop({ type: Date }) simulationStartedAt?: Date;
  @Prop({ type: Date }) simulatedAt?: Date;
  @Prop() publishingAttemptId?: string;
  @Prop() bufferPostId?: string;
  @Prop() facebookPostId?: string;
  @Prop({ type: Date }) publishedAt?: Date;
  @Prop() reconciliationNote?: string;
  @Prop({ type: {
    _id: false, revision: String, decision: String, notes: String, reviewerId: String, reviewedAt: Date,
  } }) review?: { revision: string; decision: string; notes: string; reviewerId: string; reviewedAt: Date };
}

export const MediaSchema = SchemaFactory.createForClass(MediaVideo);

@Injectable()
export class MediaService {
  private rendering = false;
  private readonly root: string;

  constructor(
    @InjectModel(MediaVideo.name) private readonly videos: Model<MediaVideo>,
    private readonly contents: ContentsService,
    private readonly renderer: VideoRenderer,
    private readonly logs: PublishingLogsService,
    private readonly bufferVideo: BufferVideoPublisher,
    config: ConfigService,
  ) {
    this.root = resolve(config.get<string>('MEDIA_ROOT') || 'var/media');
  }

  list() { return this.videos.find().sort({ createdAt: -1 }).limit(50).lean().exec(); }

  async render({ contentId }: CreateVideoDto) {
    if (this.rendering) throw new ConflictException('Đang render một video. Thử lại khi hoàn tất.');
    this.rendering = true;
    try {
      const article = await this.contents.findOne(contentId);
      if (!article.publishingEligibility.eligible) throw new ConflictException(article.publishingEligibility.message);
      const video = await this.videos.create({
        contentId, title: article.title, contentRevision: article.contentRevision, state: 'RENDERING',
      });
      let failureStage = 'SCRIPT';
      try {
        const script = await this.renderer.script(article.title, article.body);
        video.set(script);
        failureStage = 'TTS_OR_FFMPEG';
        const folder = join(this.root, video._id.toString());
        await mkdir(folder, { recursive: true, mode: 0o700 });
        video.set(await this.renderer.render(folder, script.lines, article.contentRevision));
        video.state = 'READY';
      } catch {
        video.state = 'FAILED';
        video.failureStage = failureStage;
      }
      return await video.save();
    } finally {
      this.rendering = false;
    }
  }

  async review(id: string, input: ReviewVideoDto, reviewerId: string) {
    const video = await this.findReady(id);
    await this.assertContent(video);
    const reviewed = await this.videos.findOneAndUpdate({
      _id: video._id, revision: input.revision, state: 'READY', 'review.revision': { $exists: false },
    }, { $set: { review: { revision: input.revision, decision: input.decision, notes: input.notes, reviewerId, reviewedAt: new Date() } } }, { returnDocument: 'after' }).lean().exec();
    if (!reviewed) throw new ConflictException('Sai phiên bản hoặc video đã có kết quả duyệt.');
    return reviewed;
  }

  async simulate(id: string) {
    const video = await this.findReady(id);
    await this.assertContent(video);
    const reserved = await this.videos.findOneAndUpdate({
      _id: video._id, revision: video.revision, 'review.revision': video.revision, 'review.decision': 'APPROVED',
      simulationStartedAt: { $exists: false },
    }, { $set: { simulationStartedAt: new Date() } }).lean().exec();
    if (!reserved) throw new ConflictException('Video cần được duyệt đúng phiên bản hoặc đã có lần mô phỏng.');
    await this.logs.create({ contentId: video.contentId, mediaId: id, logStatus: 'SIMULATED', publishingMode: 'SIMULATION',
      logMessage: 'Đã mô phỏng xuất bản video. Không gửi đến nhà cung cấp.', loggedAt: new Date().toISOString() });
    return this.videos.findByIdAndUpdate(video._id, { $set: { simulatedAt: new Date() } },
      { returnDocument: 'after' }).lean().exec();
  }

  async publish(id: string) {
    this.bufferVideo.assertConfigured();
    const video = isValidObjectId(id) && await this.videos.findById(id).lean().exec();
    if (!video) throw new NotFoundException('Không tìm thấy video.');
    if (video.state !== 'READY') throw new ConflictException('Video đã được xử lý hoặc cần đối soát; không gửi lại.');
    await this.assertContent(video);
    if (video.review?.revision !== video.revision || video.review?.decision !== 'APPROVED') {
      throw new ConflictException('Video cần được duyệt trên đúng phiên bản.');
    }
    const attemptId = randomUUID();
    const reserved = await this.videos.findOneAndUpdate({
      _id: video._id, state: 'READY', revision: video.revision,
      'review.revision': video.revision, 'review.decision': 'APPROVED',
      simulationStartedAt: { $exists: false }, publishingAttemptId: { $exists: false },
    }, { $set: { state: 'PUBLISHING', publishingAttemptId: attemptId } },
    { returnDocument: 'after' }).lean().exec();
    if (!reserved) throw new ConflictException('Video đã được xử lý hoặc phiên bản đã thay đổi.');

    let claim: Awaited<ReturnType<ContentsService['claimForPublishing']>>;
    try {
      claim = await this.contents.claimForPublishing(video.contentId, video.contentRevision);
    } catch (error) {
      await this.videos.updateOne({ _id: video._id, publishingAttemptId: attemptId, state: 'PUBLISHING' },
        { $set: { state: 'READY' }, $unset: { publishingAttemptId: 1 } }).exec();
      throw error;
    }

    let providerResult: BufferVideoPost;
    try {
      providerResult = await this.bufferVideo.publish(join(this.root, id, 'preview.mp4'),
        [video.title, claim.body].join('\n\n'));
    } catch (error) {
      const message = error instanceof BufferVideoPublishError ? error.message : 'Kết quả Buffer chưa xác định.';
      await this.contents.markNeedsManualReview(video.contentId, {
        publishingAttemptId: claim.publishingAttemptId,
        reconciliationNote: `Video: ${message}`,
      });
      await this.videos.updateOne({ _id: video._id, publishingAttemptId: attemptId },
        { $set: { state: 'NEEDS_MANUAL_REVIEW', reconciliationNote: message } }).exec();
      await this.logs.create({ contentId: video.contentId, mediaId: id, logStatus: 'FAILED', publishingMode: 'LIVE',
        logMessage: `Video cần đối soát: ${message}`, loggedAt: new Date().toISOString() });
      throw new ConflictException('Không thể xác nhận kết quả. Video đã được giữ để đối soát, không tự gửi lại.');
    }

    try {
      await this.contents.publish(video.contentId, {
        publishingAttemptId: claim.publishingAttemptId,
        bufferPostId: providerResult.bufferPostId,
        facebookPostId: providerResult.facebookPostId,
        facebookPostUrl: providerResult.facebookPostUrl,
      });
    } catch {
      await this.contents.markNeedsManualReview(video.contentId, {
        publishingAttemptId: claim.publishingAttemptId, bufferPostId: providerResult.bufferPostId,
        reconciliationNote: 'Buffer xác nhận đã gửi video nhưng Backend callback cần đối soát.',
      });
      await this.videos.updateOne({ _id: video._id, publishingAttemptId: attemptId }, {
        $set: { state: 'NEEDS_MANUAL_REVIEW', bufferPostId: providerResult.bufferPostId,
          facebookPostId: providerResult.facebookPostId,
          reconciliationNote: 'Buffer đã phản hồi; cần đối soát callback.' },
      }).exec();
      throw new ConflictException('Buffer đã phản hồi nhưng cần đối soát callback. Không gửi lại.');
    }
    await this.videos.updateOne({ _id: video._id, publishingAttemptId: attemptId, state: 'PUBLISHING' }, {
      $set: { state: 'PUBLISHED', bufferPostId: providerResult.bufferPostId,
        facebookPostId: providerResult.facebookPostId, publishedAt: new Date(providerResult.sentAt) },
    }).exec();
    await this.logs.create({ contentId: video.contentId, mediaId: id, logStatus: 'SUCCESS', publishingMode: 'LIVE',
      facebookPostId: providerResult.facebookPostId, logMessage: 'Buffer xác nhận video đã đăng lên Facebook.',
      loggedAt: providerResult.sentAt });
    return this.videos.findById(video._id).lean().exec();
  }

  async artifact(id: string, key: string) {
    await this.findReady(id);
    if (key === 'video') return { file: join(this.root, id, 'preview.mp4'), type: 'video/mp4' };
    if (key === 'captions') return { file: join(this.root, id, 'captions.srt'), type: 'text/plain; charset=utf-8' };
    throw new NotFoundException('Không có tệp media này.');
  }

  private async findReady(id: string) {
    const row = isValidObjectId(id) && await this.videos.findOne({ _id: id, state: 'READY' }).lean().exec();
    if (!row) throw new NotFoundException('Không tìm thấy video đã render.');
    return row;
  }

  private async assertContent(video: MediaVideo) {
    const article = await this.contents.findOne(video.contentId);
    if (article.contentRevision !== video.contentRevision) throw new ConflictException('Bài nguồn đã đổi phiên bản. Tạo video mới.');
    if (!article.publishingEligibility.eligible) throw new ConflictException(article.publishingEligibility.message);
  }
}

@UseGuards(InternalApiKeyGuard)
@Controller('api/media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Get()
  list() { return this.media.list(); }

  @Post()
  render(@Body() input: CreateVideoDto) { return this.media.render(input); }

  @UseGuards(MedicalReviewerGuard)
  @Patch(':id/review')
  review(@Param('id') id: string, @Body() input: ReviewVideoDto, @Req() request: MedicalReviewerRequest) {
    return this.media.review(id, input, request.medicalReviewerId);
  }

  @Post(':id/simulate')
  simulate(@Param('id') id: string) { return this.media.simulate(id); }

  @Post(':id/publish')
  publish(@Param('id') id: string) { return this.media.publish(id); }

  @Get(':id/file/:key')
  async file(@Param('id') id: string, @Param('key') key: string, @Res() response: Response) {
    const artifact = await this.media.artifact(id, key);
    response.set({ 'Content-Type': artifact.type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    response.sendFile(artifact.file);
  }
}

@Module({
  imports: [ContentsModule, PublishingLogsModule, MongooseModule.forFeature([{ name: MediaVideo.name, schema: MediaSchema }])],
  providers: [MediaService, VideoRenderer, BufferVideoPublisher, InternalApiKeyGuard, MedicalReviewerGuard],
  controllers: [MediaController],
})
export class MediaModule {}
