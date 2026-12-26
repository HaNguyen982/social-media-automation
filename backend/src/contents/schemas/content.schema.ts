
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ContentDocument = HydratedDocument<Content>;

export enum ContentStatus {
  PENDING_REVIEW = 'PENDING_REVIEW',
  APPROVED = 'APPROVED',
  PUBLISHING = 'PUBLISHING',
  REJECTED = 'REJECTED',
  PUBLISHED = 'PUBLISHED',
}

export enum MedicalReviewDecision {
  APPROVED = 'APPROVED',
  NEEDS_REVIEW = 'NEEDS_REVIEW',
  REJECTED = 'REJECTED',
}

@Schema({ _id: false })
export class MedicalReview {
  @Prop({
    type: String,
    enum: MedicalReviewDecision,
    required: true,
  })
  decision!: MedicalReviewDecision;

  @Prop({ type: [String], default: [] })
  medicalIssues!: string[];

  @Prop({ type: String, default: '' })
  explanation!: string;
}

export const MedicalReviewSchema =
  SchemaFactory.createForClass(MedicalReview);

@Schema({ _id: false })
export class GenerationMetadata {
  @Prop({ type: { provider: String, model: String, tier: String, usage: { promptTokens: Number, completionTokens: Number, totalTokens: Number } }, _id: false })
  text!: { provider: string; model: string; tier: string; usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number } };
  @Prop({ type: { provider: String, model: String, mimeType: String, generatedAt: Date }, _id: false })
  image!: { provider: string; model: string; mimeType: string; generatedAt: Date };
  @Prop({ type: [{ _id: false, id: String, revision: String, sourceUrls: [String], similarity: Number }], default: undefined })
  grounding?: Array<{ id: string; revision: string; sourceUrls: string[]; similarity?: number }>;
}
export const GenerationMetadataSchema = SchemaFactory.createForClass(GenerationMetadata);

export enum MedicalVerificationDecision {
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

@Schema({ _id: false })
export class MedicalVerification {
  @Prop({ type: String, enum: MedicalVerificationDecision, required: true })
  decision!: MedicalVerificationDecision;

  @Prop({ required: true })
  reviewerId!: string;

  @Prop({ required: true })
  verifiedAt!: Date;

  @Prop({ required: true })
  notes!: string;

  @Prop({ type: [String], required: true })
  references!: string[];

  @Prop({ required: true })
  revision!: string;
}

const MedicalVerificationSchema =
  SchemaFactory.createForClass(MedicalVerification);

export enum ReconciliationStatus {
  NOT_REQUIRED = 'NOT_REQUIRED',
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  NEEDS_MANUAL_REVIEW = 'NEEDS_MANUAL_REVIEW',
}

@Schema({ timestamps: true, versionKey: false })
export class Content {
  @Prop({ required: true, trim: true, maxlength: 200 })
  title!: string;

  @Prop({ required: true, trim: true, maxlength: 100 })
  topic!: string;

  @Prop({ required: true, trim: true })
  body!: string;

  @Prop({ type: [String], default: [] })
  sourceUrls!: string[];

  @Prop({ type: [{ _id: false, id: String, revision: String }], default: undefined })
  knowledgeRefs?: { id: string; revision: string }[];

  @Prop({ type: GenerationMetadataSchema, default: undefined })
  generationMetadata?: GenerationMetadata;

  @Prop({ type: { storageKey: String, mimeType: String, byteSize: Number, width: Number, height: Number, sha256: String, provider: String, model: String, generatedAt: Date }, default: undefined, _id: false })
  generatedImage?: { storageKey: string; mimeType: string; byteSize: number; width: number; height: number; sha256: string; provider: string; model: string; generatedAt: Date };

  @Prop({
    type: String,
    enum: ContentStatus,
    default: ContentStatus.PENDING_REVIEW,
  })
  status!: ContentStatus;

  @Prop({
    type: MedicalReviewSchema,
    default: undefined,
  })
  medicalReview?: MedicalReview;

  @Prop({ type: [MedicalVerificationSchema], default: undefined })
  medicalVerifications?: MedicalVerification[];

  @Prop({ type: String, default: 'NOT_REVIEWED' })
  reviewStatus!: string;

  @Prop({ type: Boolean, default: false })
  requiresHumanReview!: boolean;

  @Prop({ type: String, default: '' })
  reviewMessage!: string;

  @Prop({ type: String, default: '' })
  reviewer!: string;

  @Prop({ type: Date, default: null })
  reviewedAt?: Date | null;

  // ID bài đăng do Buffer trả về
  @Prop({ type: String, default: '' })
  bufferPostId!: string;

  @Prop({ type: String, default: undefined })
  publishingAttemptId?: string;

  @Prop({
    type: String,
    enum: ReconciliationStatus,
    default: ReconciliationStatus.NOT_REQUIRED,
  })
  reconciliationStatus!: ReconciliationStatus;

  @Prop({ type: String, default: '' })
  reconciliationNote!: string;

  // ID bài đăng Facebook
  @Prop({ type: String, default: '' })
  facebookPostId!: string;

  // Đường dẫn bài đăng Facebook
  @Prop({ type: String, default: '' })
  facebookPostUrl!: string;

  @Prop({ type: Date, default: null })
  publishedAt?: Date | null;
}



export const ContentSchema = SchemaFactory.createForClass(Content);
