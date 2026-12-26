
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { isValidObjectId, Model, QueryFilter, Types } from 'mongoose';
import { KnowledgeService } from '../knowledge/knowledge.module';
import {
  Content,
  ContentDocument,
  ContentStatus,
  MedicalVerification,
  ReconciliationStatus,
} from './schemas/content.schema';

import {
  CreateContentDto,
  ReviewContentDto,
  PublishContentDto,
  MarkReconciliationDto,
  VerifyMedicalContentDto,
} from './dto/create-content.dto';
import {
  contentRevision,
  hasOpenReconciliation,
  hasPublishingHistory,
  isEditoriallyApproved,
  publishingEligibility,
} from './publishing-eligibility';

type ContentRecord = Content & { _id: Types.ObjectId; updatedAt?: Date };

@Injectable()
export class ContentsService {
  constructor(
    @InjectModel(Content.name)
    private readonly contentModel: Model<ContentDocument>,
    private readonly knowledge: KnowledgeService,
  ) {}

  // 1. Tạo nội dung mới
  async create(
    dto: CreateContentDto,
    generatedImage?: Content['generatedImage'],
    generationMetadata?: Content['generationMetadata'],
  ) {
    if (dto.status && dto.status !== ContentStatus.PENDING_REVIEW && dto.status !== ContentStatus.REJECTED) {
      throw new BadRequestException('Nội dung mới chỉ có thể chờ duyệt biên tập hoặc bị từ chối.');
    }
    const refs = dto.knowledgeRefs ?? [];
    const context = refs.length ? await this.knowledge.context(refs.map(({ id }) => id)) : [];
    if (refs.some(ref => !context.some(entry => entry.id === ref.id && entry.revision === ref.revision))) {
      throw new ConflictException('Nguồn tri thức đã đổi kể từ lúc tạo nội dung.');
    }
    const content = await this.contentModel.create({
      title: dto.title,
      topic: dto.topic,
      body: dto.body,
      sourceUrls: refs.length ? [...new Set(context.flatMap(({ sources }) => sources.map(({ url }) => url)))] : dto.sourceUrls ?? [],
      knowledgeRefs: refs.length ? refs : undefined,
      generationMetadata,
      generatedImage,
      status: dto.status ?? ContentStatus.PENDING_REVIEW,
      medicalReview: dto.medicalReview,
      reviewStatus: dto.reviewStatus === 'HUMAN_APPROVED' ? 'NOT_REVIEWED' : dto.reviewStatus ?? 'NOT_REVIEWED',
      requiresHumanReview: dto.status !== ContentStatus.REJECTED,
      reviewMessage: dto.reviewMessage ?? '',
    });

    return this.response(content.toObject());
  }

  // 2. Lấy danh sách nội dung
  async findAll(status?: ContentStatus) {
    const filter = status ? { status } : {};

    const contents = await this.contentModel
      .find(filter)
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    return contents.map((content) => this.response(content));
  }

  // 3. Lấy chi tiết một nội dung
  async findOne(id: string) {
    return this.response(await this.findRecord(id));
  }

  private async findRecord(id: string): Promise<ContentRecord> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('ID bài viết không hợp lệ');
    }

    const content = await this.contentModel.findById(id).lean().exec();

    if (!content) {
      throw new NotFoundException('Không tìm thấy bài viết');
    }

    return content;
  }

  private response(content: ContentRecord) {
    const { medicalVerifications, publishingAttemptId: _attemptId, ...fields } = content;
    const revision = contentRevision(content);
    const latest = medicalVerifications?.at(-1);
    return {
      ...fields,
      contentRevision: revision,
      medicalVerification: latest && {
        decision: latest.decision,
        verifiedAt: latest.verifiedAt,
        revision: latest.revision,
      },
      publishingEligibility: publishingEligibility(content, revision),
    };
  }

  // 4. Duyệt nội dung
  async approve(id: string, reviewDto: ReviewContentDto) {
    return this.reviewEditorially(id, reviewDto, true);
  }

  // 5. Từ chối nội dung
  async reject(id: string, reviewDto: ReviewContentDto) {
    return this.reviewEditorially(id, reviewDto, false);
  }

  private async reviewEditorially(id: string, dto: ReviewContentDto, approved: boolean) {
    const current = await this.findRecord(id);
    if (current.status !== ContentStatus.PENDING_REVIEW) {
      throw new ConflictException('Chỉ có thể duyệt hoặc từ chối bài đang chờ duyệt biên tập.');
    }

    const content = await this.contentModel.findOneAndUpdate(
      this.snapshotFilter(current),
      {
        $set: {
          status: approved ? ContentStatus.APPROVED : ContentStatus.REJECTED,
          reviewStatus: approved ? 'HUMAN_APPROVED' : 'HUMAN_REJECTED',
          requiresHumanReview: false,
          reviewMessage: dto.reviewMessage || (approved ? 'Đã duyệt biên tập.' : 'Đã từ chối biên tập.'),
          reviewer: dto.reviewer || 'HUMAN_REVIEWER',
          reviewedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    ).lean().exec();

    if (!content) throw new ConflictException('Bài viết đã thay đổi. Vui lòng tải lại.');
    return this.response(content);
  }

  async verifyMedicalContent(id: string, dto: VerifyMedicalContentDto, reviewerId: string) {
    const current = await this.findRecord(id);
    if (!isEditoriallyApproved(current) || hasPublishingHistory(current) ||
        hasOpenReconciliation(current) || current.publishingAttemptId) {
      throw new ConflictException('Chỉ xác minh bài đã duyệt biên tập và chưa được xử lý xuất bản.');
    }
    if (dto.contentRevision !== contentRevision(current)) {
      throw new ConflictException('Nội dung đã thay đổi. Vui lòng tải lại và kiểm tra lại bài viết.');
    }

    const verification: MedicalVerification = {
      decision: dto.decision,
      reviewerId,
      verifiedAt: new Date(),
      notes: dto.notes,
      references: dto.references,
      revision: dto.contentRevision,
    };
    const content = await this.contentModel.findOneAndUpdate(
      this.snapshotFilter(current),
      { $push: { medicalVerifications: verification } },
      { returnDocument: 'after', runValidators: true },
    ).lean().exec();
    if (!content) throw new ConflictException('Bài viết hoặc kết quả xác minh đã thay đổi. Vui lòng tải lại.');
    return this.response(content);
  }

  // Bind the decision to the complete snapshot checked above, including the
  // append-only verification count. Competing writes cannot reuse that snapshot.
  private snapshotFilter(content: ContentRecord): QueryFilter<Content> {
    return {
      _id: content._id,
      updatedAt: content.updatedAt ?? null,
      title: content.title ?? null,
      topic: content.topic ?? null,
      body: content.body ?? null,
      sourceUrls: content.sourceUrls ?? null,
      $and: [{ $expr: { $eq: [
        { $ifNull: ['$knowledgeRefs', []] }, { $literal: content.knowledgeRefs ?? [] },
      ] } },
      { $expr: { $eq: [{ $ifNull: ['$generatedImage', null] }, { $literal: content.generatedImage ?? null }] } },
      { $expr: { $eq: [{ $ifNull: ['$generationMetadata', null] }, { $literal: content.generationMetadata ?? null }] } }],
      status: content.status,
      reviewStatus: content.reviewStatus ?? null,
      requiresHumanReview: content.requiresHumanReview ?? null,
      'medicalReview.decision': content.medicalReview?.decision ?? null,
      facebookPostId: content.facebookPostId ?? null,
      facebookPostUrl: content.facebookPostUrl ?? null,
      bufferPostId: content.bufferPostId ?? null,
      publishedAt: content.publishedAt ?? null,
      reconciliationStatus: content.reconciliationStatus ?? null,
      publishingAttemptId: content.publishingAttemptId ?? null,
      $expr: {
        $eq: [{ $size: { $ifNull: ['$medicalVerifications', []] } }, content.medicalVerifications?.length ?? 0],
      },
    };
  }

  async claimForPublishing(id: string, expectedRevision: string) {
    const current = await this.findRecord(id);
    const revision = contentRevision(current);
    const eligibility = publishingEligibility(current, revision);
    if (!eligibility.eligible) {
      throw new ConflictException({ ...eligibility, error: 'PUBLISHING_BLOCKED', statusCode: 409 });
    }
    if (expectedRevision !== revision) {
      throw new ConflictException('Nội dung đã thay đổi. Vui lòng tải lại trước khi xuất bản.');
    }
    const publishingAttemptId = randomUUID();
    const content = await this.contentModel
      .findOneAndUpdate(
        this.snapshotFilter(current),
        {
          $set: {
            status: ContentStatus.PUBLISHING,
            reconciliationStatus: ReconciliationStatus.PENDING,
            reconciliationNote: 'Đang chờ xác nhận kết quả đăng từ Buffer.',
            publishingAttemptId,
          },
        },
        {
          returnDocument: 'after',
        },
      )
      .lean().exec();

    if (!content) {
      throw new ConflictException(
        'Bài viết đã thay đổi hoặc có yêu cầu xuất bản khác đang xử lý.',
      );
    }

    return { ...this.response(content), publishingAttemptId };
  }

  // 7. Xác nhận bài viết đã đăng thành công
  async publish(id: string, publishDto: PublishContentDto) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('ID bài viết không hợp lệ');
    }
    if (publishDto.publishingAttemptId &&
        (!/^\d+_\d+$/.test(publishDto.facebookPostId) || !publishDto.bufferPostId ||
         !publishDto.facebookPostUrl ||
         new URL(publishDto.facebookPostUrl).pathname.replace(/\/$/, '') !== `/${publishDto.facebookPostId}`)) {
      throw new BadRequestException('Thiếu bằng chứng Buffer và URL Facebook khớp với ID bài đăng.');
    }

    const content = await this.contentModel
      .findOneAndUpdate(
        {
          _id: new Types.ObjectId(id),
          status: ContentStatus.PUBLISHING,
          reconciliationStatus: {
            $in: [ReconciliationStatus.PENDING, ReconciliationStatus.NEEDS_MANUAL_REVIEW],
          },
          publishingAttemptId: publishDto.publishingAttemptId ?? null,
          facebookPostId: { $in: ['', null] },
          publishedAt: null,
        },
        {

          $set: {
            status: ContentStatus.PUBLISHED,
            reconciliationStatus: ReconciliationStatus.CONFIRMED,
            reconciliationNote: '',
            bufferPostId: publishDto.bufferPostId ?? '',
            facebookPostId: publishDto.facebookPostId,
            facebookPostUrl: publishDto.facebookPostUrl ?? '',
            publishedAt: new Date(),
          },

        },
        {
          returnDocument: 'after',
        },
      )
      .lean().exec();

    if (!content) {
      throw new ConflictException(
        'Bài viết không ở trạng thái PUBLISHING hoặc đã được cập nhật',
      );
    }

    return this.response(content);
  }

  async markNeedsManualReview(
    id: string,
    dto: MarkReconciliationDto,
  ) {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('ID bài viết không hợp lệ');
    }

    const content = await this.contentModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(id),
        status: ContentStatus.PUBLISHING,
        reconciliationStatus: ReconciliationStatus.PENDING,
        publishingAttemptId: dto.publishingAttemptId ?? null,
        facebookPostId: { $in: ['', null] },
        publishedAt: null,
      },
      {
        $set: {
          reconciliationStatus:
            ReconciliationStatus.NEEDS_MANUAL_REVIEW,
          reconciliationNote: dto.reconciliationNote,
          ...(dto.bufferPostId ? { bufferPostId: dto.bufferPostId } : {}),
        },
      },
      { returnDocument: 'after' },
    ).lean().exec();

    if (!content) {
      throw new ConflictException(
        'Bài viết không ở trạng thái chờ đối soát',
      );
    }

    return this.response(content);
  }
}
